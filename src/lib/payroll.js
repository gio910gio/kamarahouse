export const payrollManagementRoles = ['accountant', 'admin', 'director'];

export const monthNames = [
  'იანვარი',
  'თებერვალი',
  'მარტი',
  'აპრილი',
  'მაისი',
  'ივნისი',
  'ივლისი',
  'აგვისტო',
  'სექტემბერი',
  'ოქტომბერი',
  'ნოემბერი',
  'დეკემბერი',
];

const errorMessages = {
  PAYROLL_FORBIDDEN: 'სახელფასო მოდულის მართვის უფლება არ გაქვს.',
  PAYROLL_INVALID_PERIOD: 'არჩეული პერიოდი არასწორია.',
  PAYROLL_MONTH_EXISTS: 'ეს თვე უკვე შექმნილია.',
  PAYROLL_PREVIOUS_MONTH_NOT_CLOSED: 'წინა თვე ჯერ დახურული არ არის.',
  PAYROLL_FUTURE_DATE: 'მომავალი თარიღის ჩაწერა აკრძალულია.',
  PAYROLL_QUANTITY_MUST_BE_POSITIVE: 'რაოდენობა უნდა იყოს ნულზე მეტი.',
  PAYROLL_EMPLOYEE_NOT_ACTIVE: 'არჩეულ თარიღზე თანამშრომელი არ არის აქტიური.',
  PAYROLL_MONTH_NOT_EDITABLE: 'არჩეული თვე დახურულია ან რედაქტირებადი არ არის.',
  PAYROLL_REOPEN_REQUEST_REQUIRED: 'ხელახლა გახსნილ თვეს მოქმედი მოთხოვნა არ აქვს.',
  PAYROLL_DAILY_ENTRY_CONFLICT: 'ამ თანამშრომელს ამ თარიღზე დღიური ჩანაწერი უკვე აქვს.',
  PAYROLL_PAID_ENTRY_CONFLICT: 'ამ თანამშრომელს ამ თარიღზე სხვა ანაზღაურებადი ჩანაწერი უკვე აქვს.',
  PAYROLL_TARIFF_NOT_FOUND: 'არჩეულ სამუშაოს ამ თარიღზე მოქმედი ტარიფი არ აქვს.',
  PAYROLL_DAILY_TARIFF_NOT_FOUND: 'არჩეულ დღიურ ტიპს ამ თარიღზე მოქმედი ტარიფი არ აქვს.',
  PAYROLL_QUANTITY_SCALE_INVALID: 'რაოდენობის ათწილადები საზომი ერთეულის წესს არ შეესაბამება.',
  PAYROLL_FINAL_RATE_NOT_POSITIVE: 'საერთო და ინდივიდუალური ტარიფების ჯამი ნულზე მეტი უნდა იყოს.',
  PAYROLL_OVERRIDE_REASON_REQUIRED: 'თანხის ხელით შეცვლის მიზეზი სავალდებულოა.',
  PAYROLL_DAILY_SUBENTRY_REQUIRED: 'დღიურ ჩანაწერს მინიმუმ ერთი შესრულებული სამუშაო სჭირდება.',
  PAYROLL_DAILY_SUBENTRY_INVALID: 'დღიური ქვე-ჩანაწერი სრულად არ არის შევსებული.',
  PAYROLL_DELETE_REASON_REQUIRED: 'წაშლის მიზეზი სავალდებულოა.',
  PAYROLL_ENTRY_NOT_FOUND: 'ჟურნალის ჩანაწერი ვერ მოიძებნა.',
  PAYROLL_CONCURRENCY_CONFLICT: 'ჩანაწერი სხვა მომხმარებელმა შეცვალა. განაახლე გვერდი.',
  PAYROLL_LINE_NOT_FOUND: 'თანამშრომლის სახელფასო ხაზი ვერ მოიძებნა.',
  PAYROLL_NEGATIVE_BONUS_REASON_REQUIRED: 'უარყოფითი ბონუსის მიზეზი სავალდებულოა.',
  PAYROLL_NET_CASH_NEGATIVE: 'ხელზე ასაღები თანხა უარყოფითი ვერ იქნება.',
  PAYROLL_MONTH_VALIDATION_FAILED: 'თვე დახურვის სავალდებულო შემოწმებებს ვერ გადის.',
  PAYROLL_IDEMPOTENCY_KEY_REQUIRED: 'ოპერაციის უნიკალური გასაღები ვერ შეიქმნა.',
  PAYROLL_ACCOUNTANT_REQUIRED: 'გახსნის მოთხოვნის შექმნა მხოლოდ ბუღალტერს შეუძლია.',
  PAYROLL_NOTE_ACCOUNTANT_REQUIRED: 'შენიშვნის შეცვლა მხოლოდ ბუღალტერს შეუძლია.',
  PAYROLL_REOPEN_REASON_INVALID: 'გახსნის მიზეზი 10-დან 2000 სიმბოლომდე უნდა იყოს.',
  PAYROLL_MONTH_NOT_CLOSED: 'მხოლოდ დახურული თვის გახსნა შეიძლება.',
  PAYROLL_REOPEN_TARGET_INVALID: 'მითითებული Journal ჩანაწერი ამ თვეს არ ეკუთვნის.',
  PAYROLL_REOPEN_EMPLOYEE_INVALID: 'მითითებული თანამშრომელი ვერ მოიძებნა.',
  PAYROLL_VERSION_NOT_FOUND: 'მითითებული ვერსია ვერ მოიძებნა.',
  PAYROLL_EXPORT_FORMAT_INVALID: 'ექსპორტის ფორმატი არასწორია.',
  PAYROLL_EXPORT_VERSION_INVALID: 'ექსპორტის ვერსია ამ თვეს არ ეკუთვნის.',
  PAYROLL_HISTORICAL_ADMIN_REQUIRED: 'ისტორიული მიგრაცია მხოლოდ ადმინისთვისაა.',
  PAYROLL_HISTORICAL_PAYLOAD_INVALID: 'ფაილის ნორმალიზებული მონაცემები არასწორია.',
  PAYROLL_HISTORICAL_IMPORT_NOT_FOUND: 'მიგრაციის ბაჩი ვერ მოიძებნა.',
  PAYROLL_HISTORICAL_NOT_RECONCILED: 'ჯერ რეკონსილიაცია უნდა გადათვალდეს.',
  PAYROLL_HISTORICAL_NOT_READY: 'მიგრაცია არ არის მზად commit-ისთვის (sign-off აკლია).',
  PAYROLL_HISTORICAL_EMPLOYEE_UNMAPPED: 'არსებობს თანამშრომელი, რომელიც ჯერ კიდევ უცნობია.',
  PAYROLL_HISTORICAL_WORK_TYPE_UNRESOLVED: 'არსებობს სამუშაო ერთეულის გარეშე ან mapping-ის გარეშე.',
  PAYROLL_HISTORICAL_MONTH_EXISTS: 'ერთ-ერთი იმპორტირებული თვე უკვე არსებობს — გადახედე და წაშალე ხელით.',
  PAYROLL_HISTORICAL_TARIFF_OVERLAP: 'იმპორტირებული ტარიფი ფარავს არსებულ ცოცხალ ტარიფს.',
  PAYROLL_HISTORICAL_PROFILE_NOT_FOUND: 'მითითებული თანამშრომელი ვერ მოიძებნა.',
  PAYROLL_HISTORICAL_WORK_TYPE_NOT_FOUND: 'მითითებული სამუშაო ვერ მოიძებნა.',
  PAYROLL_HISTORICAL_EMPLOYEE_NOT_FOUND: 'მითითებული მიგრაციის თანამშრომელი ვერ მოიძებნა.',
  PAYROLL_HISTORICAL_UNIT_REQUIRED: 'ერთეული აუცილებელია.',
  PAYROLL_HISTORICAL_UNIT_NOT_FOUND: 'მითითებული ერთეული ვერ მოიძებნა.',
  PAYROLL_APPROVER_REQUIRED: 'მოთხოვნის გადაწყვეტა მხოლოდ ადმინს ან დირექტორს შეუძლია.',
  PAYROLL_DECISION_INVALID: 'მოთხოვნის გადაწყვეტილება არასწორია.',
  PAYROLL_REJECTION_COMMENT_REQUIRED: 'უარყოფის კომენტარი სავალდებულოა.',
  PAYROLL_REQUEST_NOT_PENDING: 'მოთხოვნა უკვე დამუშავებულია.',
  PAYROLL_SELF_APPROVAL_FORBIDDEN: 'საკუთარი გახსნის მოთხოვნის დამტკიცება აკრძალულია.',
  PAYROLL_RECLOSE_STATE_INVALID: 'ხელახალი დახურვის მდგომარეობა შეიცვალა.',
  PAYROLL_IMPORT_ROWS_REQUIRED: 'Excel-ში საიმპორტო თანამშრომლები ვერ მოიძებნა.',
  PAYROLL_IMPORT_NOT_COMMITTABLE: 'იმპორტი უკვე შესრულებულია ან გაუქმებულია.',
  PAYROLL_DIRECTORY_KIND_INVALID: 'ცნობარის ტიპი არასწორია.',
  PAYROLL_DIRECTORY_ITEM_NOT_FOUND: 'ცნობარის ჩანაწერი ვერ მოიძებნა. განაახლე გვერდი.',
  PAYROLL_DIRECTORY_REQUIRED_FIELDS: 'სავალდებულო ველები სრულად შეავსე.',
  PAYROLL_UNIT_IN_USE: 'ერთეულის წაშლა შეუძლებელია, რადგან მას სამუშაო ან მიგრაციის ჩანაწერი იყენებს.',
  PAYROLL_WORK_TYPE_IN_USE: 'სამუშაოს წაშლა შეუძლებელია, რადგან მას ჟურნალი, დღიური ქვე-ჩანაწერი, ინდივიდუალური ტარიფი ან მიგრაცია იყენებს.',
  PAYROLL_WORK_TYPE_UNIT_LOCKED: 'სამუშაოს ერთეულის შეცვლა შეუძლებელია, რადგან სამუშაო უკვე გამოყენებულია ჟურნალში.',
  PAYROLL_DAILY_TYPE_IN_USE: 'დღიური ტიპის წაშლა შეუძლებელია, რადგან მას ჟურნალი ან ინდივიდუალური ტარიფი იყენებს.',
  PAYROLL_INDIVIDUAL_TARIFF_IN_USE: 'ინდივიდუალური ტარიფის შეცვლა ან წაშლა შეუძლებელია, რადგან მას ჟურნალის ჩანაწერი იყენებს.',
  PAYROLL_POLICY_VERSION_IN_USE: 'პოლიტიკის ვერსიის შეცვლა ან წაშლა შეუძლებელია, რადგან ის დახურულ ანგარიშში გამოიყენება.',
  PAYROLL_POLICY_ADMIN_REQUIRED: 'პოლიტიკის შეცვლა ან წაშლა მხოლოდ ადმინს ან დირექტორს შეუძლია.',
  PAYROLL_POLICY_MONTH_EXISTS: 'არჩეული თვის პოლიტიკის ვერსია უკვე არსებობს.',
  PAYROLL_TARIFF_DATES_INVALID: 'ტარიფის დასრულების თარიღი ამოქმედების თარიღზე გვიან უნდა იყოს.',
  PAYROLL_TARIFF_PERIOD_OVERLAP: 'ინდივიდუალური ტარიფის პერიოდი უკვე არსებულ პერიოდს ემთხვევა.',
  EMPLOYMENT_PERIOD_OVERLAP: 'თანამშრომლის სამუშაო პერიოდები ერთმანეთს ფარავს.',
  EMPLOYMENT_PERIOD_JOURNAL_CONFLICT: 'ახალი სამუშაო პერიოდის გარეთ ჟურნალის ჩანაწერები რჩება.',
};

export function payrollErrorMessage(error, fallback = 'ოპერაცია ვერ შესრულდა.') {
  const key = String(error?.message || '').trim();
  return errorMessages[key] || error?.details || error?.message || fallback;
}

export function payrollMonthLabel(year, month) {
  return `${monthNames[Number(month) - 1] || month} ${year}`;
}

const validationCheckMeta = {
  employees: {
    label: 'რეპორტში აკლია აქტიური თანამშრომელი',
    description: 'მიმდინარე თვეში ერთი ან მეტი აქტიური თანამშრომელი რეპორტში არ ჩანს.',
  },
  journal: {
    label: 'ჟურნალში არასრული ჩანაწერია',
    description: 'არსებობს ჩანაწერი თანამშრომლის, თანხის ან რაოდენობის გარეშე.',
  },
  daily_subentries: {
    label: 'დღიურ ჩანაწერს ქვე-ჩანაწერი აკლია',
    description: 'დღიური ტარიფის ჩანაწერი მინიმუმ ერთ ქვე-ჩანაწერს მოითხოვს.',
  },
  net_cash: {
    label: 'უარყოფითი ხელზე ასაღები თანხა',
    description: 'ერთი ან მეტი თანამშრომლის ხელზე ასაღები 0-ზე ნაკლებია.',
  },
  active_reopen_request: {
    label: 'მიმდინარე გახსნის მოთხოვნა',
    description: 'თვეზე უკვე არსებობს დამუშავებაში მყოფი გახსნის მოთხოვნა.',
  },
};

export function payrollValidationLabel(code) {
  return validationCheckMeta[code]?.label || code;
}

export function payrollValidationDescription(code) {
  return validationCheckMeta[code]?.description || '';
}

const snapshotFieldLabels = {
  fixed_salary_base: 'ფიქს. საბაზო',
  fixed_amount: 'ფიქს. დარიცხული',
  earned_amount: 'გამომუშავება',
  insurance_net: 'დაზღვევა (net)',
  insurance_gross: 'დაზღვევა (gross-up)',
  meal_net: 'კვება (net)',
  meal_gross: 'კვება (gross-up)',
  bonus: 'ბონუსი',
  bonus_reason: 'ბონუსის მიზეზი',
  gross_accrued: 'დარიცხული ხელფასი',
  net_cash: 'ხელზე ასაღები',
  note: 'შენიშვნა',
  employed_days: 'ნამუშევარი დღეები',
  calendar_days: 'კალენდარული დღეები',
  pension_enrolled: 'პენსიაში ჩართული',
  personal_number: 'პირადი ნომერი',
  employee_name: 'თანამშრომელი',
};

const numericSnapshotFields = new Set([
  'fixed_salary_base',
  'fixed_amount',
  'earned_amount',
  'insurance_net',
  'insurance_gross',
  'meal_net',
  'meal_gross',
  'bonus',
  'gross_accrued',
  'net_cash',
]);

function normalizeSnapshotValue(field, value) {
  if (value === null || value === undefined || value === '') return null;
  if (numericSnapshotFields.has(field)) return Number(Number(value).toFixed(2));
  if (field === 'pension_enrolled') return Boolean(value);
  return value;
}

export function snapshotFieldLabel(field) {
  return snapshotFieldLabels[field] || field;
}

export function isSnapshotFieldNumeric(field) {
  return numericSnapshotFields.has(field);
}

const auditIgnoredKeys = new Set([
  'id',
  'created_at',
  'updated_at',
  'lock_version',
  'created_by',
  'updated_by',
  'deleted_at',
  'deleted_by',
]);

const auditFieldLabels = {
  ...snapshotFieldLabels,
  status: 'სტატუსი',
  version: 'ვერსია',
  closed_at: 'დახურვის დრო',
  closed_by: 'ვინ დახურა',
  amount: 'თანხა',
  calculated_amount: 'გამოთვლილი თანხა',
  amount_override: 'ხელით თანხა',
  amount_override_reason: 'override მიზეზი',
  tariff_rate_snapshot: 'ტარიფი (snapshot)',
  individual_rate_snapshot: 'ინდ. ტარიფი (snapshot)',
  unit_snapshot: 'ერთეული (snapshot)',
  quantity: 'რაოდენობა',
  work_date: 'სამუშაო თარიღი',
  fixed_salary: 'ფიქს. ხელფასი',
  reason: 'მიზეზი',
  decision_comment: 'გადაწყვეტილების კომენტარი',
  effective_from: 'ამოქმედება',
  effective_to: 'დასრულება',
  rate: 'ტარიფი',
  rate_delta: '+ ტარიფი',
  start_date: 'დაწყება',
  end_date: 'დასრულება',
};

export function auditDiff(oldValues, newValues) {
  if (!oldValues && !newValues) return [];
  const keys = new Set([
    ...Object.keys(oldValues || {}),
    ...Object.keys(newValues || {}),
  ]);
  const result = [];
  keys.forEach((key) => {
    if (auditIgnoredKeys.has(key)) return;
    const a = oldValues?.[key];
    const b = newValues?.[key];
    if (JSON.stringify(a) === JSON.stringify(b)) return;
    result.push({
      key,
      label: auditFieldLabels[key] || key,
      a,
      b,
    });
  });
  return result;
}

export function diffSnapshots(versionA, versionB, fields = Object.keys(snapshotFieldLabels)) {
  return fields
    .map((field) => {
      const a = normalizeSnapshotValue(field, versionA?.[field]);
      const b = normalizeSnapshotValue(field, versionB?.[field]);
      const changed = JSON.stringify(a) !== JSON.stringify(b);
      const numeric = numericSnapshotFields.has(field) && (typeof a === 'number' || typeof b === 'number');
      const delta = numeric ? Number(((b ?? 0) - (a ?? 0)).toFixed(2)) : null;
      return { field, label: snapshotFieldLabel(field), a, b, changed, numeric, delta };
    })
    .filter((row) => row.changed);
}

export function payrollValidationLink(code, month) {
  if (!month) return null;
  switch (code) {
    case 'employees':
      return `/payroll/months/${month.id}`;
    case 'journal':
    case 'daily_subentries':
    case 'net_cash':
      return `/payroll/journal?year=${month.year}&month=${month.month}`;
    case 'active_reopen_request':
      return '/payroll/reopen-requests';
    default:
      return null;
  }
}

export function payrollMonthKey(year, month) {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function createIdempotencyKey(prefix) {
  return `${prefix}-${crypto.randomUUID()}`;
}

const cleanNumber = (value) => {
  if (value === '' || value === null || value === undefined) return 0;
  const normalized = String(value).replace(/[₾\s]/g, '').replace(',', '.');
  const number = Number(normalized);
  return Number.isFinite(number) ? number : Number.NaN;
};

const cleanPersonalNumber = (value) => String(value || '').replace(/\D/g, '').padStart(11, '0').slice(-11);

const normalizeHeader = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, '_');

const standardAliases = {
  personal_number: ['personal_number', 'პირადი_ნომერი', 'პ/ნ', 'პნ'],
  fixed_salary: ['fixed_salary', 'ფიქსირებული', 'ხელფასი'],
  insurance_net: ['insurance_net', 'დაზღვევა'],
  meal_net: ['meal_net', 'კვება'],
  bonus: ['bonus', 'ბონუსი'],
  bonus_reason: ['bonus_reason', 'ბონუსის_მიზეზი'],
  note: ['note', 'შენიშვნა'],
};

function findHeaderIndex(headers, aliases) {
  return headers.findIndex((header) => aliases.includes(normalizeHeader(header)));
}

function parseStandardRows(rows) {
  const headers = rows[0] || [];
  const indexes = Object.fromEntries(
    Object.entries(standardAliases).map(([field, aliases]) => [field, findHeaderIndex(headers, aliases)]),
  );

  if (indexes.personal_number < 0) return null;

  return rows
    .slice(1)
    .map((row, index) => ({
      row_number: index + 2,
      personal_number: cleanPersonalNumber(row[indexes.personal_number]),
      fixed_salary: indexes.fixed_salary >= 0 ? cleanNumber(row[indexes.fixed_salary]) : 0,
      insurance_net: indexes.insurance_net >= 0 ? cleanNumber(row[indexes.insurance_net]) : 0,
      meal_net: indexes.meal_net >= 0 ? cleanNumber(row[indexes.meal_net]) : 0,
      bonus: indexes.bonus >= 0 ? cleanNumber(row[indexes.bonus]) : 0,
      bonus_reason: indexes.bonus_reason >= 0 ? String(row[indexes.bonus_reason] || '').trim() : '',
      note: indexes.note >= 0 ? String(row[indexes.note] || '').trim() : '',
    }))
    .filter((row) => row.personal_number.replace(/0/g, '').length > 0);
}

function parseLegacySummaryRows(rows, year, month) {
  const yearRow = rows[0] || [];
  let activeYear = null;
  let startColumn = -1;

  yearRow.forEach((value, column) => {
    const numericYear = Number(value);
    if (Number.isInteger(numericYear) && numericYear >= 2000 && numericYear <= 2200) {
      activeYear = numericYear;
    }

    if (activeYear === Number(year) && String(value || '').trim() === monthNames[Number(month) - 1]) {
      startColumn = column;
    }
  });

  if (startColumn < 0) {
    throw new Error('არჩეული პერიოდი „ჯამური ხელფასი“ ფურცელში ვერ მოიძებნა.');
  }

  return rows
    .slice(4)
    .map((row, index) => ({
      row_number: index + 5,
      personal_number: cleanPersonalNumber(row[1]),
      fixed_salary: cleanNumber(row[startColumn]),
      insurance_net: cleanNumber(row[startColumn + 2]),
      meal_net: cleanNumber(row[startColumn + 3]),
      bonus: cleanNumber(row[startColumn + 4]),
      bonus_reason: '',
      note: '',
    }))
    .filter((row) => row.personal_number.replace(/0/g, '').length > 0);
}

export async function parsePayrollWorkbook(file, year, month, monthId) {
  const XLSX = await import('xlsx');
  const bytes = await file.arrayBuffer();
  const workbook = XLSX.read(bytes, { type: 'array', cellDates: true });
  const preferredSheet = workbook.Sheets['Payroll Import'];
  let rows = null;

  if (preferredSheet) {
    rows = parseStandardRows(XLSX.utils.sheet_to_json(preferredSheet, { header: 1, raw: false, defval: '' }));
  }

  if (!rows) {
    const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
    rows = parseStandardRows(XLSX.utils.sheet_to_json(firstSheet, { header: 1, raw: false, defval: '' }));
  }

  if (!rows && workbook.Sheets['ჯამური ხელფასი']) {
    rows = parseLegacySummaryRows(
      XLSX.utils.sheet_to_json(workbook.Sheets['ჯამური ხელფასი'], {
        header: 1,
        raw: false,
        defval: '',
      }),
      year,
      month,
    );
  }

  if (!rows?.length) {
    throw new Error('Excel-ის სავალდებულო სვეტები ან თანამშრომლების მონაცემები ვერ მოიძებნა.');
  }

  const invalidNumber = rows.find((row) =>
    [row.fixed_salary, row.insurance_net, row.meal_net, row.bonus].some((value) => Number.isNaN(value)),
  );

  if (invalidNumber) {
    throw new Error(`Excel-ის ${invalidNumber.row_number}-ე მწკრივში თანხა არასწორია.`);
  }

  const hashBytes = await crypto.subtle.digest('SHA-256', bytes);
  const fileHash = [...new Uint8Array(hashBytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

  return {
    month_id: monthId,
    file_name: file.name,
    file_hash: fileHash,
    rows,
  };
}

export async function exportPayrollExcel(report) {
  const XLSX = await import('xlsx');
  const month = report.month;
  const rows = (report.lines || []).map((line) => ({
    თანამშრომელი: line.employee_name,
    'პირადი ნომერი': line.personal_number || '',
    'ფიქსირებული საბაზო': Number(line.fixed_salary_base || 0),
    'ფიქსირებული დარიცხული': Number(line.fixed_amount || 0),
    გამომუშავება: Number(line.earned_amount || 0),
    დაზღვევა: Number(line.insurance_net || 0),
    კვება: Number(line.meal_net || 0),
    ბონუსი: Number(line.bonus || 0),
    'დარიცხული ხელფასი': Number(line.gross_accrued || 0),
    'ხელზე ასაღები': Number(line.net_cash || 0),
    შენიშვნა: line.note || '',
  }));
  const sheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'Payroll');
  XLSX.writeFile(
    workbook,
    `payroll-${payrollMonthKey(month.year, month.month)}-${month.status === 'closed' ? 'CLOSED' : 'DRAFT'}.xlsx`,
  );
}

const escapeHtml = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');

export function openPayrollPdf(report) {
  const month = report.month;
  const draftMark = month.status === 'closed' ? '' : '<div class="draft">DRAFT</div>';
  const rows = (report.lines || [])
    .map(
      (line) => `
        <tr>
          <td>${escapeHtml(line.employee_name)}</td>
          <td>${escapeHtml(line.personal_number || '')}</td>
          <td>${Number(line.fixed_amount || 0).toFixed(2)}</td>
          <td>${Number(line.earned_amount || 0).toFixed(2)}</td>
          <td>${Number(line.insurance_net || 0).toFixed(2)}</td>
          <td>${Number(line.meal_net || 0).toFixed(2)}</td>
          <td>${Number(line.bonus || 0).toFixed(2)}</td>
          <td>${Number(line.gross_accrued || 0).toFixed(2)}</td>
          <td>${Number(line.net_cash || 0).toFixed(2)}</td>
        </tr>`,
    )
    .join('');
  const printWindow = window.open('', '_blank', 'noopener,noreferrer');

  if (!printWindow) {
    throw new Error('ბრაუზერმა ბეჭდვის ფანჯარა დაბლოკა.');
  }

  printWindow.document.write(`<!doctype html>
    <html lang="ka">
      <head>
        <meta charset="utf-8" />
        <title>Payroll ${payrollMonthKey(month.year, month.month)}</title>
        <style>
          body { font-family: Arial, sans-serif; color: #111827; margin: 24px; }
          h1 { font-size: 20px; margin: 0 0 4px; }
          .meta { color: #475569; margin-bottom: 18px; }
          .draft { position: fixed; inset: 38% auto auto 24%; transform: rotate(-24deg); color: rgba(185,28,28,.14); font-size: 110px; font-weight: 900; }
          table { width: 100%; border-collapse: collapse; font-size: 9px; }
          th, td { border: 1px solid #cbd5e1; padding: 5px; text-align: right; }
          th:first-child, td:first-child, th:nth-child(2), td:nth-child(2) { text-align: left; }
          th { background: #e2e8f0; }
          @media print { body { margin: 8mm; } }
        </style>
      </head>
      <body>
        ${draftMark}
        <h1>KamaraHouse - სახელფასო რეპორტი</h1>
        <div class="meta">${escapeHtml(payrollMonthLabel(month.year, month.month))} · ${escapeHtml(month.status)}</div>
        <table>
          <thead><tr><th>თანამშრომელი</th><th>პ/ნ</th><th>ფიქს.</th><th>გამომ.</th><th>დაზღ.</th><th>კვება</th><th>ბონუსი</th><th>დარიცხ.</th><th>ხელზე</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        <script>window.onload = () => window.print();</script>
      </body>
    </html>`);
  printWindow.document.close();
}
