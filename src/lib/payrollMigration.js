import { monthNames } from './payroll';

const unitAliases = {
  'გრ.მ': 'linear_m',
  'გრძ.მ': 'linear_m',
  'მ3': 'cbm',
  'მ³': 'cbm',
  'კუბ.მ': 'cbm',
  'კვ/მ': 'sqm',
  'კვ.მ': 'sqm',
  'მ2': 'sqm',
  'მ²': 'sqm',
  ცალი: 'piece',
  დღიური: 'day',
  დღე: 'day',
};

const monthNumberByName = monthNames.reduce(
  (acc, name, index) => ({ ...acc, [name.trim().toLowerCase()]: index + 1 }),
  {},
);

const QUANTITY_COLUMN_UNITS = [
  { column: 9, unit: 'linear_m' },
  { column: 10, unit: 'cbm' },
  { column: 11, unit: 'sqm' },
  { column: 12, unit: 'piece' },
  { column: 13, unit: 'day' },
];

const cleanText = (value) => String(value ?? '').trim();

const cleanNumber = (value) => {
  if (value === '' || value === null || value === undefined) return 0;
  const normalized = String(value).replace(/[₾\s]/g, '').replace(',', '.');
  const number = Number(normalized);
  return Number.isFinite(number) ? number : Number.NaN;
};

const cleanPersonalNumber = (value) => {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (!digits.length) return null;
  return digits.padStart(11, '0').slice(-11);
};

const normalizeUnit = (value) => {
  if (!value) return null;
  const trimmed = cleanText(value).toLowerCase().replace(/\s+/g, '');
  for (const [alias, code] of Object.entries(unitAliases)) {
    if (alias.toLowerCase().replace(/\s+/g, '') === trimmed) return code;
  }
  return null;
};

const excelDateToISO = (value) => {
  if (!value && value !== 0) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return value.toLocaleDateString('en-CA');
  }
  if (typeof value === 'string') {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return null;
    return parsed.toLocaleDateString('en-CA');
  }
  if (typeof value === 'number') {
    const utcDays = value - 25569;
    const utcValue = utcDays * 86400;
    const parsed = new Date(utcValue * 1000);
    return parsed.toLocaleDateString('en-CA');
  }
  return null;
};

async function readSheet(sheetName, file, sheets) {
  const sheet = sheets[sheetName];
  if (!sheet) return [];
  const XLSX = await import('xlsx');
  return XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: null });
}

function parseEmployeesSheet(rows) {
  const employees = [];
  rows.slice(1).forEach((row) => {
    const personalNumber = cleanPersonalNumber(row?.[0]);
    const fullName = cleanText(row?.[1]);
    if (!fullName) return;
    employees.push({
      personal_number: personalNumber,
      full_name: fullName,
    });
  });
  return employees;
}

function parseWorkTypesSheet(rows) {
  const works = [];
  rows.slice(3).forEach((row) => {
    const description = cleanText(row?.[0]);
    const unit = cleanText(row?.[1]);
    if (!description) return;
    works.push({
      description,
      unit: normalizeUnit(unit),
    });
  });
  return works;
}

function parseJournalSheet(rows) {
  const entries = [];
  rows.slice(2).forEach((row, idx) => {
    if (!row) return;
    const workDate = excelDateToISO(row[3]);
    const fullName = cleanText(row[6]);
    const description = cleanText(row[8]);
    if (!workDate || !fullName || !description) return;

    let quantity = 0;
    let unit = null;
    for (const { column, unit: candidateUnit } of QUANTITY_COLUMN_UNITS) {
      const value = cleanNumber(row[column]);
      if (Number.isFinite(value) && value > 0) {
        quantity = value;
        unit = candidateUnit;
        break;
      }
    }
    if (!quantity || !unit) return;

    const unitPrice = cleanNumber(row[14]);
    const individualPrice = cleanNumber(row[15]);
    const total = cleanNumber(row[16]);
    const note = cleanText(row[17]);

    entries.push({
      row_number: idx + 3,
      work_date: workDate,
      full_name: fullName,
      work_description: description,
      quantity,
      unit,
      unit_price: unitPrice,
      individual_price: individualPrice,
      total,
      note,
    });
  });
  return entries;
}

function parseMonthlySummarySheet(rows) {
  if (rows.length < 5) return [];

  const yearRow = rows[0] || [];
  const subHeaderRow = rows[1] || [];

  let currentYear = null;
  const monthBlocks = [];
  yearRow.forEach((value, column) => {
    if (value === null || value === undefined) return;
    const numericYear = Number(value);
    if (Number.isInteger(numericYear) && numericYear >= 2000 && numericYear <= 2200) {
      currentYear = numericYear;
      return;
    }
    const text = cleanText(value);
    if (!text) return;
    const monthNumber = monthNumberByName[text.toLowerCase()];
    if (monthNumber && currentYear) {
      monthBlocks.push({ year: currentYear, month: monthNumber, startColumn: column });
    }
  });

  const subHeaderMap = {
    ხელფასი: 'fixed_salary',
    გამომუშავება: 'earned_excel',
    დაზღვევა: 'insurance_net',
    'კვება ': 'meal_net',
    კვება: 'meal_net',
    ბონუსი: 'bonus',
  };

  const monthRows = [];
  rows.slice(4).forEach((row) => {
    if (!row) return;
    const fullName = cleanText(row[0]);
    const personalNumber = cleanPersonalNumber(row[1]);
    if (!fullName) return;

    monthBlocks.forEach(({ year, month, startColumn }) => {
      const entry = {
        year, month,
        full_name: fullName,
        personal_number: personalNumber,
        fixed_salary: 0,
        earned_excel: 0,
        insurance_net: 0,
        meal_net: 0,
        bonus: 0,
      };
      let hasAny = false;
      for (let offset = 0; offset < 5; offset += 1) {
        const subHeader = cleanText(subHeaderRow[startColumn + offset]);
        const field = subHeaderMap[subHeader];
        if (!field) continue;
        const value = cleanNumber(row[startColumn + offset]);
        if (Number.isFinite(value) && value !== 0) {
          entry[field] = value;
          hasAny = true;
        }
      }
      if (hasAny) monthRows.push(entry);
    });
  });

  return monthRows;
}

function dedupEmployees(...lists) {
  const map = new Map();
  lists.forEach((list) => {
    list.forEach((entry) => {
      if (!entry?.full_name) return;
      const key = `${entry.personal_number || ''}|${entry.full_name}`;
      if (!map.has(key)) map.set(key, entry);
    });
  });
  return Array.from(map.values());
}

function dedupWorkTypes(...lists) {
  const map = new Map();
  lists.forEach((list) => {
    list.forEach((entry) => {
      if (!entry?.description) return;
      const key = entry.description.toLowerCase();
      const existing = map.get(key);
      if (!existing) {
        map.set(key, { description: entry.description, unit: entry.unit || null });
        return;
      }
      if (!existing.unit && entry.unit) existing.unit = entry.unit;
    });
  });
  return Array.from(map.values());
}

export async function parseHistoricalWorkbook(file) {
  const XLSX = await import('xlsx');
  const bytes = await file.arrayBuffer();
  const workbook = XLSX.read(bytes, { type: 'array', cellDates: true });
  const sheets = workbook.Sheets;

  const journalRows = await readSheet('ტაბელის ჟურნალი.', file, sheets);
  const workCatalogRows = await readSheet('ტარიფი 2', file, sheets);
  const employeeRows = await readSheet('ტარიფები', file, sheets);
  const summaryRows = await readSheet('ჯამური ხელფასი', file, sheets);

  if (journalRows.length === 0 || employeeRows.length === 0) {
    throw new Error('Excel ფაილში ვერ მოიძებნა „ტაბელის ჟურნალი" ან „ტარიფები" ფურცელი.');
  }

  const journalEntries = parseJournalSheet(journalRows);
  const employeesFromCatalog = parseEmployeesSheet(employeeRows);
  const employeesFromJournal = journalEntries.map((entry) => ({
    personal_number: null,
    full_name: entry.full_name,
  }));
  const employees = dedupEmployees(employeesFromCatalog, employeesFromJournal);

  const workTypesFromCatalog = parseWorkTypesSheet(workCatalogRows);
  const workTypesFromJournal = journalEntries.map((entry) => ({
    description: entry.work_description,
    unit: entry.unit,
  }));
  const workTypes = dedupWorkTypes(workTypesFromCatalog, workTypesFromJournal);

  const monthRows = parseMonthlySummarySheet(summaryRows);

  const hashBytes = await crypto.subtle.digest('SHA-256', bytes);
  const fileHash = [...new Uint8Array(hashBytes)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');

  return {
    file_name: file.name,
    file_hash: fileHash,
    employees,
    work_types: workTypes,
    journal_rows: journalEntries,
    month_rows: monthRows,
    stats: {
      employees: employees.length,
      work_types: workTypes.length,
      journal_rows: journalEntries.length,
      month_rows: monthRows.length,
    },
  };
}
