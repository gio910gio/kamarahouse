
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Download, FileSpreadsheet, Pencil, Plus, RefreshCw, Trash2, Upload, X } from 'lucide-react';
import EmptyState from '../components/EmptyState';
import PhoneInput from '../components/PhoneInput';
import { supabase } from '../lib/supabaseClient';
import { formatDate } from '../lib/format';
import { formatPhoneDisplay } from '../lib/phone';
import { cachedQuery, invalidateQueryCache } from '../lib/queryCache';
import { getDottedInitials, getFullName, matchesSelectFilter, matchesTextFilter } from '../lib/tableFilters';
import { useAuth } from '../context/AuthContext';
import './DataPages.css';

const initialClient = {
  name: '',
  identification_number: '',
  phone: '',
  phones: [''],
  address: '',
  addresses: [''],
  comment: '',
  is_vat_payer: false,
  vat_status: 'განთავისუფლებული',
  legal_form: 'ფიზიკური პირი',
  small_business: 'არა',
  small_business_date: null,
  status: 'არა აქტიური',
  rs_lookup_checked_at: null,
};

const initialClientFilters = {
  name: '',
  identification_number: '',
  phone: '',
  vat_status: '',
  legal_form: '',
  small_business: '',
  status: '',
  created_at: '',
  created_by: '',
};

const initialClientSort = {
  field: '',
  direction: 'asc',
};

const maxClientAddresses = 10;
const maxClientPhones = 5;
const importBatchSize = 10;
const bulkBatchSize = 10;
const clientFetchBatchSize = 1000;
const pageSizeOptions = [10, 30, 50, 100];
const clientSelectColumns = [
  'id',
  'name',
  'identification_number',
  'phone',
  'phones',
  'address',
  'addresses',
  'comment',
  'is_vat_payer',
  'vat_status',
  'legal_form',
  'small_business',
  'small_business_date',
  'status',
  'rs_lookup_checked_at',
  'created_by',
  'created_at',
].join(',');
const clientServerSortColumns = {
  identification_number: 'identification_number',
  legal_form: 'legal_form',
  name: 'name',
  phone: 'phone',
  vat_status: 'vat_status',
  small_business: 'small_business',
  status: 'status',
  created_at: 'created_at',
};
const clientLocalFilterFields = ['phone', 'created_at', 'created_by'];
const clientLocalSortFields = ['created_by'];

const importInitialProgress = {
  processed: 0,
  total: 0,
  percent: 0,
};

const cleanIdentificationNumber = (value) => String(value || '').replace(/\D/g, '').slice(0, 11);

const normalizeQueryFilter = (value) => String(value || '').trim();

const hasActiveFilters = (filterValues) =>
  Object.values(filterValues).some((value) => normalizeQueryFilter(value));

const getFilterKey = (filterValues) => JSON.stringify(filterValues);

const getIlikePattern = (value) => `%${normalizeQueryFilter(value).replace(/[\\%_]/g, '\\$&')}%`;

const requiresLocalClientProcessing = (filterValues, sortConfig) =>
  clientLocalFilterFields.some((field) => normalizeQueryFilter(filterValues[field])) ||
  clientLocalSortFields.includes(sortConfig.field);

const isValidIdentificationNumber = (value) => {
  const identificationNumber = cleanIdentificationNumber(value);

  return identificationNumber.length === 9 || identificationNumber.length === 11;
};

const normalizeExcelHeader = (value) =>
  String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');

const loadXlsx = () => import('xlsx');

const getExcelColumnCount = (rows) =>
  rows.reduce((max, row) => Math.max(max, Array.isArray(row) ? row.length : 0), 0);

const findHeaderColumn = (headers, matchers) =>
  headers.findIndex((header) => {
    const normalized = normalizeExcelHeader(header);

    return matchers.some((matcher) => normalized.includes(matcher));
  });

const findIdentificationColumn = (headers, rows) => {
  const headerIndex = findHeaderColumn(headers, [
    'ს/ნ',
    'სნ',
    'პ/ნ',
    'პნ',
    'საიდ',
    'საიდენტიფიკაციო',
    'საინდეფიკაციო',
    'იდენტიფიკაციო',
    'საგადასახადო',
    'tin',
    'taxid',
    'taxcode',
    'identification',
  ]);

  if (headerIndex >= 0) return headerIndex;

  const columnCount = getExcelColumnCount(rows);
  let bestIndex = -1;
  let bestScore = 0;

  for (let index = 0; index < columnCount; index += 1) {
    const score = rows.reduce((count, row) => count + (isValidIdentificationNumber(row?.[index]) ? 1 : 0), 0);

    if (score > bestScore) {
      bestScore = score;
      bestIndex = index;
    }
  }

  return bestIndex;
};

const findPhoneColumn = (headers, rows, identificationColumn) => {
  const headerIndex = findHeaderColumn(headers, ['ტელ', 'მობილ', 'phone', 'mobile']);

  if (headerIndex >= 0) return headerIndex;

  const columnCount = getExcelColumnCount(rows);

  if (identificationColumn >= 0 && identificationColumn + 1 < columnCount) {
    return identificationColumn + 1;
  }

  return -1;
};

const readClientImportFile = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = async (event) => {
      try {
        const XLSX = await loadXlsx();
        const data = new Uint8Array(event.target?.result || []);
        const workbook = XLSX.read(data, { type: 'array' });
        const firstSheetName = workbook.SheetNames[0];

        if (!firstSheetName) {
          throw new Error('Excel ფაილი ცარიელია.');
        }

        const sheet = workbook.Sheets[firstSheetName];
        const rows = XLSX.utils
          .sheet_to_json(sheet, { header: 1, defval: '' })
          .filter((row) => Array.isArray(row) && row.some((cell) => String(cell || '').trim()));

        if (rows.length === 0) {
          throw new Error('Excel ფაილი ცარიელია.');
        }

        const firstRow = rows[0] || [];
        const firstRowHasHeaders =
          findHeaderColumn(firstRow, ['ს/ნ', 'სნ', 'პ/ნ', 'პნ', 'საიდ', 'საიდენტიფიკაციო', 'საინდეფიკაციო', 'იდენტიფიკაციო', 'tin', 'tax']) >= 0 ||
          findHeaderColumn(firstRow, ['ტელ', 'მობილ', 'phone', 'mobile']) >= 0;
        const headers = firstRowHasHeaders ? firstRow : [];
        const dataRows = firstRowHasHeaders ? rows.slice(1) : rows;
        const identificationColumn = findIdentificationColumn(headers, dataRows);
        const phoneColumn = findPhoneColumn(headers, dataRows, identificationColumn);

        if (identificationColumn < 0) {
          throw new Error('Excel ფაილში ს/ნ ან საიდენტიფიკაციო ნომრის სვეტი ვერ მოიძებნა.');
        }

        const records = dataRows.map((row, index) => {
          const rowNumber = index + (firstRowHasHeaders ? 2 : 1);

          return {
            rowNumber,
            identificationNumber: cleanIdentificationNumber(row[identificationColumn]),
            phone: phoneColumn >= 0 ? String(row[phoneColumn] || '').trim() : '',
            originalRow: row,
          };
        });

        resolve(records);
      } catch (error) {
        reject(error);
      }
    };

    reader.onerror = () => reject(new Error('Excel ფაილის წაკითხვა ვერ მოხერხდა.'));
    reader.readAsArrayBuffer(file);
  });

const downloadWorkbook = async (rows, fileName, sheetName) => {
  const XLSX = await loadXlsx();
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();

  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);

  const output = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([output], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

const cleanAddresses = (addresses, fallbackAddress = '') => {
  const source = Array.isArray(addresses) ? addresses : [];
  const merged = [...source, fallbackAddress]
    .map((address) => String(address || '').trim())
    .filter(Boolean);

  return [...new Set(merged)].slice(0, maxClientAddresses);
};

const normalizeAddresses = (addresses, fallbackAddress = '') => {
  const source = Array.isArray(addresses) ? addresses : [];
  const values = source.length > 0 ? source : fallbackAddress ? [fallbackAddress] : [''];
  const normalized = values.map((address) => String(address || '')).slice(0, maxClientAddresses);

  return normalized.length > 0 ? normalized : [''];
};

const cleanPhones = (phones, fallbackPhone = '') => {
  const source = Array.isArray(phones) ? phones : [];
  const merged = [...source, fallbackPhone]
    .map((phone) => formatPhoneDisplay(phone) || String(phone || '').trim())
    .filter(Boolean);

  return [...new Set(merged)].slice(0, maxClientPhones);
};

const normalizePhones = (phones, fallbackPhone = '') => {
  const source = Array.isArray(phones) ? phones : [];
  const values = source.length > 0 ? source : fallbackPhone ? [fallbackPhone] : [''];
  const normalized = values.map((phone) => String(phone || '')).slice(0, maxClientPhones);

  return normalized.length > 0 ? normalized : [''];
};

const vatStatusOptions = [
  { value: 'დღგ', label: 'დღგ', isVatPayer: true, tone: 'status-success' },
  { value: 'განთავისუფლებული', label: 'განთავისუფლებული', isVatPayer: false, tone: 'status-muted' },
];

const getVatStatusFromBoolean = (value) => {
  if (value === true) return 'დღგ';
  if (value === false) return 'განთავისუფლებული';
  return 'განთავისუფლებული';
};

const getVatStatusOption = (value) => vatStatusOptions.find((option) => option.value === value) || null;

const resolveVatStatus = (client) => client.vat_status || getVatStatusFromBoolean(client.is_vat_payer);

const getLookupVatPayer = (lookupInfo) =>
  typeof lookupInfo?.is_vat_payer === 'boolean' ? lookupInfo.is_vat_payer : lookupInfo?.isVatPayer ?? false;

const escapeRegExp = (value) => String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const stripLegalFormPrefix = (name, legalForm) => {
  const trimmedName = String(name || '').trim();
  const trimmedLegalForm = String(legalForm || '').trim();

  if (!trimmedName || !trimmedLegalForm) return trimmedName;

  const prefixPattern = new RegExp(`^${escapeRegExp(trimmedLegalForm)}\\s+`, 'u');

  if (!prefixPattern.test(trimmedName)) return trimmedName;

  const strippedName = trimmedName.replace(prefixPattern, '').trim();

  return strippedName || trimmedName;
};

const getLegalFormPrefix = (legalForm) => {
  const value = String(legalForm || '').trim();

  if (!value || value === 'ფიზიკური პირი') return '';
  if (value.includes('შპს') || value.includes('შეზღუდული პასუხისმგებლობის საზოგადოება')) return 'შპს';
  if (value === 'სს' || value.includes('სააქციო საზოგადოება')) return 'სს';
  if (value.includes('ი/მ') || value.includes('ინდივიდუალური მეწარმე')) return 'ი/მ';

  return value;
};

const stripKnownLegalFormPrefix = (name) => {
  const trimmedName = String(name || '').trim();

  return ['შპს', 'სს', 'ი/მ'].reduce((currentName, prefix) => {
    const prefixPattern = new RegExp(`^${escapeRegExp(prefix)}\\s+`, 'u');
    return currentName.replace(prefixPattern, '').trim();
  }, trimmedName);
};

const composeClientName = (name, legalForm) => {
  const prefix = getLegalFormPrefix(legalForm);
  const bareName = stripKnownLegalFormPrefix(stripLegalFormPrefix(name, legalForm));

  if (!prefix || !bareName) return bareName;

  return `${prefix} ${bareName}`;
};

const normalizeLookupInfo = (lookupInfo, fallbackLegalForm = '') => {
  const legalForm = String(lookupInfo?.legal_form || fallbackLegalForm || '').trim();

  return {
    ...lookupInfo,
    name: composeClientName(lookupInfo?.name, legalForm),
    legal_form: legalForm || lookupInfo?.legal_form,
  };
};

const normalizeComparableValue = (value) => {
  if (Array.isArray(value)) return JSON.stringify(value.map((item) => String(item || '').trim()).filter(Boolean));
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value ?? '').trim();
};

const normalizeSortText = (value) =>
  String(value ?? '')
    .trim()
    .replace(/^[\s()+-]+/, '');

const getLeadingNumber = (value) => normalizeSortText(value).match(/^\d+/)?.[0] || '';

const compareNumericText = (left, right) => {
  const leftNumber = getLeadingNumber(left);
  const rightNumber = getLeadingNumber(right);
  const normalizedLeftNumber = leftNumber.replace(/^0+/, '') || '0';
  const normalizedRightNumber = rightNumber.replace(/^0+/, '') || '0';

  if (normalizedLeftNumber.length !== normalizedRightNumber.length) {
    return normalizedLeftNumber.length - normalizedRightNumber.length;
  }

  const numberCompare = normalizedLeftNumber.localeCompare(normalizedRightNumber);

  if (numberCompare !== 0) return numberCompare;

  return normalizeSortText(left).localeCompare(normalizeSortText(right), 'ka', {
    numeric: true,
    sensitivity: 'base',
  });
};

const compareClientSortValues = (left, right, direction) => {
  const leftText = normalizeSortText(left);
  const rightText = normalizeSortText(right);

  if (!leftText && !rightText) return 0;
  if (!leftText) return 1;
  if (!rightText) return -1;

  const leftIsNumber = Boolean(getLeadingNumber(leftText));
  const rightIsNumber = Boolean(getLeadingNumber(rightText));

  if (leftIsNumber !== rightIsNumber) {
    return leftIsNumber ? -1 : 1;
  }

  const result = leftIsNumber
    ? compareNumericText(leftText, rightText)
    : leftText.localeCompare(rightText, 'ka', {
        numeric: true,
        sensitivity: 'base',
      });

  return direction === 'desc' ? -result : result;
};

const getClientSortValue = (client, field, getClientCreatorName) => {
  switch (field) {
    case 'identification_number':
      return client.identification_number || '';
    case 'legal_form':
      return client.legal_form || 'ფიზიკური პირი';
    case 'name':
      return client.name || '';
    case 'phone':
      return cleanPhones(client.phones, client.phone)[0] || '';
    case 'vat_status':
      return resolveVatStatus(client) || '';
    case 'small_business':
      return client.small_business || 'არა';
    case 'status':
      return client.status || 'არა აქტიური';
    case 'created_at':
      return client.created_at || '';
    case 'created_by': {
      const creatorName = getClientCreatorName(client);
      return creatorName || getDottedInitials(creatorName);
    }
    default:
      return '';
  }
};

const buildClientSyncPayload = (client, lookupInfo) => {
  const normalizedLookupInfo = normalizeLookupInfo(lookupInfo, client.legal_form);
  const isVatPayer = getLookupVatPayer(lookupInfo);
  const address = normalizedLookupInfo.address || client.address || null;
  const addresses = normalizedLookupInfo.address
    ? [normalizedLookupInfo.address, ...cleanAddresses(client.addresses, client.address).filter((item) => item !== normalizedLookupInfo.address)].slice(0, maxClientAddresses)
    : cleanAddresses(client.addresses, client.address);

  return {
    name: normalizedLookupInfo.name,
    address,
    addresses,
    is_vat_payer: isVatPayer,
    vat_status: normalizedLookupInfo.vat_status || getVatStatusFromBoolean(isVatPayer),
    legal_form: normalizedLookupInfo.legal_form || client.legal_form || 'ფიზიკური პირი',
    small_business: normalizedLookupInfo.small_business || client.small_business || 'არა',
    small_business_date: normalizedLookupInfo.small_business_date || null,
    status: normalizedLookupInfo.status || client.status || 'არა აქტიური',
    rs_lookup_checked_at: new Date().toISOString(),
  };
};

const getChangedSyncFields = (client, payload) =>
  ['name', 'address', 'addresses', 'is_vat_payer', 'vat_status', 'legal_form', 'small_business', 'small_business_date', 'status']
    .filter((field) => normalizeComparableValue(client[field]) !== normalizeComparableValue(payload[field]));

const getPaginationItems = (currentPage, totalPages) => {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  const pages = new Set([1, totalPages, currentPage, currentPage - 1, currentPage + 1]);

  if (currentPage <= 4) {
    [2, 3, 4, 5].forEach((page) => pages.add(page));
  }

  if (currentPage >= totalPages - 3) {
    [totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1].forEach((page) => pages.add(page));
  }

  const sortedPages = [...pages].filter((page) => page >= 1 && page <= totalPages).sort((a, b) => a - b);
  const items = [];

  sortedPages.forEach((page, index) => {
    if (index > 0 && page - sortedPages[index - 1] > 1) {
      items.push('ellipsis');
    }

    items.push(page);
  });

  return items;
};

const Clients = () => {
  const { profile } = useAuth();
  const [clients, setClients] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [form, setForm] = useState(initialClient);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [bulkUpdating, setBulkUpdating] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bulkProgress, setBulkProgress] = useState({ processed: 0, total: 0 });
  const [bulkSummary, setBulkSummary] = useState(null);
  const [bulkFailedRows, setBulkFailedRows] = useState([]);
  const [bulkCancelRequested, setBulkCancelRequested] = useState(false);
  const [fetchingRsInfo, setFetchingRsInfo] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [editingClientId, setEditingClientId] = useState(null);
  const [deletingClientId, setDeletingClientId] = useState(null);
  const [importFile, setImportFile] = useState(null);
  const [importingClients, setImportingClients] = useState(false);
  const [importProgress, setImportProgress] = useState(importInitialProgress);
  const [importSummary, setImportSummary] = useState(null);
  const [importFailedRows, setImportFailedRows] = useState([]);
  const [importError, setImportError] = useState('');
  const [importCancelRequested, setImportCancelRequested] = useState(false);
  const [filters, setFilters] = useState(initialClientFilters);
  const [selectedClientIds, setSelectedClientIds] = useState(() => new Set());
  const [selectedFilterKey, setSelectedFilterKey] = useState('');
  const [selectingAllFiltered, setSelectingAllFiltered] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [sortConfig, setSortConfig] = useState(initialClientSort);
  const [totalFilteredClients, setTotalFilteredClients] = useState(0);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [lookupMessage, setLookupMessage] = useState('');
  const [lastSearchedTin, setLastSearchedTin] = useState('');
  const importCancelRequestedRef = useRef(false);
  const bulkCancelRequestedRef = useRef(false);
  const selectAllFilteredRef = useRef(null);
  const profilesByIdRef = useRef({});
  const hasLoadedClientsRef = useRef(false);

  const profilesById = useMemo(
    () =>
      profiles.reduce((map, profile) => {
        map[profile.id] = profile;
        return map;
      }, {}),
    [profiles],
  );

  const getClientCreatorName = useCallback(
    (client) => getFullName(profilesById[client.created_by]),
    [profilesById],
  );

  useEffect(() => {
    profilesByIdRef.current = profilesById;
  }, [profilesById]);

  const getClientCreatorNameFromRef = useCallback(
    (client) => getFullName(profilesByIdRef.current[client.created_by]),
    [],
  );

  const activeFilterKey = useMemo(() => getFilterKey(filters), [filters]);
  const hasClientFilters = useMemo(() => hasActiveFilters(filters), [filters]);
  const totalPages = Math.max(1, Math.ceil(totalFilteredClients / pageSize));
  const activePage = Math.min(currentPage, totalPages);
  const paginationItems = useMemo(() => getPaginationItems(activePage, totalPages), [activePage, totalPages]);
  const allFilteredSelected =
    totalFilteredClients > 0 &&
    selectedFilterKey === activeFilterKey &&
    selectedClientIds.size === totalFilteredClients;
  const someFilteredSelected = selectedClientIds.size > 0 && !allFilteredSelected;

  const filterClientRowsLocally = useCallback(
    (rows, filterValues) =>
      rows.filter((client) => {
        const address = cleanAddresses(client.addresses, client.address)[0] || '';
        const phone = cleanPhones(client.phones, client.phone)[0] || '';
        const vatStatus = resolveVatStatus(client) || '';
        const creatorName = getClientCreatorNameFromRef(client);
        const creatorInitials = getDottedInitials(creatorName);

        return (
          matchesTextFilter(`${client.name || ''} ${address}`, filterValues.name) &&
          matchesTextFilter(client.identification_number, filterValues.identification_number) &&
          matchesTextFilter(phone, filterValues.phone) &&
          matchesSelectFilter(vatStatus, filterValues.vat_status) &&
          matchesTextFilter(client.legal_form || 'ფიზიკური პირი', filterValues.legal_form) &&
          matchesSelectFilter(client.small_business || 'არა', filterValues.small_business) &&
          matchesTextFilter(client.status || 'არა აქტიური', filterValues.status) &&
          matchesTextFilter(formatDate(client.created_at), filterValues.created_at) &&
          matchesTextFilter(`${creatorName} ${creatorInitials}`, filterValues.created_by)
        );
      }),
    [getClientCreatorNameFromRef],
  );

  const sortClientRowsLocally = useCallback(
    (rows, currentSortConfig) => {
      if (!currentSortConfig.field) return rows;

      return [...rows].sort((left, right) =>
        compareClientSortValues(
          getClientSortValue(left, currentSortConfig.field, getClientCreatorNameFromRef),
          getClientSortValue(right, currentSortConfig.field, getClientCreatorNameFromRef),
          currentSortConfig.direction,
        ));
    },
    [getClientCreatorNameFromRef],
  );

  const applyClientServerFilters = useCallback((request, filterValues) => {
    let query = request;
    const nameFilter = normalizeQueryFilter(filterValues.name);
    const identificationFilter = normalizeQueryFilter(filterValues.identification_number);
    const legalFormFilter = normalizeQueryFilter(filterValues.legal_form);
    const vatStatusFilter = normalizeQueryFilter(filterValues.vat_status);
    const smallBusinessFilter = normalizeQueryFilter(filterValues.small_business);
    const statusFilter = normalizeQueryFilter(filterValues.status);

    if (nameFilter) {
      const namePattern = getIlikePattern(nameFilter);
      query = query.or(`name.ilike.${namePattern},address.ilike.${namePattern}`);
    }

    if (identificationFilter) {
      query = query.ilike('identification_number', getIlikePattern(identificationFilter));
    }

    if (legalFormFilter) {
      query = query.eq('legal_form', legalFormFilter);
    }

    if (vatStatusFilter) {
      query = query.eq('vat_status', vatStatusFilter);
    }

    if (smallBusinessFilter) {
      query = query.eq('small_business', smallBusinessFilter);
    }

    if (statusFilter) {
      query = query.ilike('status', getIlikePattern(statusFilter));
    }

    return query;
  }, []);

  const applyClientServerSort = useCallback((request, currentSortConfig) => {
    const sortColumn = clientServerSortColumns[currentSortConfig.field];

    if (!sortColumn) {
      return request.order('created_at', { ascending: false });
    }

    return request.order(sortColumn, {
      ascending: currentSortConfig.direction === 'asc',
      nullsFirst: false,
    });
  }, []);

  const fetchAllMatchingClients = useCallback(
    async (selectColumns = clientSelectColumns, options = {}) => {
      const loadedClients = [];
      let from = 0;
      let hasMore = true;

      while (hasMore) {
        const to = from + clientFetchBatchSize - 1;
        let request = supabase.from('clients').select(selectColumns);

        request = applyClientServerFilters(request, filters);

        if (options.order !== false) {
          request = applyClientServerSort(request, sortConfig);
        }

        const { data, error: loadError } = await request.range(from, to);

        if (loadError) throw loadError;

        loadedClients.push(...(data || []));
        hasMore = (data || []).length === clientFetchBatchSize;
        from += clientFetchBatchSize;
      }

      return loadedClients;
    },
    [applyClientServerFilters, applyClientServerSort, filters, sortConfig],
  );

  const fetchProcessedClientRows = useCallback(async () => {
    const loadedClients = await fetchAllMatchingClients(clientSelectColumns);
    const filteredRows = filterClientRowsLocally(loadedClients, filters);

    return sortClientRowsLocally(filteredRows, sortConfig);
  }, [fetchAllMatchingClients, filterClientRowsLocally, filters, sortClientRowsLocally, sortConfig]);

  const fetchClientsByIds = useCallback(async (clientIds) => {
    const orderedIds = [...clientIds];
    const loadedClients = [];

    for (let index = 0; index < orderedIds.length; index += clientFetchBatchSize) {
      const batch = orderedIds.slice(index, index + clientFetchBatchSize);
      const { data, error: loadError } = await supabase
        .from('clients')
        .select(clientSelectColumns)
        .in('id', batch);

      if (loadError) throw loadError;

      loadedClients.push(...(data || []));
    }

    const clientsById = new Map(loadedClients.map((client) => [client.id, client]));

    return orderedIds.map((clientId) => clientsById.get(clientId)).filter(Boolean);
  }, []);

  const fetchFilteredClientIds = useCallback(async () => {
    if (requiresLocalClientProcessing(filters, sortConfig)) {
      const rows = await fetchProcessedClientRows();
      return rows.map((client) => client.id);
    }

    const rows = await fetchAllMatchingClients('id', { order: false });
    return rows.map((client) => client.id);
  }, [fetchAllMatchingClients, fetchProcessedClientRows, filters, sortConfig]);

  const loadProfiles = useCallback(async ({ force = false } = {}) => {
    const { data: profilesData, error: profilesError } = await cachedQuery(
      'clients:profiles',
      () => supabase
        .from('profiles')
        .select('id, full_name, first_name, last_name'),
      { force, ttlMs: 300_000 },
    );

    setProfiles(profilesError ? [] : profilesData || []);
  }, []);

  const loadClients = useCallback(async ({ force = false } = {}) => {
    const showInitialLoading = !hasLoadedClientsRef.current;

    if (showInitialLoading) {
      setLoading(true);
    }

    setError('');

    try {
      const requestKey = JSON.stringify({
        currentPage,
        filters,
        pageSize,
        sortConfig,
      });

      if (requiresLocalClientProcessing(filters, sortConfig)) {
        const rows = await cachedQuery(
          `clients:processed:${requestKey}`,
          fetchProcessedClientRows,
          { force, ttlMs: 20_000 },
        );
        const nextTotalPages = Math.max(1, Math.ceil(rows.length / pageSize));
        const safePage = Math.min(currentPage, nextTotalPages);
        const start = (safePage - 1) * pageSize;

        setClients(rows.slice(start, start + pageSize));
        setTotalFilteredClients(rows.length);

        if (safePage !== currentPage) {
          setCurrentPage(safePage);
        }

        return;
      }

      const start = (currentPage - 1) * pageSize;
      let request = supabase
        .from('clients')
        .select(clientSelectColumns, { count: 'exact' });

      request = applyClientServerFilters(request, filters);
      request = applyClientServerSort(request, sortConfig);

      const { data, count, error: loadError } = await cachedQuery(
        `clients:page:${requestKey}`,
        () => request.range(start, start + pageSize - 1),
        { force, ttlMs: 20_000 },
      );

      if (loadError) throw loadError;

      setClients(data || []);
      setTotalFilteredClients(count || 0);
    } catch (loadError) {
      setError(loadError.message);
      if (!hasLoadedClientsRef.current) {
        setClients([]);
        setTotalFilteredClients(0);
      }
    } finally {
      hasLoadedClientsRef.current = true;
      setLoading(false);
    }
  }, [
    applyClientServerFilters,
    applyClientServerSort,
    currentPage,
    fetchProcessedClientRows,
    filters,
    pageSize,
    sortConfig,
  ]);

  const refreshClients = useCallback(async () => {
    invalidateQueryCache('clients');
    invalidateQueryCache('directory:clients');
    await loadClients({ force: true });
  }, [loadClients]);

  useEffect(() => {
    void loadProfiles();
  }, [loadProfiles]);

  useEffect(() => {
    void loadClients();
  }, [loadClients]);

  useEffect(() => {
    setCurrentPage((page) => Math.min(Math.max(page, 1), totalPages));
  }, [totalPages]);

  useEffect(() => {
    if (!selectAllFilteredRef.current) return;
    selectAllFilteredRef.current.indeterminate = someFilteredSelected;
  }, [someFilteredSelected]);

  useEffect(() => {
    if (!isCreateOpen) return undefined;

    const handleEscape = (event) => {
      if (event.key === 'Escape' && !saving) {
        setIsCreateOpen(false);
        setError('');
      }
    };

    window.addEventListener('keydown', handleEscape);

    return () => window.removeEventListener('keydown', handleEscape);
  }, [isCreateOpen, saving]);

  useEffect(() => {
    if (!isImportOpen) return undefined;

    const handleEscape = (event) => {
      if (event.key === 'Escape' && !importingClients) {
        setIsImportOpen(false);
      }
    };

    window.addEventListener('keydown', handleEscape);

    return () => window.removeEventListener('keydown', handleEscape);
  }, [importingClients, isImportOpen]);

  const openCreateModal = () => {
    setForm(initialClient);
    setEditingClientId(null);
    setError('');
    setMessage('');
    setLookupMessage('');
    setLastSearchedTin('');
    setIsCreateOpen(true);
  };

  const openImportModal = () => {
    importCancelRequestedRef.current = false;
    setImportFile(null);
    setImportingClients(false);
    setImportProgress(importInitialProgress);
    setImportSummary(null);
    setImportFailedRows([]);
    setImportError('');
    setImportCancelRequested(false);
    setMessage('');
    setError('');
    setIsImportOpen(true);
  };

  const openEditModal = (client) => {
    setForm({
      name: client.name || '',
      identification_number: client.identification_number || '',
      phone: client.phone || '',
      phones: normalizePhones(cleanPhones(client.phones, client.phone)),
      address: client.address || '',
      addresses: normalizeAddresses(cleanAddresses(client.addresses, client.address)),
      comment: client.comment || '',
      is_vat_payer: client.is_vat_payer ?? false,
      vat_status: client.vat_status || getVatStatusFromBoolean(client.is_vat_payer),
      legal_form: client.legal_form || 'ფიზიკური პირი',
      small_business: client.small_business || 'არა',
      small_business_date: client.small_business_date || null,
      status: client.status || 'არა აქტიური',
      rs_lookup_checked_at: client.rs_lookup_checked_at || null,
    });
    setEditingClientId(client.id);
    setError('');
    setMessage('');
    setLookupMessage('');
    setLastSearchedTin(client.identification_number || '');
    setIsCreateOpen(true);
  };

  const closeCreateModal = () => {
    if (saving) return;
    setIsCreateOpen(false);
    setForm(initialClient);
    setEditingClientId(null);
    setError('');
    setLookupMessage('');
    setLastSearchedTin('');
  };

  const closeImportModal = () => {
    if (importingClients) {
      importCancelRequestedRef.current = true;
      setImportCancelRequested(true);
      return;
    }

    setIsImportOpen(false);
    setImportFile(null);
    setImportError('');
  };

  const updateForm = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const updateFilter = (field, value) => {
    setFilters((current) => ({ ...current, [field]: value }));
    setSelectedClientIds(new Set());
    setSelectedFilterKey('');
    setCurrentPage(1);
  };

  const updateSort = (field) => {
    setSortConfig((current) => ({
      field,
      direction: current.field === field && current.direction === 'asc' ? 'desc' : 'asc',
    }));
    setCurrentPage(1);
  };

  const renderSortIcon = (field) => {
    if (sortConfig.field !== field) return <ArrowUpDown size={14} />;
    return sortConfig.direction === 'asc' ? <ArrowUp size={14} /> : <ArrowDown size={14} />;
  };

  const renderSortableHeader = (label, field) => (
    <button
      className={`table-sort-button ${sortConfig.field === field ? 'active' : ''}`}
      type="button"
      onClick={() => updateSort(field)}
      aria-label={`${label} სორტირება`}
      title={`${label} სორტირება`}
    >
      <span>{label}</span>
      {renderSortIcon(field)}
    </button>
  );

  const handleImportFileChange = (event) => {
    const selectedFile = event.target.files?.[0] || null;

    setImportFile(selectedFile);
    setImportProgress(importInitialProgress);
    setImportSummary(null);
    setImportFailedRows([]);
    setImportError('');
  };

  const updateIdentificationNumber = (value) => {
    const identificationNumber = value.replace(/\D/g, '').slice(0, 11);

    setLookupMessage('');
    setForm((current) => ({
      ...current,
      identification_number: identificationNumber,
    }));
  };

  const updateClientAddress = (index, value) => {
    setForm((current) => {
      const addresses = normalizeAddresses(current.addresses, current.address);
      const nextAddresses = [...addresses];
      nextAddresses[index] = value;

      return {
        ...current,
        address: nextAddresses[0] || '',
        addresses: nextAddresses,
      };
    });
  };

  const addClientAddress = () => {
    setForm((current) => {
      const addresses = normalizeAddresses(current.addresses, current.address);

      if (addresses.length >= maxClientAddresses) return current;

      return {
        ...current,
        addresses: [...addresses, ''],
      };
    });
  };

  const removeClientAddress = (index) => {
    setForm((current) => {
      const addresses = normalizeAddresses(current.addresses, current.address);
      const nextAddresses = addresses.filter((_, addressIndex) => addressIndex !== index);
      const safeAddresses = nextAddresses.length > 0 ? nextAddresses : [''];

      return {
        ...current,
        address: safeAddresses[0] || '',
        addresses: safeAddresses,
      };
    });
  };

  const updateClientPhone = (index, value) => {
    setForm((current) => {
      const phones = normalizePhones(current.phones, current.phone);
      const nextPhones = [...phones];
      nextPhones[index] = value;

      return {
        ...current,
        phone: nextPhones[0] || '',
        phones: nextPhones,
      };
    });
  };

  const addClientPhone = () => {
    setForm((current) => {
      const phones = normalizePhones(current.phones, current.phone);

      if (phones.length >= maxClientPhones) return current;

      return {
        ...current,
        phones: [...phones, ''],
      };
    });
  };

  const removeClientPhone = (index) => {
    setForm((current) => {
      const phones = normalizePhones(current.phones, current.phone);
      const nextPhones = phones.filter((_, phoneIndex) => phoneIndex !== index);
      const safePhones = nextPhones.length > 0 ? nextPhones : [''];

      return {
        ...current,
        phone: safePhones[0] || '',
        phones: safePhones,
      };
    });
  };

  const updateVatStatus = (vatStatus) => {
    const option = getVatStatusOption(vatStatus);

    setForm((current) => ({
      ...current,
      vat_status: option?.value || null,
      is_vat_payer: option ? option.isVatPayer : null,
    }));
  };
  const fetchRsInfo = useCallback(async (identificationNumber) => {
    const { data, error: lookupError } = await supabase.functions.invoke('rs-org-info', {
      body: { tin: identificationNumber },
    });

    if (lookupError) {
      let errorMessage = lookupError.message || 'რეესტრიდან მონაცემები ვერ წამოვიღეთ.';

      if (lookupError.context) {
        try {
          const errorBody = await lookupError.context.json();
          errorMessage = errorBody.error || errorMessage;
        } catch {
          // Keep the Supabase function error message when the body is not JSON.
        }
      }

      throw new Error(errorMessage);
    }

    if (data?.error || !data?.data) {
      throw new Error(data?.error || 'რეესტრიდან მონაცემები ვერ წამოვიღეთ.');
    }

    return normalizeLookupInfo(data.data);
  }, []);

  const applyRsInfoToForm = useCallback((rsInfo) => {
    const checkedAt = new Date().toISOString();

    setForm((current) => {
      const normalizedRsInfo = normalizeLookupInfo(rsInfo, current.legal_form);

      return {
        ...current,
        name: normalizedRsInfo.name || current.name,
        address: normalizedRsInfo.address || current.address,
        addresses: normalizedRsInfo.address
          ? [normalizedRsInfo.address, ...normalizeAddresses(current.addresses, current.address).slice(1)].slice(0, maxClientAddresses)
          : current.addresses,
        is_vat_payer: getLookupVatPayer(normalizedRsInfo),
        vat_status: normalizedRsInfo.vat_status || getVatStatusFromBoolean(getLookupVatPayer(normalizedRsInfo)),
        legal_form: normalizedRsInfo.legal_form || 'ფიზიკური პირი',
        small_business: normalizedRsInfo.small_business || 'არა',
        small_business_date: normalizedRsInfo.small_business_date || null,
        status: normalizedRsInfo.status || 'არა აქტიური',
        rs_lookup_checked_at: checkedAt,
      };
    });

    return checkedAt;
  }, []);

  const lookupRsInfo = useCallback(async (tinToSearch) => {
    const identificationNumber = (typeof tinToSearch === 'string' ? tinToSearch : form.identification_number).trim();

    if (identificationNumber.length !== 9 && identificationNumber.length !== 11) {
      return;
    }

    setFetchingRsInfo(true);
    setLookupMessage('');
    setError('');
    setLastSearchedTin(identificationNumber);

    try {
      const rsInfo = await fetchRsInfo(identificationNumber);
      applyRsInfoToForm(rsInfo);
      setLookupMessage('მონაცემები წარმატებით განახლდა.');
    } catch (lookupError) {
      setLookupMessage(lookupError.message);
    } finally {
      setFetchingRsInfo(false);
    }
  }, [fetchRsInfo, applyRsInfoToForm, form.identification_number]);
  useEffect(() => {
    const identificationNumber = (form.identification_number || '').trim();
    if (
      (identificationNumber.length === 9 || identificationNumber.length === 11) &&
      identificationNumber !== lastSearchedTin &&
      isCreateOpen
    ) {
      lookupRsInfo(identificationNumber);
    }
  }, [form.identification_number, lastSearchedTin, isCreateOpen, lookupRsInfo]);

  const updateImportProgress = (processed, total) => {
    setImportProgress({
      processed,
      total,
      percent: total ? Math.round((processed / total) * 100) : 0,
    });
  };

  const downloadImportFailures = async () => {
    if (importFailedRows.length === 0) return;

    await downloadWorkbook(
      importFailedRows.map((row) => ({
        რიგი: row.rowNumber,
        'ს/ნ': row.identificationNumber,
        ტელეფონი: row.phone,
        შეცდომა: row.error,
      })),
      'clients_import_failed.xlsx',
      'ვერ აიტვირთა',
    );
  };

  const downloadBulkFailures = async () => {
    if (bulkFailedRows.length === 0) return;

    await downloadWorkbook(
      bulkFailedRows.map((row) => ({
        'ს/ნ ან პ/ნ': row.identificationNumber,
        დასახელება: row.name,
        შეცდომა: row.error,
      })),
      bulkSummary?.mode === 'delete' ? 'clients_delete_failed.xlsx' : 'clients_sync_failed.xlsx',
      'ვერ დამუშავდა',
    );
  };

  const downloadClientsExcel = async () => {
    const selectedIds = [...selectedClientIds];
    let clientsToExport;

    setError('');

    try {
      clientsToExport = selectedIds.length > 0
        ? await fetchClientsByIds(selectedIds)
        : await fetchProcessedClientRows();
    } catch (exportError) {
      setError(exportError.message || String(exportError));
      return;
    }

    if (clientsToExport.length === 0) {
      setError('ჩამოსატვირთი ჩანაწერი ვერ მოიძებნა.');
      return;
    }

    setError('');

    await downloadWorkbook(
      clientsToExport.map((client) => {
        const creatorName = getClientCreatorName(client);

        return {
          'ს/ნ ან პ/ნ': client.identification_number || '',
          'სამართლებრივი ფორმა': client.legal_form || '',
          დასახელება: client.name || '',
          ტელეფონი: cleanPhones(client.phones, client.phone).join(', '),
          დღგ: resolveVatStatus(client) || '',
          'მცირე ბიზნესი': client.small_business || '',
          'მცირე ბიზნესის თარიღი': client.small_business_date || '',
          სტატუსი: client.status || '',
          მისამართები: cleanAddresses(client.addresses, client.address).join(' | '),
          კომენტარი: client.comment || '',
          შექმნა: formatDate(client.created_at),
          დაამატა: creatorName ? `${getDottedInitials(creatorName)} (${creatorName})` : '',
        };
      }),
      selectedIds.length > 0 ? 'clients_selected.xlsx' : 'clients.xlsx',
      'კლიენტები',
    );
  };

  const toggleClientSelection = (clientId) => {
    setSelectedFilterKey('');
    setSelectedClientIds((current) => {
      const next = new Set(current);

      if (next.has(clientId)) {
        next.delete(clientId);
      } else {
        next.add(clientId);
      }

      return next;
    });
  };

  const toggleSelectAllFiltered = async () => {
    if (totalFilteredClients === 0 || selectingAllFiltered) return;

    if (allFilteredSelected) {
      setSelectedClientIds(new Set());
      setSelectedFilterKey('');
      return;
    }

    setSelectingAllFiltered(true);
    setError('');

    try {
      const filteredIds = await fetchFilteredClientIds();
      setSelectedClientIds(new Set(filteredIds));
      setSelectedFilterKey(activeFilterKey);
    } catch (selectError) {
      setError(selectError.message || String(selectError));
      setSelectedFilterKey('');
    } finally {
      setSelectingAllFiltered(false);
    }
  };

  const deleteSelectedClients = async () => {
    let selectedClients = [];

    if (selectedClientIds.size > 0) {
      try {
        selectedClients = await fetchClientsByIds([...selectedClientIds]);
      } catch (loadSelectedError) {
        setError(loadSelectedError.message || String(loadSelectedError));
        return;
      }
    }

    if (selectedClientIds.size === 0) {
      setError('ჯერ მონიშნე ის კლიენტები, რომლებზეც წაშლა უნდა შესრულდეს.');
      return;
    }

    const confirmed = window.confirm(`წავშალოთ ${selectedClients.length} მონიშნული კლიენტი? შეკვეთიანი კლიენტები გამოტოვდება.`);
    if (!confirmed) return;

    const failedRows = [];
    const summary = {
      mode: 'delete',
      updated: 0,
      unchanged: 0,
      failed: 0,
      cancelled: 0,
    };
    let processed = 0;

    setBulkDeleting(true);
    setBulkProgress({ processed: 0, total: selectedClients.length });
    setBulkSummary(null);
    setBulkFailedRows([]);
    setError('');
    setMessage('');

    try {
      for (const client of selectedClients) {
        const identificationNumber = client.identification_number || '';

        try {
          const { count, error: countError } = await supabase
            .from('orders')
            .select('id', { count: 'exact', head: true })
            .eq('client_id', client.id);

          if (countError) throw countError;

          if (count > 0) {
            throw new Error('ამ ორგანიზაციაზე უკვე არის ჩანაწერი.');
          }

          const { error: deleteError } = await supabase.from('clients').delete().eq('id', client.id);

          if (deleteError) throw deleteError;

          summary.updated += 1;
          setSelectedClientIds((current) => {
            const next = new Set(current);
            next.delete(client.id);
            return next;
          });
        } catch (deleteError) {
          summary.failed += 1;
          failedRows.push({
            identificationNumber,
            name: client.name || '',
            error: deleteError instanceof Error ? deleteError.message : 'წაშლა ვერ მოხერხდა.',
          });
        } finally {
          processed += 1;
          setBulkProgress((current) => ({ ...current, processed }));
        }
      }

      setBulkSummary(summary);
      setBulkFailedRows(failedRows);
      setMessage(`წაშლა დასრულდა. წაიშალა ${summary.updated}, ვერ წაიშალა ${summary.failed}.`);
      await refreshClients();
    } catch (deleteError) {
      setError(`წაშლა ვერ მოხერხდა: ${deleteError.message || deleteError}`);
    } finally {
      setBulkDeleting(false);
    }
  };

  const requestBulkCancel = () => {
    bulkCancelRequestedRef.current = true;
    setBulkCancelRequested(true);
  };

  const importClientsFromExcel = async () => {
    if (!importFile || importingClients) return;

    importCancelRequestedRef.current = false;
    setImportingClients(true);
    setImportCancelRequested(false);
    setImportError('');
    setMessage('');
    setImportSummary(null);
    setImportFailedRows([]);
    setImportProgress(importInitialProgress);

    try {
      const records = await readClientImportFile(importFile);

      if (records.length === 0) {
        throw new Error('Excel ფაილში მონაცემები ვერ მოიძებნა.');
      }

      const { data: existingClients, error: existingError } = await supabase
        .from('clients')
        .select('identification_number')
        .not('identification_number', 'is', null)
        .range(0, 9999);

      if (existingError) {
        throw existingError;
      }

      const existingTinSet = new Set(
        (existingClients || [])
          .map((client) => cleanIdentificationNumber(client.identification_number))
          .filter(Boolean),
      );
      const seenTinSet = new Set();
      const failedRows = [];
      const queuedRecords = [];
      const summary = {
        uploaded: 0,
        failed: 0,
        duplicates: 0,
        cancelled: 0,
        total: records.length,
      };
      let processedCount = 0;

      updateImportProgress(0, records.length);

      records.forEach((record) => {
        const identificationNumber = record.identificationNumber;

        if (!isValidIdentificationNumber(identificationNumber)) {
          summary.failed += 1;
          processedCount += 1;
          failedRows.push({
            ...record,
            error: 'ს/ნ არასწორია ან ცარიელია.',
          });
        } else if (seenTinSet.has(identificationNumber) || existingTinSet.has(identificationNumber)) {
          summary.duplicates += 1;
          processedCount += 1;
          seenTinSet.add(identificationNumber);
        } else {
          seenTinSet.add(identificationNumber);
          queuedRecords.push(record);
        }
      });

      updateImportProgress(processedCount, records.length);

      const processImportRecord = async (record) => {
        const identificationNumber = record.identificationNumber;

        if (importCancelRequestedRef.current) {
          return { status: 'cancelled', record };
        }

        try {
          const rsInfo = await fetchRsInfo(identificationNumber);
          const normalizedRsInfo = normalizeLookupInfo(rsInfo);

          if (importCancelRequestedRef.current) {
            return { status: 'cancelled', record };
          }

          const phones = cleanPhones([record.phone]);
          const addresses = cleanAddresses([normalizedRsInfo.address]);
          const isVatPayer = getLookupVatPayer(normalizedRsInfo);
          const vatStatus = normalizedRsInfo.vat_status || getVatStatusFromBoolean(isVatPayer);

          const payload = {
            name: normalizedRsInfo.name,
            identification_number: identificationNumber,
            phone: phones[0] || null,
            phones,
            address: addresses[0] || null,
            addresses,
            comment: null,
            is_vat_payer: isVatPayer,
            vat_status: vatStatus,
            legal_form: normalizedRsInfo.legal_form || 'ფიზიკური პირი',
            small_business: normalizedRsInfo.small_business || 'არა',
            small_business_date: normalizedRsInfo.small_business_date || null,
            status: normalizedRsInfo.status || 'არა აქტიური',
            rs_lookup_checked_at: new Date().toISOString(),
          };

          if (!payload.name) {
            throw new Error('RS-დან დასახელება ვერ მოიძებნა.');
          }

          const { error: saveError } = await supabase.from('clients').insert(payload);

          if (saveError) {
            throw saveError;
          }

          return { status: 'uploaded', record, identificationNumber };
        } catch (importRowError) {
          return {
            status: 'failed',
            record,
            error: importRowError instanceof Error ? importRowError.message : 'ატვირთვა ვერ მოხერხდა.',
          };
        }
      };

      for (let index = 0; index < queuedRecords.length; index += importBatchSize) {
        if (importCancelRequestedRef.current) break;

        const batch = queuedRecords.slice(index, index + importBatchSize);
        const batchResults = await Promise.all(batch.map(processImportRecord));

        batchResults.forEach((result) => {
          if (result.status === 'uploaded') {
            existingTinSet.add(result.identificationNumber);
            summary.uploaded += 1;
          } else if (result.status === 'failed') {
            summary.failed += 1;
            failedRows.push({
              ...result.record,
              error: result.error,
            });
          } else {
            summary.cancelled += 1;
          }

          processedCount += 1;
          updateImportProgress(processedCount, records.length);
        });
      }

      if (importCancelRequestedRef.current && processedCount < records.length) {
        summary.cancelled += records.length - processedCount;
        processedCount = records.length;
        updateImportProgress(processedCount, records.length);
      }

      setImportFailedRows(failedRows);
      setImportSummary(summary);
      setMessage(
        importCancelRequestedRef.current
          ? `ატვირთვა გაუქმდა. ატვირთა ${summary.uploaded}, ვერ ატვირთა ${summary.failed}, დუბლიკატი ${summary.duplicates}.`
          : `დასრულდა ატვირთვა. ატვირთა ${summary.uploaded}, ვერ ატვირთა ${summary.failed}, დუბლიკატი ${summary.duplicates}.`,
      );
      await refreshClients();
    } catch (importErrorValue) {
      setImportError(importErrorValue instanceof Error ? importErrorValue.message : 'Excel ატვირთვა ვერ მოხერხდა.');
    } finally {
      setImportingClients(false);
      setImportCancelRequested(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');

    let submitForm = form;
    const submitIdentificationNumber = cleanIdentificationNumber(submitForm.identification_number);

    if (!submitIdentificationNumber) {
      setError('საიდენტიფიკაციო ნომერი სავალდებულოა.');
      setSaving(false);
      return;
    }

    if (!isValidIdentificationNumber(submitIdentificationNumber)) {
      setError('საიდენტიფიკაციო ნომერი უნდა იყოს 9 ან 11 ციფრი.');
      setSaving(false);
      return;
    }

    if (!submitForm.name.trim() || submitIdentificationNumber !== lastSearchedTin) {
      try {
        const rsInfo = await fetchRsInfo(submitIdentificationNumber);
        const normalizedRsInfo = normalizeLookupInfo(rsInfo, submitForm.legal_form);
        const checkedAt = new Date().toISOString();

        submitForm = {
          ...submitForm,
          name: normalizedRsInfo.name || submitForm.name,
          address: normalizedRsInfo.address || submitForm.address,
          addresses: normalizedRsInfo.address
            ? [normalizedRsInfo.address, ...normalizeAddresses(submitForm.addresses, submitForm.address).slice(1)].slice(0, maxClientAddresses)
            : submitForm.addresses,
          is_vat_payer: getLookupVatPayer(normalizedRsInfo),
          vat_status: normalizedRsInfo.vat_status || getVatStatusFromBoolean(getLookupVatPayer(normalizedRsInfo)),
          legal_form: normalizedRsInfo.legal_form || submitForm.legal_form || 'ფიზიკური პირი',
          small_business: normalizedRsInfo.small_business || submitForm.small_business || 'არა',
          small_business_date: normalizedRsInfo.small_business_date || null,
          status: normalizedRsInfo.status || submitForm.status || 'არა აქტიური',
          rs_lookup_checked_at: checkedAt,
        };
        setLastSearchedTin(submitIdentificationNumber);
        setForm(submitForm);
      } catch (lookupError) {
        setError(lookupError.message);
        setSaving(false);
        return;
      }
    }

    if (!submitForm.name.trim()) {
      setError('დასახელება რეესტრიდან ვერ მოიძებნა.');
      setSaving(false);
      return;
    }

    const submitVatStatus = submitForm.vat_status || getVatStatusFromBoolean(submitForm.is_vat_payer);
    const submitVatOption = getVatStatusOption(submitVatStatus);
    const submitAddresses = cleanAddresses(submitForm.addresses, submitForm.address);
    const submitPhones = cleanPhones(submitForm.phones, submitForm.phone);

    const payload = {
      name: submitForm.name.trim(),
      identification_number: submitIdentificationNumber,
      phone: submitPhones[0] || null,
      phones: submitPhones,
      address: submitAddresses[0] || null,
      addresses: submitAddresses,
      comment: submitForm.comment.trim() || null,
      is_vat_payer: submitVatOption ? submitVatOption.isVatPayer : false,
      vat_status: submitVatStatus || 'განთავისუფლებული',
      legal_form: submitForm.legal_form || 'ფიზიკური პირი',
      small_business: submitForm.small_business || 'არა',
      small_business_date: submitForm.small_business_date || null,
      status: submitForm.status || 'არა აქტიური',
      rs_lookup_checked_at: submitForm.rs_lookup_checked_at,
    };

    const saveRequest = editingClientId
      ? supabase.from('clients').update(payload).eq('id', editingClientId)
      : supabase.from('clients').insert(payload);

    const { error: saveError } = await saveRequest;

    if (saveError) {
      setError(saveError.message);
    } else {
      setMessage(editingClientId ? 'კლიენტი განახლდა.' : 'კლიენტი დაემატა.');
      setForm(initialClient);
      setLookupMessage('');
      setEditingClientId(null);
      setIsCreateOpen(false);
      await refreshClients();
    }

    setSaving(false);
  };

  const deleteClient = async (client) => {
    setError('');
    setMessage('');
    setDeletingClientId(client.id);

    const { count, error: countError } = await supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('client_id', client.id);

    if (countError) {
      setError(countError.message);
      setDeletingClientId(null);
      return;
    }

    if (count > 0) {
      setError('კლიენტი ვერ წაიშლება, რადგან ამ ორგანიზაციაზე უკვე არის ჩანაწერი.');
      setDeletingClientId(null);
      return;
    }

    const confirmed = window.confirm(`წავშალოთ კლიენტი "${client.name}"?`);

    if (!confirmed) {
      setDeletingClientId(null);
      return;
    }

    const { error: deleteError } = await supabase.from('clients').delete().eq('id', client.id);

    if (deleteError) {
      setError(deleteError.message);
    } else {
      setMessage('კლიენტი წაიშალა.');
      await refreshClients();
    }

    setDeletingClientId(null);
  };

  const startBulkUpdate = async () => {
    let selectedClients = [];

    if (selectedClientIds.size > 0) {
      try {
        selectedClients = await fetchClientsByIds([...selectedClientIds]);
      } catch (loadSelectedError) {
        setError(loadSelectedError.message || String(loadSelectedError));
        return;
      }
    }

    if (selectedClientIds.size === 0) {
      setError('ჯერ მონიშნე ის კლიენტები, რომლებზეც სახელების სინქრონიზაცია უნდა შესრულდეს.');
      return;
    }

    const confirmed = window.confirm(`ნამდვილად გსურთ ${selectedClients.length} მონიშნული კლიენტის მონაცემების შემოწმება და განახლება RS/რეესტრიდან?`);
    if (!confirmed) return;

    bulkCancelRequestedRef.current = false;
    setBulkUpdating(true);
    setBulkProgress({ processed: 0, total: selectedClients.length });
    setBulkSummary(null);
    setBulkFailedRows([]);
    setBulkCancelRequested(false);
    setError('');
    setMessage('');

    try {
      let processed = 0;
      const failedRows = [];
      const summary = {
        mode: 'sync',
        updated: 0,
        unchanged: 0,
        failed: 0,
        cancelled: 0,
      };

      const processClient = async (client) => {
        const identificationNumber = cleanIdentificationNumber(client.identification_number);

        if (bulkCancelRequestedRef.current) {
          return { status: 'cancelled', client, identificationNumber };
        }

        if (!isValidIdentificationNumber(identificationNumber)) {
          return {
            status: 'failed',
            client,
            identificationNumber,
            error: 'საიდენტიფიკაციო ნომერი უნდა იყოს 9 ან 11 ნიშნა.',
          };
        }

        try {
          const rsInfo = await fetchRsInfo(identificationNumber);

          if (bulkCancelRequestedRef.current) {
            return { status: 'cancelled', client, identificationNumber };
          }

          if (!rsInfo?.name) {
            throw new Error('მონაცემები ვერ მოიძებნა.');
          }

          const payload = buildClientSyncPayload(client, rsInfo);
          const changedFields = getChangedSyncFields(client, payload);

          if (changedFields.length === 0) {
            return { status: 'unchanged', client, identificationNumber };
          }

          const { error: updateError } = await supabase
            .from('clients')
            .update(payload)
            .eq('id', client.id);

          if (updateError) throw updateError;

          return { status: 'updated', client, identificationNumber, changedFields };
        } catch (syncError) {
          return {
            status: 'failed',
            client,
            identificationNumber,
            error: syncError instanceof Error ? syncError.message : 'სინქრონიზაცია ვერ მოხერხდა.',
          };
        }
      };

      for (let i = 0; i < selectedClients.length; i += bulkBatchSize) {
        if (bulkCancelRequestedRef.current) break;

        const batch = selectedClients.slice(i, i + bulkBatchSize);
        const batchResults = await Promise.all(batch.map(processClient));

        batchResults.forEach((result) => {
          if (result.status === 'updated') {
            summary.updated += 1;
          } else if (result.status === 'unchanged') {
            summary.unchanged += 1;
          } else if (result.status === 'failed') {
            summary.failed += 1;
            failedRows.push({
              identificationNumber: result.identificationNumber,
              name: result.client?.name || '',
              error: result.error,
            });
          } else {
            summary.cancelled += 1;
          }

          processed += 1;
          setBulkProgress((current) => ({ ...current, processed }));
        });

        if (i + bulkBatchSize < selectedClients.length && !bulkCancelRequestedRef.current) {
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
      }

      if (bulkCancelRequestedRef.current && processed < selectedClients.length) {
        summary.cancelled += selectedClients.length - processed;
        processed = selectedClients.length;
        setBulkProgress((current) => ({ ...current, processed }));
      }

      setBulkSummary(summary);
      setBulkFailedRows(failedRows);
      setMessage(
        bulkCancelRequestedRef.current
          ? `სინქრონიზაცია გაუქმდა. განახლდა ${summary.updated}, უცვლელი ${summary.unchanged}, ვერ დამუშავდა ${summary.failed}.`
          : `სინქრონიზაცია დასრულდა. განახლდა ${summary.updated}, უცვლელი ${summary.unchanged}, ვერ დამუშავდა ${summary.failed}.`,
      );
      await refreshClients();
    } catch (err) {
      setError(`განახლება ვერ მოხერხდა: ${err.message || err}`);
    } finally {
      setBulkUpdating(false);
      setBulkCancelRequested(false);
    }
  };

  return (
    <>
      <div className="page-shell animate-fade-in">
        <div className="page-heading">
          <div className="action-row">
            {selectedClientIds.size > 0 ? (
              <span className="selection-counter">{selectedClientIds.size} მონიშნული</span>
            ) : null}
            <button className="btn btn-outline" type="button" onClick={refreshClients}>
              <RefreshCw size={16} />
              განახლება
            </button>
            <button className="btn btn-outline" type="button" onClick={openImportModal}>
              <FileSpreadsheet size={16} />
              Excel ატვირთვა
            </button>
            <button className="btn btn-outline" type="button" onClick={downloadClientsExcel}>
              <Download size={16} />
              Excel ჩამოტვირთვა
            </button>
            <button
              className="btn btn-outline"
              type="button"
              onClick={deleteSelectedClients}
              disabled={selectedClientIds.size === 0 || bulkDeleting || bulkUpdating}
              title="მონიშნული კლიენტების წაშლა"
            >
              <Trash2 size={16} />
              {bulkDeleting ? `იშლება (${bulkProgress.processed}/${bulkProgress.total})` : 'წაშლა'}
            </button>
            {profile?.role === 'admin' ? (
              <button 
                className="btn btn-outline" 
                type="button" 
                onClick={bulkUpdating ? requestBulkCancel : startBulkUpdate}
                disabled={bulkCancelRequested || bulkDeleting || (!bulkUpdating && selectedClientIds.size === 0)}
                title="მონიშნული კლიენტების მონაცემების შემოწმება და განახლება RS/რეესტრიდან"
              >
                <RefreshCw size={16} className={bulkUpdating ? 'animate-spin' : ''} />
                {bulkUpdating
                  ? bulkCancelRequested
                    ? 'უქმდება...'
                    : `გაუქმება (${bulkProgress.processed}/${bulkProgress.total})`
                  : 'სახელების სინქრონიზაცია'}
              </button>
            ) : null}
            <button className="btn btn-primary" type="button" onClick={openCreateModal}>
              <Plus size={16} />
              ახალი კლიენტი
            </button>
          </div>
        </div>

        {!isCreateOpen && error ? <div className="form-error">{error}</div> : null}
        {message ? <div className="form-success">{message}</div> : null}
        {bulkProgress.total > 0 && (bulkUpdating || bulkDeleting || bulkSummary) ? (
          <div className="import-summary">
            <div className="import-summary-title">
              {bulkSummary
                ? bulkSummary.mode === 'delete'
                  ? 'წაშლა დასრულდა'
                  : bulkSummary.cancelled
                    ? 'სინქრონიზაცია გაუქმდა'
                    : 'სინქრონიზაცია დასრულდა'
                : bulkDeleting
                  ? 'წაშლა მიმდინარეობს'
                  : 'სინქრონიზაცია მიმდინარეობს'}
            </div>
            <div className="import-progress-block">
              <div className="progress-shell" aria-label={bulkDeleting ? 'წაშლის პროგრესი' : 'სინქრონიზაციის პროგრესი'}>
                <div
                  className="progress-fill"
                  style={{
                    width: `${bulkProgress.total ? Math.round((bulkProgress.processed / bulkProgress.total) * 100) : 0}%`,
                  }}
                />
              </div>
              <div className="progress-meta">
                <span>{bulkProgress.total ? Math.round((bulkProgress.processed / bulkProgress.total) * 100) : 0}%</span>
                <span>{bulkProgress.processed}/{bulkProgress.total}</span>
                <span>{bulkCancelRequested ? 'უქმდება...' : bulkDeleting ? 'იშლება...' : bulkUpdating ? 'მუშავდება...' : 'დასრულდა.'}</span>
              </div>
            </div>
            {bulkSummary ? (
              <>
                <div className="import-summary-grid">
                  <div className="import-summary-card success">
                    <span>{bulkSummary.mode === 'delete' ? 'წაიშალა' : 'განახლდა'}</span>
                    <strong>{bulkSummary.updated}</strong>
                  </div>
                  <div className="import-summary-card muted-card">
                    <span>{bulkSummary.mode === 'delete' ? 'გამოტოვდა' : 'უცვლელი'}</span>
                    <strong>{bulkSummary.unchanged}</strong>
                  </div>
                  <div className="import-summary-card danger">
                    <span>{bulkSummary.mode === 'delete' ? 'ვერ წაიშალა' : 'ვერ დამუშავდა'}</span>
                    <strong>{bulkSummary.failed}</strong>
                  </div>
                  {bulkSummary.cancelled ? (
                    <div className="import-summary-card warning">
                      <span>გაუქმდა</span>
                      <strong>{bulkSummary.cancelled}</strong>
                    </div>
                  ) : null}
                </div>
                {bulkFailedRows.length > 0 ? (
                  <button className="btn btn-outline" type="button" onClick={downloadBulkFailures}>
                    <Download size={16} />
                    {bulkSummary.mode === 'delete' ? 'ვერ წაშლილის ჩამოტვირთვა' : 'ვერ დამუშავებულის ჩამოტვირთვა'}
                  </button>
                ) : null}
              </>
            ) : null}
          </div>
        ) : null}

        <div>
          <section className="panel">
            <div className="panel-header">
              <h3>კლიენტების სია</h3>
              <div className="table-toolbar">
                <span className="muted">{totalFilteredClients} ჩანაწერი</span>
                <label className="page-size-control">
                  <span>ჩვენება</span>
                  <select
                    value={pageSize}
                    onChange={(event) => {
                      setPageSize(Number(event.target.value));
                      setCurrentPage(1);
                    }}
                  >
                    {pageSizeOptions.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
            <div className="table-responsive">
              {loading ? (
                <EmptyState title="იტვირთება" description="კლიენტების სია იტვირთება." />
              ) : clients.length === 0 && !hasClientFilters ? (
                <EmptyState title="კლიენტები არ არის" description="დაამატე პირველი კლიენტი ახალი კლიენტის ღილაკით." />
              ) : (
                <table className="modern-table compact-table clients-table">
                  <thead>
                    <tr>
                      <th className="selection-cell">
                        <input
                          ref={selectAllFilteredRef}
                          className="row-checkbox"
                          type="checkbox"
                          checked={allFilteredSelected}
                          onChange={toggleSelectAllFiltered}
                          disabled={totalFilteredClients === 0 || selectingAllFiltered}
                          aria-label="ყველა გაფილტრული კლიენტის მონიშვნა"
                          title="ყველა გაფილტრული კლიენტის მონიშვნა"
                        />
                      </th>
                      <th>{renderSortableHeader('ს/ნ ან პ/ნ', 'identification_number')}</th>
                      <th>{renderSortableHeader('სამართლებრივი ფორმა', 'legal_form')}</th>
                      <th>{renderSortableHeader('დასახელება', 'name')}</th>
                      <th>{renderSortableHeader('ტელეფონი', 'phone')}</th>
                      <th>{renderSortableHeader('დღგ', 'vat_status')}</th>
                      <th>{renderSortableHeader('მცირე ბიზნესი', 'small_business')}</th>
                      <th>{renderSortableHeader('სტატუსი', 'status')}</th>
                      <th>{renderSortableHeader('შექმნა', 'created_at')}</th>
                      <th className="clients-col-created-by">{renderSortableHeader('დამატა', 'created_by')}</th>
                      <th></th>
                    </tr>
                    <tr className="table-filter-row">
                      <th className="selection-cell"></th>
                      <th>
                        <input
                          className="table-filter-input"
                          value={filters.identification_number}
                          onChange={(event) => updateFilter('identification_number', event.target.value)}
                          placeholder="ფილტრი"
                        />
                      </th>
                      <th>
                        <select
                          className="table-filter-input"
                          value={filters.legal_form}
                          onChange={(event) => updateFilter('legal_form', event.target.value)}
                        >
                          <option value="">ყველა</option>
                          <option value="ფიზიკური პირი">ფიზიკური პირი</option>
                          <option value="ი/მ">ი/მ</option>
                          <option value="შპს">შპს</option>
                          <option value="სს">სს</option>
                        </select>
                      </th>
                      <th>
                        <input
                          className="table-filter-input"
                          value={filters.name}
                          onChange={(event) => updateFilter('name', event.target.value)}
                          placeholder="ფილტრი"
                        />
                      </th>
                      <th>
                        <input
                          className="table-filter-input"
                          value={filters.phone}
                          onChange={(event) => updateFilter('phone', event.target.value)}
                          placeholder="ფილტრი"
                        />
                      </th>
                      <th>
                        <select
                          className="table-filter-input"
                          value={filters.vat_status}
                          onChange={(event) => updateFilter('vat_status', event.target.value)}
                        >
                          <option value="">ყველა</option>
                          {vatStatusOptions.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </th>
                      <th>
                        <select
                          className="table-filter-input"
                          value={filters.small_business}
                          onChange={(event) => updateFilter('small_business', event.target.value)}
                        >
                          <option value="">ყველა</option>
                          <option value="მცირე">მცირე</option>
                          <option value="არა">არა</option>
                        </select>
                      </th>
                      <th>
                        <input
                          className="table-filter-input"
                          value={filters.status}
                          onChange={(event) => updateFilter('status', event.target.value)}
                          placeholder="ფილტრი"
                        />
                      </th>
                      <th>
                        <input
                          className="table-filter-input"
                          value={filters.created_at}
                          onChange={(event) => updateFilter('created_at', event.target.value)}
                          placeholder="ფილტრი"
                        />
                      </th>
                      <th className="clients-col-created-by">
                        <input
                          className="table-filter-input"
                          value={filters.created_by}
                          onChange={(event) => updateFilter('created_by', event.target.value)}
                          placeholder="გ.კ."
                        />
                      </th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {clients.length === 0 ? (
                      <tr>
                        <td colSpan="11" className="table-empty-cell">
                          ჩანაწერი ვერ მოიძებნა
                        </td>
                      </tr>
                    ) : (
                      clients.map((client) => (
                        <tr key={client.id}>
                          <td className="selection-cell">
                            <input
                              className="row-checkbox"
                              type="checkbox"
                              checked={selectedClientIds.has(client.id)}
                              onChange={() => toggleClientSelection(client.id)}
                              aria-label={`${client.name || client.identification_number || 'კლიენტი'} მონიშვნა`}
                            />
                          </td>
                          <td>{client.identification_number || '-'}</td>
                          <td>
                            <span className={`status-pill ${client.legal_form === 'ი/მ' ? 'status-success' : client.legal_form === 'ფიზიკური პირი' ? 'status-muted' : 'status-info'}`}>
                              {client.legal_form || 'ფიზიკური პირი'}
                            </span>
                          </td>
                          <td>
                            <strong>{client.name}</strong>
                            <div className="muted">{cleanAddresses(client.addresses, client.address)[0] || '-'}</div>
                          </td>
                          <td>{cleanPhones(client.phones, client.phone)[0] || '-'}</td>
                          <td>
                            {(() => {
                              const vatStatus = resolveVatStatus(client);
                              const option = getVatStatusOption(vatStatus);

                              return option ? (
                                <span className={`status-pill ${option.tone}`}>{option.label}</span>
                              ) : (
                                <span className="status-pill status-muted">{vatStatus || 'განთავისუფლებული'}</span>
                              );
                            })()}
                          </td>
                          <td>
                            {client.small_business === 'მცირე' ? (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                <span className="status-pill status-info">მცირე</span>
                                {client.small_business_date && (
                                  <span className="field-hint" style={{ fontSize: '0.7rem' }}>
                                    {client.small_business_date}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="status-pill status-muted">არა</span>
                            )}
                          </td>
                          <td>
                            <span className={`status-pill ${client.status === 'აქტიური' ? 'status-success' : 'status-muted'}`}>
                              {client.status || 'არა აქტიური'}
                            </span>
                          </td>
                          <td>{formatDate(client.created_at)}</td>
                          <td className="clients-col-created-by">
                            {(() => {
                              const creatorName = getClientCreatorName(client);

                              return creatorName ? (
                                <span className="initials-pill" title={creatorName}>
                                  {getDottedInitials(creatorName)}
                                </span>
                              ) : (
                                '-'
                              );
                            })()}
                          </td>
                          <td>
                            <div className="table-actions">
                              <button
                                className="icon-button"
                                type="button"
                                onClick={() => openEditModal(client)}
                                aria-label="რედაქტირება"
                                title="რედაქტირება"
                              >
                                <Pencil size={16} />
                              </button>
                              <button
                                className="icon-button danger-icon"
                                type="button"
                                onClick={() => deleteClient(client)}
                                disabled={deletingClientId === client.id}
                                aria-label="წაშლა"
                                title="წაშლა"
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}
              {!loading && clients.length > 0 && totalFilteredClients > 0 ? (
                <div className="pagination-footer">
                  <span className="pagination-summary">
                    გვერდი {activePage} / {totalPages}
                  </span>
                  <div className="pagination-controls">
                    <button
                      className="pagination-button"
                      type="button"
                      onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                      disabled={activePage === 1}
                    >
                      წინა
                    </button>
                    {paginationItems.map((item, index) =>
                      item === 'ellipsis' ? (
                        <span className="pagination-ellipsis" key={`ellipsis-${index}`}>...</span>
                      ) : (
                        <button
                          className={`pagination-button ${item === activePage ? 'active' : ''}`}
                          type="button"
                          key={item}
                          onClick={() => setCurrentPage(item)}
                        >
                          {item}
                        </button>
                      ),
                    )}
                    <button
                      className="pagination-button"
                      type="button"
                      onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
                      disabled={activePage === totalPages}
                    >
                      შემდეგი
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </section>
        </div>
      </div>

      {isImportOpen ? (
        <div className="modal-backdrop" role="presentation" onMouseDown={closeImportModal}>
          <section
            className="modal-panel import-modal-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="import-clients-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <h3 id="import-clients-title">Excel ატვირთვა</h3>
              <button className="icon-button" type="button" onClick={closeImportModal} aria-label="დახურვა">
                <X size={18} />
              </button>
            </div>

            <div className="modal-body">
              {importError ? <div className="form-error">{importError}</div> : null}

              <div className="excel-import-layout">
                <label className="excel-drop-zone">
                  <input
                    type="file"
                    accept=".xlsx,.xls"
                    onChange={handleImportFileChange}
                    disabled={importingClients}
                  />
                  <span className="excel-drop-icon">
                    <Upload size={22} />
                  </span>
                  <span className="excel-drop-title">
                    {importFile ? importFile.name : 'აირჩიე Excel ფაილი'}
                  </span>
                  <span className="field-hint">საჭიროა ს/ნ ან საიდენტიფიკაციო ნომერი და ტელეფონის ნომერი.</span>
                </label>

                {importProgress.total > 0 ? (
                  <div className="import-progress-block">
                    <div className="progress-shell" aria-label="ატვირთვის პროგრესი">
                      <div className="progress-fill" style={{ width: `${importProgress.percent}%` }} />
                    </div>
                    <div className="progress-meta">
                      <span>{importProgress.percent}%</span>
                      <span>{importProgress.processed}/{importProgress.total}</span>
                      <span>
                        {importCancelRequested
                          ? 'უქმდება...'
                          : importingClients
                            ? 'იტვირთება...'
                            : importSummary?.cancelled
                              ? 'გაუქმდა.'
                              : importProgress.percent === 100
                                ? 'დასრულდა ატვირთვა.'
                                : 'მზად არის.'}
                      </span>
                    </div>
                  </div>
                ) : null}

                {importSummary ? (
                  <div className="import-summary">
                    <div className="import-summary-title">{importSummary.cancelled ? 'ატვირთვა გაუქმდა' : 'დასრულდა ატვირთვა'}</div>
                    <div className="import-summary-grid">
                      <div className="import-summary-card success">
                        <span>ატვირთა</span>
                        <strong>{importSummary.uploaded}</strong>
                      </div>
                      <div className="import-summary-card danger">
                        <span>ვერ ატვირთა</span>
                        <strong>{importSummary.failed}</strong>
                      </div>
                      <div className="import-summary-card warning">
                        <span>დუბლიკატი</span>
                        <strong>{importSummary.duplicates}</strong>
                      </div>
                      {importSummary.cancelled ? (
                        <div className="import-summary-card muted-card">
                          <span>გაუქმდა</span>
                          <strong>{importSummary.cancelled}</strong>
                        </div>
                      ) : null}
                    </div>
                    {importFailedRows.length > 0 ? (
                      <button className="btn btn-outline" type="button" onClick={downloadImportFailures}>
                        <Download size={16} />
                        ვერ ატვირთულის ჩამოტვირთვა
                      </button>
                    ) : null}
                  </div>
                ) : null}

                <div className="modal-actions">
                  <button className="btn btn-outline" type="button" onClick={closeImportModal} disabled={importCancelRequested}>
                    {importingClients ? (importCancelRequested ? 'უქმდება...' : 'გაუქმება') : 'გაუქმება'}
                  </button>
                  <button className="btn btn-primary" type="button" onClick={importClientsFromExcel} disabled={!importFile || importingClients}>
                    <FileSpreadsheet size={16} />
                    {importingClients ? 'იტვირთება...' : 'ატვირთვა'}
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>
      ) : null}

      {isCreateOpen ? (
        <div className="modal-backdrop" role="presentation" onMouseDown={closeCreateModal}>
          <section
            className="modal-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-client-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <h3 id="create-client-title">{editingClientId ? 'კლიენტის რედაქტირება' : 'ახალი კლიენტი'}</h3>
              <button className="icon-button" type="button" onClick={closeCreateModal} aria-label="დახურვა">
                <X size={18} />
              </button>
            </div>

            <div className="modal-body">
              {error ? <div className="form-error">{error}</div> : null}

              <form className="form-grid" onSubmit={handleSubmit}>
                <label className="input-group span-2">
                  <span className="input-label">ს/ნ ან პ/ნ</span>
                  <div className="input-with-action">
                    <input
                      className="input-field"
                      value={form.identification_number}
                      onChange={(event) => updateIdentificationNumber(event.target.value)}
                      placeholder="9 ან 11 ციფრი"
                      autoFocus
                    />
                    <button
                      className="icon-button input-action-button"
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => lookupRsInfo(form.identification_number)}
                      disabled={fetchingRsInfo}
                      aria-label="RS.GE-დან განახლება"
                      title="RS.GE-დან განახლება"
                    >
                      <RefreshCw size={16} className={fetchingRsInfo ? 'animate-spin' : ''} />
                    </button>
                  </div>
                  {fetchingRsInfo ? <span className="field-hint">მოწმდება...</span> : null}
                  {lookupMessage ? <span className="field-hint">{lookupMessage}</span> : null}
                </label>

                <div className="input-group">
                  <span className="input-label">სტატუსი რეესტრიდან</span>
                  <input
                    className="input-field"
                    value={form.status || 'არა აქტიური'}
                    onChange={(event) => updateForm('status', event.target.value)}
                  />
                </div>

                <div className="input-group">
                  <span className="input-label">დღგ სტატუსი</span>
                  <select
                    className="input-field"
                    value={form.vat_status || ''}
                    onChange={(event) => updateVatStatus(event.target.value)}
                  >
                    <option value="">აირჩიე სტატუსი</option>
                    {vatStatusOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="input-group">
                  <span className="input-label">სამართლებრივი ფორმა</span>
                  <input
                    className="input-field"
                    value={form.legal_form || ''}
                    onChange={(event) => updateForm('legal_form', event.target.value)}
                    placeholder="მაგ. ფიზიკური პირი, ი/მ, შპს"
                  />
                </div>

                <div className="input-group">
                  <span className="input-label">მცირე ბიზნესი</span>
                  <select
                    className="input-field"
                    value={form.small_business || 'არა'}
                    onChange={(event) => updateForm('small_business', event.target.value)}
                  >
                    <option value="არა">არა</option>
                    <option value="მცირე">მცირე</option>
                  </select>
                </div>

                <label className="input-group span-3">
                  <span className="input-label">მცირე ბიზნესის თარიღი</span>
                  <input
                    className="input-field"
                    value={form.small_business_date || ''}
                    onChange={(event) => updateForm('small_business_date', event.target.value)}
                    placeholder="მაგ. 01 მაისი 2019 წელი"
                  />
                </label>

                <label className="input-group span-3">
                  <span className="input-label">დასახელება</span>
                  <input
                    className="input-field"
                    value={form.name}
                    onChange={(event) => updateForm('name', event.target.value)}
                    readOnly={!editingClientId}
                    placeholder="საიდენტიფიკაციო ნომრის შეყვანის შემდეგ შეივსება ავტომატურად"
                  />
                  {!editingClientId ? <span className="field-hint">დასახელება რეესტრიდან წამოვა ფორმატით: შპს დასახელება ან სს დასახელება.</span> : null}
                </label>

                <div className="input-group span-3">
                  <div className="section-title-row">
                    <span className="input-label">ტელეფონები</span>
                    <button
                      className="icon-button"
                      type="button"
                      onClick={addClientPhone}
                      disabled={normalizePhones(form.phones, form.phone).length >= maxClientPhones}
                      aria-label="ტელეფონის დამატება"
                      title="ტელეფონის დამატება"
                    >
                      <Plus size={16} />
                    </button>
                  </div>

                  <div className="stacked-fields">
                    {normalizePhones(form.phones, form.phone).map((phone, index) => (
                      <div className="input-with-action" key={index}>
                        <PhoneInput
                          value={phone}
                          onChange={(value) => updateClientPhone(index, value)}
                        />
                        {index > 0 ? (
                          <button
                            className="icon-button danger-icon input-action-button"
                            type="button"
                            onClick={() => removeClientPhone(index)}
                            aria-label="ტელეფონის წაშლა"
                            title="ტელეფონის წაშლა"
                          >
                            <X size={16} />
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>

                  <span className="field-hint">მაქსიმუმ {maxClientPhones} ნომერი.</span>
                </div>

                <div className="input-group span-3">
                  <div className="section-title-row">
                    <span className="input-label">მისამართები</span>
                    <button
                      className="icon-button"
                      type="button"
                      onClick={addClientAddress}
                      disabled={normalizeAddresses(form.addresses, form.address).length >= maxClientAddresses}
                      aria-label="მისამართის დამატება"
                      title="მისამართის დამატება"
                    >
                      <Plus size={16} />
                    </button>
                  </div>

                  <div className="stacked-fields">
                    {normalizeAddresses(form.addresses, form.address).map((address, index) => (
                      <div className="input-with-action" key={index}>
                        <input
                          className="input-field"
                          value={address}
                          onChange={(event) => updateClientAddress(index, event.target.value)}
                          placeholder={`მისამართი ${index + 1}`}
                        />
                        {index > 0 ? (
                          <button
                            className="icon-button danger-icon input-action-button"
                            type="button"
                            onClick={() => removeClientAddress(index)}
                            aria-label="მისამართის წაშლა"
                            title="მისამართის წაშლა"
                          >
                            <X size={16} />
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>

                  <span className="field-hint">მაქსიმუმ {maxClientAddresses} მისამართი.</span>
                </div>

                <label className="input-group span-3">
                  <span className="input-label">კომენტარი</span>
                  <textarea
                    className="input-field"
                    rows="3"
                    value={form.comment}
                    onChange={(event) => updateForm('comment', event.target.value)}
                  />
                </label>

                <div className="modal-actions span-3">
                  <button className="btn btn-outline" type="button" onClick={closeCreateModal} disabled={saving}>
                    გაუქმება
                  </button>
                  <button className="btn btn-primary" type="submit" disabled={saving || fetchingRsInfo}>
                    <Plus size={16} />
                    {saving ? 'ინახება...' : fetchingRsInfo ? 'მოწმდება...' : 'შენახვა'}
                  </button>
                </div>
              </form>
            </div>
          </section>
        </div>
      ) : null}
    </>
  );
};

export default Clients;
