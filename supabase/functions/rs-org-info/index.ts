const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const EAPI_TIMEOUT_MS = 8000;
const REGISTRY_TIMEOUT_MS = 10000;
const REGISTRY_SEARCH_URL = 'https://enreg.reestri.gov.ge/main.php';

type RsOrgInfo = {
  name: string;
  address: string | null;
  isVatPayer: boolean | null;
};

type RegistryOrgInfo = {
  idCode: string | null;
  personalNumber: string | null;
  name: string;
  legalForm: string | null;
  status: string | null;
};



type ScrapedClientInfo = {
  name: string;
  legal_form: string;
  small_business: string;
  small_business_date: string | null;
  vat_status: string;
  is_vat_payer: boolean;
  status: string;
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
  });
}

function cleanTin(value: unknown) {
  return String(value || '').replace(/\D/g, '').slice(0, 11);
}

async function fetchWithTimeout(url: string, options: RequestInit, timeoutMs = EAPI_TIMEOUT_MS) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
}

async function getEapiToken(username: string, password: string) {
  const response = await fetchWithTimeout('https://eapi.rs.ge/Users/Authenticate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      AUTH_TYPE: 0,
      DEVICE_CODE: null,
      USERNAME: username,
      PASSWORD: password,
    }),
  });

  if (!response.ok) {
    throw new Error('RS.GE ავტორიზაცია ვერ მოხერხდა.');
  }

  const payload = await response.json();
  return payload?.DATA?.ACCESS_TOKEN || null;
}

async function getOrgInfoByTin(token: string, tin: string): Promise<RsOrgInfo | null> {
  const response = await fetchWithTimeout('https://eapi.rs.ge/Org/GetOrgInfoByTin', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ Tin: tin }),
  });

  if (!response.ok) {
    throw new Error('RS.GE მონაცემების წამოღება ვერ მოხერხდა.');
  }

  const payload = await response.json();
  const data = payload?.DATA;

  if (!data) return null;

  return {
    name: data.Name || '',
    address: data.Address || null,
    isVatPayer: typeof data.IsVatPayer === 'boolean' ? data.IsVatPayer : null,
  };
}

async function getEmployeeInfoFromPublic(token: string, pin: string) {
  const response = await fetchWithTimeout('https://eapi.rs.ge/Employees/GetEmployeeInfoFromPublic', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Origin: 'https://eservices.rs.ge',
      Referer: 'https://eservices.rs.ge/',
    },
    body: JSON.stringify(pin),
  });

  if (!response.ok) {
    throw new Error('სამოქალაქო რეესტრიდან მონაცემების წამოღება ვერ მოხერხდა.');
  }

  const payload = await response.json();
  return payload?.DATA || null;
}

function decodeHtmlEntities(value: string) {
  const namedEntities: Record<string, string> = {
    amp: '&',
    apos: "'",
    gt: '>',
    lt: '<',
    nbsp: ' ',
    quot: '"',
  };

  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (entity, code: string) => {
    const lowerCode = code.toLowerCase();

    if (lowerCode.startsWith('#x')) {
      return String.fromCodePoint(Number.parseInt(lowerCode.slice(2), 16));
    }

    if (lowerCode.startsWith('#')) {
      return String.fromCodePoint(Number.parseInt(lowerCode.slice(1), 10));
    }

    return namedEntities[lowerCode] || entity;
  });
}

function cleanHtmlText(html: string) {
  return decodeHtmlEntities(
    html
      .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTableRows(html: string) {
  const tbody = html.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i)?.[1] || html;
  return Array.from(tbody.matchAll(/<tr\b[\s\S]*?<\/tr>/gi), (match) => match[0]);
}

function extractTableCells(rowHtml: string) {
  return Array.from(rowHtml.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi), (match) => match[1]);
}

function normalizeLegalForm(rawForm: string | null): string {
  if (!rawForm) return 'ფიზიკური პირი';
  const val = rawForm.trim();
  if (val.includes('ინდივიდუალური მეწარმე') || val.startsWith('ი.მ.') || val.startsWith('ი/მ')) {
    return 'ი/მ';
  }
  if (val.includes('შეზღუდული პასუხისმგებლობის საზოგადოება') || val.toLowerCase() === 'შპს') {
    return 'შპს';
  }
  if (val.includes('სააქციო საზოგადოება') || val.toLowerCase() === 'სს') {
    return 'სს';
  }
  return val;
}

async function getRegistryInfoByTin(tin: string): Promise<RegistryOrgInfo | null> {
  const body = new URLSearchParams({
    c: 'search',
    m: 'find_legal_persons',
    s_legal_person_idnumber: tin,
    s_legal_person_name: '',
    s_legal_person_form: '0',
    s_legal_person_email: '',
  });

  const response = await fetchWithTimeout(
    REGISTRY_SEARCH_URL,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      },
      body,
    },
    REGISTRY_TIMEOUT_MS,
  );

  if (!response.ok) {
    throw new Error('რეესტრიდან მონაცემების წამოღება ვერ მოხერხდა.');
  }

  const html = await response.text();
  const rows = extractTableRows(html);

  for (const row of rows) {
    const cells = extractTableCells(row);
    if (cells.length < 6) continue;

    const idCode = cleanTin(cleanHtmlText(cells[1]));
    const personalNumber = cleanTin(cleanHtmlText(cells[2]));
    const name = cleanHtmlText(cells[3]);
    const legalForm = cleanHtmlText(cells[4]) || null;
    const status = cleanHtmlText(cells[5]) || null;

    if (!name || (idCode !== tin && personalNumber !== tin)) continue;

    return {
      idCode: idCode || null,
      personalNumber: personalNumber || null,
      name,
      legalForm,
      status,
    };
  }

  return null;
}

async function getNameFromRsRegistry(tin: string): Promise<ScrapedClientInfo | null> {
  try {
    const getRes = await fetchWithTimeout('https://www.rs.ge/TaxpayersRegistry', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      },
    });

    if (!getRes.ok) return null;

    const html = await getRes.text();
    const tokenMatch = html.match(/<input[^>]+name="__RequestVerificationToken"[^>]+value="([^"]+)"/i) || 
                       html.match(/<input[^>]+value="([^"]+)"[^>]+name="__RequestVerificationToken"/i);
    if (!tokenMatch) return null;
    const token = tokenMatch[1];

    const setCookieHeaders = typeof getRes.headers.getSetCookie === 'function'
      ? getRes.headers.getSetCookie()
      : (getRes.headers.get('set-cookie') ? [getRes.headers.get('set-cookie')!] : []);
    
    const cookies = setCookieHeaders.map(header => header.split(';')[0]).join('; ');

    const bodyParams = new URLSearchParams({
      'gridData[StartRowIndex]': '0',
      'gridData[MaximumRows]': '10',
      'gridData[DataPart]': '0',
      'gridData[DataExportType]': '0',
      'gridData[IgnorePeriod]': 'false',
      'tin': tin,
      '__RequestVerificationToken': token,
    });

    const postRes = await fetchWithTimeout('https://www.rs.ge/RsGe.Module/TaxpayersRegistry/GrdSearchTaxPayers', {
      method: 'POST',
      headers: {
        'Cookie': cookies,
        'Referer': 'https://www.rs.ge/TaxpayersRegistry',
        'X-Requested-With': 'XMLHttpRequest',
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      },
      body: bodyParams.toString(),
    });

    if (!postRes.ok) return null;

    const resJson = await postRes.json();
    const rows = resJson?.Data?.Rows;
    if (rows && rows.length > 0) {
      const regSubTip = rows[0][1] || '';
      const fullName = rows[0][2] || '';
      const col0 = rows[0][0] || '';
      const col5 = rows[0][5] || '';
      const col9 = rows[0][9] || '';
      const col10 = rows[0][10] || '';

      const legal_form = normalizeLegalForm(regSubTip);
      
      const hasSmallBusiness = col5.includes('მცირე ბიზნესის სტატუსი') || col10.includes('მცირე ბიზნესის სტატუსი');
      const small_business = hasSmallBusiness ? 'მცირე' : 'არა';
      
      let small_business_date = null;
      if (hasSmallBusiness) {
        const smallBizStr = col5.includes('მცირე ბიზნესის სტატუსი') ? col5 : col10;
        const match = smallBizStr.match(/\(მინიჭების თ\.\s*([^)]+)\)/) || smallBizStr.match(/\(([^)]+)\)/);
        if (match) {
          small_business_date = match[1].trim();
        }
      }

      const isVatPayer = col9 === 'კი' || col9.toLowerCase() === 'yes';
      const vat_status = isVatPayer ? 'დღგ' : 'განთავისუფლებული';

      let status = 'აქტიური';
      if (col0 && col0 !== 'null') {
        status = col0;
      } else if (col10 && !col10.includes('მცირე ბიზნესის სტატუსი') && col10 !== 'null') {
        status = col10;
      }

      return {
        name: fullName,
        legal_form,
        small_business,
        small_business_date,
        vat_status,
        is_vat_payer: isVatPayer,
        status,
      };
    }
  } catch (err) {
    console.error('getNameFromRsRegistry error:', err);
  }
  return null;
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders,
    });
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const { tin: rawTin } = await request.json();
    const tin = cleanTin(rawTin);

    if (tin.length !== 9 && tin.length !== 11) {
      return jsonResponse({ error: 'საიდენტიფიკაციო კოდი უნდა იყოს 9 ან 11 ციფრი.' }, 400);
    }

    const isPersonalNumber = tin.length === 11;

    // 1. Try to get business/tax fields from the public TaxpayersRegistry scraper first.
    const scrapedInfo = await getNameFromRsRegistry(tin);

    let address: string | null = null;
    let name = '';
    let legal_form = 'ფიზიკური პირი';
    let small_business = 'არა';
    let small_business_date: string | null = null;
    let vat_status = 'განთავისუფლებული';
    let is_vat_payer = false;
    let status = 'არა აქტიური';

    const username = Deno.env.get('RS_EAPI_USER');
    const password = Deno.env.get('RS_EAPI_PASS');
    let token: string | null = null;

    if (username && password) {
      try {
        token = await getEapiToken(username, password);
      } catch (err) {
        console.error('Failed to get RS EAPI Token:', err);
      }
    }

    let isFoundInRs = false;
    let civilRegistryName = '';

    if (scrapedInfo) {
      isFoundInRs = true;
      name = scrapedInfo.name || '';
      legal_form = normalizeLegalForm(scrapedInfo.legal_form);
      small_business = scrapedInfo.small_business || 'არა';
      small_business_date = scrapedInfo.small_business_date || null;
      vat_status = scrapedInfo.vat_status || 'განთავისუფლებული';
      is_vat_payer = scrapedInfo.is_vat_payer || false;
      status = scrapedInfo.status || 'აქტიური';

      // Also get the address using official API if possible
      if (token) {
        try {
          const officialInfo = await getOrgInfoByTin(token, tin);
          if (officialInfo) {
            address = officialInfo.address;
          }
        } catch (err) {
          console.error('Official RS Org Info error:', err);
        }
      }
    } else {
      // Scraper returned nothing. Let's try official RS Org Info API to see if it is in RS!
      if (token) {
        try {
          const officialInfo = await getOrgInfoByTin(token, tin);
          if (officialInfo && officialInfo.name) {
            isFoundInRs = true;
            name = officialInfo.name;
            address = officialInfo.address;
            is_vat_payer = officialInfo.isVatPayer ?? false;
            vat_status = is_vat_payer ? 'დღგ' : 'განთავისუფლებული';
            
            // Map legal_form based on name/TIN
            const resolvedForm = normalizeLegalForm(name);
            const initialsRegex = /^[ა-ჰ]\.\s*[ა-ჰ]\.$/;
            legal_form = (resolvedForm === 'ფიზიკური პირი' || initialsRegex.test(resolvedForm)) 
              ? (tin.length === 11 ? 'ი/მ' : 'შპს') 
              : resolvedForm;
            status = 'აქტიური';
          }
        } catch (err) {
          console.error('Official RS Org Info error during primary check:', err);
        }
      }
    }

    // For 11-digit personal numbers the name must come from the civil registry.
    if (isPersonalNumber && token) {
      try {
        const employeeInfo = await getEmployeeInfoFromPublic(token, tin);
        if (employeeInfo && employeeInfo.FULLNAME) {
          civilRegistryName = String(employeeInfo.FULLNAME || '').trim();
        }
      } catch (err) {
        console.error('Civil registry API error during personal-name resolution:', err);
      }
    }

    if (isPersonalNumber) {
      name = civilRegistryName;
    }

    // If the name retrieved from RS is initials (e.g. "ლ. კ."), try to resolve the full name from the Civil Registry.
    const initialsRegex = /^[ა-ჰ]\.\s*[ა-ჰ]\.$/;
    if (!isPersonalNumber && isFoundInRs && initialsRegex.test(name.trim()) && token) {
      try {
        const employeeInfo = await getEmployeeInfoFromPublic(token, tin);
        if (employeeInfo && employeeInfo.FULLNAME) {
          name = employeeInfo.FULLNAME;
        }
      } catch (err) {
        console.error('Civil registry API error during initials resolution:', err);
      }
    }

    // Step B: only 11-digit records that are not in RS can use civil registry as a fallback identity source.
    if (!name && isPersonalNumber && !isFoundInRs && civilRegistryName) {
      name = civilRegistryName;
      legal_form = 'ფიზიკური პირი';
      small_business = 'არა';
      small_business_date = null;
      vat_status = 'განთავისუფლებული';
      is_vat_payer = false;
      status = 'არა აქტიური';
    } else if (!name && isPersonalNumber && !isFoundInRs && token) {
      try {
        const employeeInfo = await getEmployeeInfoFromPublic(token, tin);
        if (employeeInfo && employeeInfo.FULLNAME) {
          name = employeeInfo.FULLNAME;
          legal_form = 'ფიზიკური პირი';
          small_business = 'არა';
          small_business_date = null;
          vat_status = 'განთავისუფლებული';
          is_vat_payer = false;
          status = 'არა აქტიური';
        }
      } catch (err) {
        console.error('Civil registry API error:', err);
      }
    }

    // If still no name for 9-digit records, fallback to public registry search as a last resort.
    if (!name && !isPersonalNumber) {
      try {
        const registryInfoResult = await getRegistryInfoByTin(tin);
        if (registryInfoResult?.name) {
          name = registryInfoResult.name;
          legal_form = normalizeLegalForm(registryInfoResult.legalForm);
          status = registryInfoResult.status || 'აქტიური';
        }
      } catch (err) {
        console.error('Fallback registry search error:', err);
      }
    }

    if (!name) {
      return jsonResponse({ error: 'ორგანიზაცია ან პიროვნება ვერ მოიძებნა.' }, 404);
    }

    const resolvedData = {
      tin,
      name,
      address,
      is_vat_payer,
      isVatPayer: is_vat_payer,
      vat_status,
      legal_form,
      small_business,
      small_business_date,
      status,
    };

    return jsonResponse({
      ok: true,
      data: resolvedData,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'RS.GE lookup შეცდომა.';
    return jsonResponse({ error: message }, 500);
  }
});
