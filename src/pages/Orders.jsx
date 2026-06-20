import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { Check, FileText, PackagePlus, Pencil, Plus, RefreshCw, RotateCcw, Trash2, X, XCircle } from 'lucide-react';
import EmptyState from '../components/EmptyState';
import OrganizationLookup from '../components/OrganizationLookup';
import PhoneInput from '../components/PhoneInput';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { statusLabels, unitLabels, unitOptions } from '../lib/constants';
import { formatDate, formatMoney, formatQuantity } from '../lib/format';
import { formatOrderLineName, getProcessDisplayName } from '../lib/orderLineName';
import { formatPhoneDisplay } from '../lib/phone';
import { cachedQuery, invalidateQueryCache } from '../lib/queryCache';
import { getDottedInitials, matchesSelectFilter, matchesTextFilter } from '../lib/tableFilters';
import { supabase } from '../lib/supabaseClient';
import './DataPages.css';

const orderInitial = {
  client_id: '',
  client_identification_number: '',
  client_phone: '',
  project_id: '',
  project_name: '',
  project_address: '',
  due_date: '',
  comment: '',
};

const quickClientInitial = {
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

const lineInitial = {
  line_type: 'product',
  product_mode: 'generate',
  item_id: '',
  raw_material_id: '',
  process_ids: [],
  generated_name: '',
  unit_price: '',
  unit: 'sqm',
  length_cm: '',
  width_cm: '',
  thickness_cm: '',
  pieces: '1',
  manual_quantity: '',
  side: '',
  profile: '',
  note: '',
};

const statusActions = [
  {
    from: 'draft',
    to: 'pending_approval',
    label: 'დასამტკიცებლად',
    icon: Check,
    roles: ['admin', 'accountant'],
    creatorOnly: true,
  },
  {
    from: 'pending_approval',
    to: 'in_production',
    label: 'დამტკიცება',
    icon: Check,
    roles: ['admin', 'manager', 'director'],
  },
  {
    from: 'in_production',
    to: 'pending_approval',
    label: 'დამტკიცების მოხსნა',
    icon: RotateCcw,
    roles: ['admin', 'manager', 'director'],
    removesApproval: true,
  },
  {
    from: 'in_production',
    to: 'ready_for_delivery',
    label: 'მზად არის',
    icon: Check,
    roles: ['admin', 'warehouse_manager'],
  },
  {
    from: 'ready_for_delivery',
    to: 'delivered',
    label: 'მიწოდებული',
    icon: Check,
    roles: ['admin', 'warehouse_manager'],
  },
  {
    from: 'delivered',
    to: 'closed',
    label: 'დახურვა',
    icon: Check,
    roles: ['admin', 'accountant'],
  },
];

const maxClientAddresses = 10;
const maxClientPhones = 5;

const initialOrderFilters = {
  order_number: '',
  client_identification_number: '',
  client_name: '',
  project_name: '',
  client_phone: '',
  status: '',
  created_at: '',
  total_amount: '',
  due_date: '',
};

const initialLineFilters = {
  line_no: '',
  code: '',
  name: '',
  unit: '',
  quantity: '',
  unit_price: '',
  amount: '',
  dimensions: '',
  side: '',
  profile: '',
  note: '',
};

const canRole = (role, roles) => role === 'admin' || roles.includes(role);

const cleanAddresses = (addresses, fallbackAddress = '') => {
  const source = Array.isArray(addresses) ? addresses : [];
  const merged = [...source, fallbackAddress]
    .map((address) => String(address || '').trim())
    .filter(Boolean);

  return [...new Set(merged)].slice(0, maxClientAddresses);
};

const cleanPhones = (phones, fallbackPhone = '') => {
  const source = Array.isArray(phones) ? phones : [];
  const merged = [...source, fallbackPhone]
    .map((phone) => formatPhoneDisplay(phone) || String(phone || '').trim())
    .filter(Boolean);

  return [...new Set(merged)].slice(0, maxClientPhones);
};

const normalizeAddresses = (addresses, fallbackAddress = '') => {
  const source = Array.isArray(addresses) ? addresses : [];
  const values = source.length > 0 ? source : fallbackAddress ? [fallbackAddress] : [''];
  const normalized = values.map((address) => String(address || '')).slice(0, maxClientAddresses);

  return normalized.length > 0 ? normalized : [''];
};

const normalizePhones = (phones, fallbackPhone = '') => {
  const source = Array.isArray(phones) ? phones : [];
  const values = source.length > 0 ? source : fallbackPhone ? [fallbackPhone] : [''];
  const normalized = values.map((phone) => String(phone || '')).slice(0, maxClientPhones);

  return normalized.length > 0 ? normalized : [''];
};

const cleanIdentificationNumber = (value) => String(value || '').replace(/\D/g, '').slice(0, 11);

const vatStatusOptions = [
  { value: 'დღგ', label: 'დღგ', isVatPayer: true },
  { value: 'განთავისუფლებული', label: 'განთავისუფლებული', isVatPayer: false },
];

const getVatStatusFromBoolean = (value) => {
  if (value === true) return 'დღგ';
  if (value === false) return 'განთავისუფლებული';
  return 'განთავისუფლებული';
};

const getVatStatusOption = (value) => vatStatusOptions.find((option) => option.value === value) || null;

const getLookupVatPayer = (lookupInfo) =>
  typeof lookupInfo?.is_vat_payer === 'boolean' ? lookupInfo.is_vat_payer : lookupInfo?.isVatPayer ?? false;

const escapeRegExp = (value) => String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const stripLegalFormPrefix = (name, legalForm) => {
  const trimmedName = String(name || '').trim();
  const trimmedLegalForm = String(legalForm || '').trim();

  if (!trimmedName || !trimmedLegalForm) return trimmedName;

  return trimmedName.replace(new RegExp(`^${escapeRegExp(trimmedLegalForm)}\\s+`, 'u'), '').trim() || trimmedName;
};

const getLegalFormPrefix = (legalForm) => {
  const value = String(legalForm || '').trim();

  if (!value || value === 'ფიზიკური პირი') return '';
  if (value.includes('შპს') || value.includes('შეზღუდული პასუხისმგებლობის საზოგადოება')) return 'შპს';
  if (value === 'სს' || value.includes('სააქციო საზოგადოება')) return 'სს';
  if (value.includes('ი/მ') || value.includes('ინდივიდუალური მეწარმე')) return 'ი/მ';

  return value;
};

const stripKnownLegalFormPrefix = (name) =>
  ['შპს', 'სს', 'ი/მ'].reduce((currentName, prefix) => {
    const prefixPattern = new RegExp(`^${escapeRegExp(prefix)}\\s+`, 'u');
    return currentName.replace(prefixPattern, '').trim();
  }, String(name || '').trim());

const composeClientName = (name, legalForm) => {
  const prefix = getLegalFormPrefix(legalForm);
  const bareName = stripKnownLegalFormPrefix(stripLegalFormPrefix(name, legalForm));

  if (!prefix || !bareName) return bareName;

  return `${prefix} ${bareName}`;
};

const normalizeClientLookupInfo = (lookupInfo, fallbackLegalForm = '') => {
  const legalForm = String(lookupInfo?.legal_form || fallbackLegalForm || '').trim();

  return {
    ...lookupInfo,
    name: composeClientName(lookupInfo?.name, legalForm),
    legal_form: legalForm || lookupInfo?.legal_form,
  };
};

const numberOrNull = (value) => (value === '' || value === null || value === undefined ? null : Number(value));

const inputValue = (value) => (value === null || value === undefined ? '' : String(value));

const getThicknessCm = (name, code = '') => {
  const nameMatch = String(name || '')
    .replace(',', '.')
    .match(/\d+(?:\.\d+)?/);

  if (nameMatch) return Number(nameMatch[0]);

  const normalizedCode = String(code || '').trim();

  if (/^0\d{2}$/.test(normalizedCode)) {
    return Number(normalizedCode.slice(1)) / 10;
  }

  const numericCode = Number(normalizedCode);
  return Number.isFinite(numericCode) ? numericCode : null;
};

const getGeneratedDimensionCode = (unit, fallbackDimensionCode = '') => {
  if (unit === 'sqm') return 'M2';
  if (unit === 'cbm') return 'M3';
  if (unit === 'piece') return 'CA';

  return String(fallbackDimensionCode || '').trim();
};

const getGeneratedThicknessCode = (thicknessCm, fallbackThicknessCode = '') => {
  const value = String(thicknessCm ?? '').trim().replace(',', '.');

  if (value === '') return String(fallbackThicknessCode || '').trim();

  const numericValue = Number(value);

  if (Number.isFinite(numericValue) && Number.isInteger(numericValue)) {
    return String(Math.max(0, numericValue)).padStart(2, '0');
  }

  return value.replace(/\D/g, '') || '00';
};

const getGeneratedThicknessName = (thicknessCm, fallbackThicknessName = '') => {
  const value = String(thicknessCm ?? '').trim();

  return value === '' ? fallbackThicknessName : `${value} სმ`;
};

const formatDimensionValue = (value) => {
  if (value === null || value === undefined || value === '') return '';

  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) return String(value).trim();

  return Number.isInteger(numericValue) ? String(numericValue) : String(Number(numericValue.toFixed(3)));
};

const formatLineDimensions = (line) =>
  [line.length_cm, line.width_cm, line.thickness_cm].map(formatDimensionValue).filter(Boolean).join(' * ') || '-';

const escapeHtml = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');

const getPdfStatusLabel = (status) => {
  if (status === 'cancelled') return 'გაუქმებული';
  if (status === 'draft' || status === 'pending_approval') return `დაუმტკიცებელი / ${statusLabels[status]}`;
  return statusLabels[status] || status;
};

const Orders = () => {
  const { profile, user } = useAuth();
  const location = useLocation();
  const [orders, setOrders] = useState([]);
  const [clients, setClients] = useState([]);
  const [products, setProducts] = useState([]);
  const [services, setServices] = useState([]);
  const [rawMaterials, setRawMaterials] = useState([]);
  const [dictionaryItems, setDictionaryItems] = useState([]);
  const [processingOptions, setProcessingOptions] = useState([]);
  const [finishedProductProcesses, setFinishedProductProcesses] = useState([]);
  const [projects, setProjects] = useState([]);
  const [profileNames, setProfileNames] = useState({});
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [isOrderDetailOpen, setIsOrderDetailOpen] = useState(false);
  const [orderTotalsById, setOrderTotalsById] = useState({});
  const [lines, setLines] = useState([]);
  const [orderForm, setOrderForm] = useState(orderInitial);
  const [lineForm, setLineForm] = useState(lineInitial);
  const [orderFilters, setOrderFilters] = useState(initialOrderFilters);
  const [lineFilters, setLineFilters] = useState(initialLineFilters);
  const [clientLookupMessage, setClientLookupMessage] = useState('');
  const [clientLookupLoading, setClientLookupLoading] = useState(false);
  const [isQuickClientModalOpen, setIsQuickClientModalOpen] = useState(false);
  const [quickClientForm, setQuickClientForm] = useState(quickClientInitial);
  const [quickClientLookupMessage, setQuickClientLookupMessage] = useState('');
  const [quickClientLastSearchedTin, setQuickClientLastSearchedTin] = useState('');
  const [quickClientFetching, setQuickClientFetching] = useState(false);
  const [quickClientSaving, setQuickClientSaving] = useState(false);
  const [addingClientAddress, setAddingClientAddress] = useState(false);
  const [addingClientPhone, setAddingClientPhone] = useState(false);
  const [isOrderModalOpen, setIsOrderModalOpen] = useState(false);
  const [editingOrderId, setEditingOrderId] = useState(null);
  const [deletingOrderId, setDeletingOrderId] = useState(null);
  const [newClientAddress, setNewClientAddress] = useState('');
  const [newClientPhone, setNewClientPhone] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const orderClientLookupRequestRef = useRef(0);
  const orderDetailRef = useRef(null);
  const orderLineFormRef = useRef(null);
  const lineThicknessInputRef = useRef(null);
  const routeOpenOrderIdRef = useRef(location.state?.openOrderId || '');
  const [approvalRemovalComment, setApprovalRemovalComment] = useState('');
  const [focusLineFormAfterSelect, setFocusLineFormAfterSelect] = useState(false);
  const [lineFormHighlighted, setLineFormHighlighted] = useState(false);
  const [lineFormOpen, setLineFormOpen] = useState(false);
  const [editingLineId, setEditingLineId] = useState(null);
  const [deletingLineId, setDeletingLineId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [referenceLoading, setReferenceLoading] = useState(false);
  const [lineLoading, setLineLoading] = useState(false);
  const [pdfLoading, setPdfLoading] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const referenceLoadedRef = useRef(false);

  const role = profile?.role || '';
  const warehouseMode = role === 'warehouse_manager';
  const canSeeFinancial = !warehouseMode;
  const canCreateOrder = canRole(role, ['accountant']);

  const selectedOrder = useMemo(
    () => orders.find((order) => order.id === selectedOrderId) || null,
    [orders, selectedOrderId],
  );

  const selectedClient = useMemo(
    () => clients.find((client) => client.id === orderForm.client_id) || null,
    [clients, orderForm.client_id],
  );

  const selectedProject = useMemo(
    () => projects.find((project) => project.id === orderForm.project_id) || null,
    [orderForm.project_id, projects],
  );

  const availableProjects = useMemo(
    () =>
      projects
        .filter((project) => !selectedClient || project.client_id === selectedClient.id)
        .sort((first, second) => first.name.localeCompare(second.name)),
    [projects, selectedClient],
  );

  const selectedClientAddresses = useMemo(
    () => cleanAddresses(selectedClient?.addresses, selectedClient?.address),
    [selectedClient],
  );

  const selectedClientPhones = useMemo(
    () => cleanPhones(selectedClient?.phones, selectedClient?.phone),
    [selectedClient],
  );

  const dictionaryItemsById = useMemo(
    () =>
      dictionaryItems.reduce((map, item) => {
        map[item.id] = item;
        return map;
      }, {}),
    [dictionaryItems],
  );

  const rawMaterialOptions = useMemo(
    () =>
      rawMaterials.map((raw) => {
        const dimension = dictionaryItemsById[raw.dimension_id];
        const stone = dictionaryItemsById[raw.stone_id];
        const thickness = dictionaryItemsById[raw.thickness_id];
        const color = dictionaryItemsById[raw.color_id];
        const surface = dictionaryItemsById[raw.surface_id];

        return {
          ...raw,
          dimensionCode: dimension?.code || '',
          dimensionName: dimension?.name || '',
          stoneCode: stone?.code || '',
          stoneName: stone?.name || '',
          thicknessCode: thickness?.code || '',
          thicknessName: thickness?.name || '',
          colorCode: color?.code || '',
          colorName: color?.name || '',
          surfaceCode: surface?.code || '',
          surfaceName: surface?.name || '',
          displayName: [stone?.name, thickness?.name, color?.name, surface?.name].filter(Boolean).join(' '),
        };
      }),
    [dictionaryItemsById, rawMaterials],
  );

  const rawMaterialsById = useMemo(
    () =>
      rawMaterialOptions.reduce((map, raw) => {
        map[raw.id] = raw;
        return map;
      }, {}),
    [rawMaterialOptions],
  );

  const productsById = useMemo(
    () =>
      products.reduce((map, product) => {
        map[product.id] = product;
        return map;
      }, {}),
    [products],
  );

  const processIdsByProductId = useMemo(
    () =>
      finishedProductProcesses.reduce((map, relation) => {
        if (!map[relation.finished_product_id]) map[relation.finished_product_id] = [];
        map[relation.finished_product_id].push(relation.processing_option_id);
        return map;
      }, {}),
    [finishedProductProcesses],
  );

  const selectedRawMaterial = rawMaterialsById[lineForm.raw_material_id] || null;

  const selectedProcesses = useMemo(
    () =>
      lineForm.process_ids
        .map((processId) => processingOptions.find((item) => item.id === processId))
        .filter(Boolean),
    [lineForm.process_ids, processingOptions],
  );

  const generatedProduct = useMemo(() => {
    if (!selectedRawMaterial || selectedProcesses.length === 0) return null;

    const dimensionCode = getGeneratedDimensionCode(lineForm.unit, selectedRawMaterial.dimensionCode);
    const thicknessCode = getGeneratedThicknessCode(lineForm.thickness_cm, selectedRawMaterial.thicknessCode);
    const thicknessName = getGeneratedThicknessName(lineForm.thickness_cm, selectedRawMaterial.thicknessName);
    const processCodes = selectedProcesses.map((item) => String(item.code)).join('');
    const code = `P${dimensionCode}-${selectedRawMaterial.stoneCode}${selectedRawMaterial.surfaceCode}-${thicknessCode}${selectedRawMaterial.colorCode}${processCodes}`;
    const defaultName = [
      selectedRawMaterial.stoneName,
      thicknessName,
      selectedRawMaterial.colorName,
      selectedProcesses.map((item) => getProcessDisplayName(item.name)).filter(Boolean).join(' '),
    ]
      .filter(Boolean)
      .join(' ');

    return {
      code,
      name: lineForm.generated_name.trim() || defaultName || code,
      dimensionCode,
      thicknessCode,
    };
  }, [lineForm.generated_name, lineForm.thickness_cm, lineForm.unit, selectedProcesses, selectedRawMaterial]);

  const sameCodeTotalsByCode = useMemo(() => {
    const totals = new Map();

    lines.forEach((line) => {
      if (line.line_type === 'service') return;
      totals.set(line.code, (totals.get(line.code) || 0) + Number(line.quantity || 0));
    });

    return totals;
  }, [lines]);

  const canModifyOrder = (order) =>
    Boolean(order) &&
    !warehouseMode &&
    ['draft', 'pending_approval'].includes(order.status) &&
    (order.created_by === user?.id || role === 'admin');

  const selectedOrderIsCreator = selectedOrder?.created_by === user?.id;
  const selectedOrderCanChangeLines = canModifyOrder(selectedOrder);
  const selectedOrderEditable = selectedOrderCanChangeLines;
  const canCancelSelectedOrder =
    Boolean(selectedOrder) &&
    !['cancelled', 'closed'].includes(selectedOrder.status) &&
    canRole(role, ['manager', 'director']);

  const filteredOrders = useMemo(
    () =>
      orders.filter(
        (order) => {
          const totalAmountLabel = formatMoney(orderTotalsById[order.id] || 0);

          return (
          matchesTextFilter(order.order_number, orderFilters.order_number) &&
          matchesTextFilter(order.client_identification_number, orderFilters.client_identification_number) &&
          matchesTextFilter(order.client_name, orderFilters.client_name) &&
          matchesTextFilter(order.project_name, orderFilters.project_name) &&
          matchesTextFilter(order.client_phone, orderFilters.client_phone) &&
          matchesSelectFilter(order.status, orderFilters.status) &&
          matchesTextFilter(formatDate(order.created_at), orderFilters.created_at) &&
          (!canSeeFinancial || matchesTextFilter(totalAmountLabel, orderFilters.total_amount)) &&
          matchesTextFilter(formatDate(order.due_date), orderFilters.due_date)
          );
        },
      ),
    [canSeeFinancial, orderFilters, orderTotalsById, orders],
  );

  const filteredLines = useMemo(
    () =>
      lines.filter((line) => {
        const quantity = formatQuantity(line.quantity, line.unit);
        const displayName = formatOrderLineName(line.name);
        const dimensions = formatLineDimensions(line);

        return (
          matchesTextFilter(line.line_no, lineFilters.line_no) &&
          matchesTextFilter(line.code, lineFilters.code) &&
          matchesTextFilter(displayName, lineFilters.name) &&
          matchesSelectFilter(line.unit, lineFilters.unit) &&
          matchesTextFilter(quantity, lineFilters.quantity) &&
          matchesTextFilter(dimensions, lineFilters.dimensions) &&
          matchesTextFilter(line.side, lineFilters.side) &&
          matchesTextFilter(line.profile, lineFilters.profile) &&
          matchesTextFilter(line.note, lineFilters.note) &&
          (!canSeeFinancial ||
            (matchesTextFilter(formatMoney(line.unit_price), lineFilters.unit_price) &&
              matchesTextFilter(formatMoney(line.amount), lineFilters.amount)))
        );
      }),
    [canSeeFinancial, lineFilters, lines],
  );

  const groupedFilteredLines = useMemo(() => {
    const groups = new Map();

    filteredLines.forEach((line) => {
      const product = productsById[line.product_id];
      const rawMaterial = rawMaterialsById[product?.raw_material_id];
      const groupKey =
        line.line_type === 'service'
          ? 'services'
          : rawMaterial?.id
            ? `raw:${rawMaterial.id}`
            : 'products-without-raw-material';
      const group = groups.get(groupKey) || {
        key: groupKey,
        label:
          line.line_type === 'service'
            ? 'მომსახურება'
            : rawMaterial
              ? `${rawMaterial.code} - ${rawMaterial.displayName || rawMaterial.code}`
              : 'ნედლეულის გარეშე',
        lines: [],
      };

      group.lines.push(line);
      groups.set(groupKey, group);
    });

    return [...groups.values()];
  }, [filteredLines, productsById, rawMaterialsById]);

  const totalAmount = filteredLines.reduce((sum, line) => sum + Number(line.amount || 0), 0);
  const orderTableColumnCount = 10 + (canSeeFinancial ? 1 : 0);
  const lineTableColumnCount = 10 + (canSeeFinancial ? 2 : 0) + (selectedOrderCanChangeLines ? 1 : 0);

  const loadReferenceData = async ({ force = false } = {}) => {
    if (referenceLoadedRef.current && !force) return;

    setReferenceLoading(true);
    setError('');

    const [
      clientsResult,
      productsResult,
      servicesResult,
      rawMaterialsResult,
      dictionaryResult,
      processingResult,
      finishedProductProcessesResult,
      projectsResult,
    ] = await Promise.all([
      cachedQuery(
        'directory:clients:organization',
        () => supabase
          .from('clients')
          .select('id, name, identification_number, legal_form, phone, phones, address, addresses')
          .order('name'),
        { force, ttlMs: 60_000 },
      ),
      cachedQuery(
        'directory:finished-products:active',
        () => supabase.from('finished_products').select('*').order('code'),
        { force, ttlMs: 300_000 },
      ),
      cachedQuery(
        'directory:services:active',
        () => supabase.from('services').select('*').eq('is_active', true).order('code'),
        { force, ttlMs: 300_000 },
      ),
      cachedQuery(
        'directory:raw-materials:active',
        () => supabase.from('raw_materials').select('*').eq('is_active', true).order('code'),
        { force, ttlMs: 300_000 },
      ),
      cachedQuery(
        'directory:items:active',
        () => supabase
          .from('dictionary_items')
          .select('*')
          .eq('is_active', true)
          .order('group_key')
          .order('sort_order')
          .order('code'),
        { force, ttlMs: 300_000 },
      ),
      cachedQuery(
        'directory:processing-options:active',
        () => supabase.from('processing_options').select('*').eq('is_active', true).order('code'),
        { force, ttlMs: 300_000 },
      ),
      cachedQuery(
        'directory:finished-product-processes',
        () => supabase
          .from('finished_product_processes')
          .select('finished_product_id, processing_option_id, sort_order')
          .order('sort_order'),
        { force, ttlMs: 300_000 },
      ),
      cachedQuery(
        'directory:projects:all',
        () => supabase.from('projects').select('*').order('name'),
        { force, ttlMs: 60_000 },
      ),
    ]);

    const firstError =
      clientsResult.error ||
      productsResult.error ||
      servicesResult.error ||
      rawMaterialsResult.error ||
      dictionaryResult.error ||
      processingResult.error ||
      finishedProductProcessesResult.error ||
      projectsResult.error;

    if (firstError) {
      setError(firstError.message);
    } else {
      setClients(clientsResult.data || []);
      setProducts(productsResult.data || []);
      setServices(servicesResult.data || []);
      setRawMaterials(rawMaterialsResult.data || []);
      setDictionaryItems(dictionaryResult.data || []);
      setProcessingOptions(processingResult.data || []);
      setFinishedProductProcesses(finishedProductProcessesResult.data || []);
      setProjects(projectsResult.data || []);
      referenceLoadedRef.current = true;
    }

    setReferenceLoading(false);
  };

  const loadBaseData = async ({ force = false } = {}) => {
    setLoading(true);
    setError('');
    const routeOpenOrderId = routeOpenOrderIdRef.current;

    const [
      ordersResult,
      profilesResult,
      orderAmountsResult,
      routeOrderResult,
    ] = await Promise.all([
      cachedQuery(
        'orders:list',
        () => supabase.from('orders').select('*').order('created_at', { ascending: false }).limit(100),
        { force, ttlMs: 20_000 },
      ),
      cachedQuery(
        'orders:creator-directory',
        () => supabase.rpc('get_order_creator_directory'),
        { force, ttlMs: 300_000 },
      ),
      canSeeFinancial
        ? cachedQuery(
            'orders:amounts',
            () => supabase.from('order_lines').select('order_id, amount'),
            { force, ttlMs: 20_000 },
          )
        : Promise.resolve({ data: [], error: null }),
      routeOpenOrderId
        ? supabase.from('orders').select('*').eq('id', routeOpenOrderId).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);

    const firstError =
      ordersResult.error ||
      orderAmountsResult.error ||
      routeOrderResult.error;

    if (firstError) {
      setError(firstError.message);
    } else {
      const loadedOrders = ordersResult.data || [];
      const routeOrder = routeOrderResult.data;
      const nextOrders =
        routeOrder && !loadedOrders.some((order) => order.id === routeOrder.id)
          ? [routeOrder, ...loadedOrders]
          : loadedOrders;

      setOrders(nextOrders);
      setOrderTotalsById(
        (orderAmountsResult.data || []).reduce((totals, line) => {
          totals[line.order_id] = (totals[line.order_id] || 0) + Number(line.amount || 0);
          return totals;
        }, {}),
      );

      if (!profilesResult.error) {
        setProfileNames(
          (profilesResult.data || []).reduce((map, item) => {
            map[item.id] = item.full_name;
            return map;
          }, {}),
        );
      }

      const routeOrderExists = routeOpenOrderId && nextOrders.some((order) => order.id === routeOpenOrderId);

      if (routeOrderExists) {
        void loadReferenceData();
        setSelectedOrderId(routeOpenOrderId);
        setIsOrderDetailOpen(true);
        setFocusLineFormAfterSelect(true);
        routeOpenOrderIdRef.current = '';
      } else if (!selectedOrderId && nextOrders[0]) {
        setSelectedOrderId(nextOrders[0].id);
      }
    }

    setLoading(false);
  };

  const loadLines = async (order, { force = false } = {}) => {
    if (!order) {
      setLines([]);
      return;
    }

    setLineLoading(true);

    if (warehouseMode) {
      const { data, error: linesError } = await cachedQuery(
        `orders:warehouse-lines:${order.id}`,
        () => supabase
          .from('warehouse_order_journal')
          .select('*')
          .eq('order_number', order.order_number),
        { force, ttlMs: 20_000 },
      );

      if (linesError) {
        setError(linesError.message);
        setLines([]);
      } else {
        setLines(
          (data || []).map((line, index) => ({
            id: `${order.id}-${line.line_no || index + 1}`,
            line_no: line.line_no || index + 1,
            line_type: 'product',
            code: line.product_code,
            name: line.item_name,
            unit: line.unit,
            quantity: line.quantity,
            same_code_total_quantity: line.same_code_total_quantity,
            side: line.side,
            note: line.note || line.comment,
            profile: line.profile,
            length_cm: line.length_cm,
            width_cm: line.width_cm,
            thickness_cm: line.thickness_cm,
            pieces: line.pieces,
          })),
        );
      }

      setLineLoading(false);
      return;
    }

    const { data, error: linesError } = await cachedQuery(
      `orders:lines:${order.id}`,
      () => supabase
        .from('order_lines')
        .select('*')
        .eq('order_id', order.id)
        .order('line_no'),
      { force, ttlMs: 20_000 },
    );

    if (linesError) {
      setError(linesError.message);
      setLines([]);
    } else {
      const nextLines = data || [];
      const nextTotal = nextLines.reduce((sum, line) => sum + Number(line.amount || 0), 0);

      setLines(nextLines);
      setOrderTotalsById((current) => ({
        ...current,
        [order.id]: nextTotal,
      }));
    }

    setLineLoading(false);
  };

  useEffect(() => {
    void loadBaseData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isOrderDetailOpen) {
      setLines([]);
      return;
    }

    void loadReferenceData();
    void loadLines(selectedOrder);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOrderDetailOpen, selectedOrderId, selectedOrder?.order_number, warehouseMode]);

  useEffect(() => {
    setLineFormOpen(false);
    setLineFormHighlighted(false);
    setEditingLineId(null);
    setDeletingLineId(null);
  }, [selectedOrderId, selectedOrder?.status]);

  useEffect(() => {
    if (!editingLineId || !lineFormOpen) return undefined;

    const scrollTimer = window.setTimeout(() => {
      orderLineFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      orderLineFormRef.current?.querySelector('select, input, textarea, button')?.focus({ preventScroll: true });
    }, 80);
    const highlightTimer = window.setTimeout(() => setLineFormHighlighted(false), 2200);

    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(highlightTimer);
    };
  }, [editingLineId, lineFormOpen]);

  useEffect(() => {
    if (!focusLineFormAfterSelect || !selectedOrder || !isOrderDetailOpen) return undefined;

    const scrollTimer = window.setTimeout(() => {
      const target = selectedOrderEditable ? orderLineFormRef.current : orderDetailRef.current;

      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });

      if (selectedOrderEditable) {
        setLineFormHighlighted(true);
        orderLineFormRef.current?.querySelector('select, input, textarea, button')?.focus({ preventScroll: true });
      }

      setFocusLineFormAfterSelect(false);
    }, 120);
    const highlightTimer = window.setTimeout(() => setLineFormHighlighted(false), 2600);

    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(highlightTimer);
    };
  }, [focusLineFormAfterSelect, isOrderDetailOpen, selectedOrder, selectedOrderEditable]);

  const updateOrderForm = (field, value) => {
    setOrderForm((current) => ({ ...current, [field]: value }));
  };

  const updateOrderFilter = (field, value) => {
    setOrderFilters((current) => ({ ...current, [field]: value }));
  };

  const updateLineFilter = (field, value) => {
    setLineFilters((current) => ({ ...current, [field]: value }));
  };

  const resetLineInteraction = () => {
    setLineFormOpen(false);
    setLineFormHighlighted(false);
    setEditingLineId(null);
    setDeletingLineId(null);
  };

  const selectOrder = (orderId) => {
    setSelectedOrderId(orderId);
    setIsOrderDetailOpen(false);
    setFocusLineFormAfterSelect(false);
    resetLineInteraction();
  };

  const openOrderDetail = (orderId, { focusLineForm = false } = {}) => {
    void loadReferenceData();
    setSelectedOrderId(orderId);
    setIsOrderDetailOpen(true);
    setFocusLineFormAfterSelect(focusLineForm);
  };

  const getClientDisplayName = (client) => composeClientName(client?.name, client?.legal_form) || client?.name || '';

  const applyClientToOrderForm = (client) => {
    const addresses = cleanAddresses(client?.addresses, client?.address);

    setOrderForm((current) => {
      const currentProject = projects.find((project) => project.id === current.project_id);
      const keepCurrentProject = currentProject?.client_id === client?.id;

      return {
        ...current,
        client_id: client?.id || '',
        client_identification_number:
          cleanIdentificationNumber(client?.identification_number) || current.client_identification_number,
        client_phone: cleanPhones(client?.phones, client?.phone)[0] || '',
        project_id: keepCurrentProject ? current.project_id : '',
        project_name: keepCurrentProject ? currentProject.name : '',
        project_address: addresses[0] || '',
      };
    });
    setAddingClientAddress(false);
    setAddingClientPhone(false);
    setNewClientAddress('');
    setNewClientPhone('');
  };

  const clearOrderClient = (identificationNumber = '') => {
    setOrderForm((current) => ({
      ...current,
      client_id: '',
      client_identification_number: identificationNumber,
      client_phone: '',
      project_id: '',
      project_name: '',
      project_address: '',
    }));
    setAddingClientAddress(false);
    setAddingClientPhone(false);
    setNewClientAddress('');
    setNewClientPhone('');
  };

  const lookupOrderClientByIdentification = async (identificationNumber) => {
    const normalizedTin = cleanIdentificationNumber(identificationNumber);
    const lookupRequestId = (orderClientLookupRequestRef.current += 1);
    const isCurrentLookup = () => orderClientLookupRequestRef.current === lookupRequestId;

    setClientLookupMessage('');

    if (normalizedTin.length !== 9 && normalizedTin.length !== 11) {
      setClientLookupLoading(false);
      clearOrderClient(normalizedTin);
      return null;
    }

    const localClient = clients.find((client) => cleanIdentificationNumber(client.identification_number) === normalizedTin);

    if (localClient) {
      setClientLookupLoading(false);
      applyClientToOrderForm(localClient);
      setClientLookupMessage(`${getClientDisplayName(localClient)} მოიძებნა.`);
      return localClient;
    }

    setClientLookupLoading(true);

    const { data, error: lookupError } = await supabase
      .from('clients')
      .select('*')
      .eq('identification_number', normalizedTin)
      .limit(1);

    if (!isCurrentLookup()) {
      return null;
    }

    setClientLookupLoading(false);

    if (lookupError) {
      setClientLookupMessage(lookupError.message);
      clearOrderClient(normalizedTin);
      return null;
    }

    const databaseClient = data?.[0] || null;

    if (!databaseClient) {
      setClientLookupMessage('კლიენტი ამ ს/ნ-ით ბაზაში ვერ მოიძებნა.');
      clearOrderClient(normalizedTin);
      return null;
    }

    setClients((current) =>
      current.some((client) => client.id === databaseClient.id)
        ? current
        : [...current, databaseClient].sort((first, second) => first.name.localeCompare(second.name)),
    );
    applyClientToOrderForm(databaseClient);
    setClientLookupMessage(`${getClientDisplayName(databaseClient)} მოიძებნა.`);

    return databaseClient;
  };

  const updateOrderClientIdentificationNumber = (value) => {
    const identificationNumber = cleanIdentificationNumber(value);

    orderClientLookupRequestRef.current += 1;
    setClientLookupLoading(false);
    setClientLookupMessage('');
    clearOrderClient(identificationNumber);

    if (identificationNumber.length === 9 || identificationNumber.length === 11) {
      lookupOrderClientByIdentification(identificationNumber);
    }
  };

  const selectOrderClient = (client) => {
    orderClientLookupRequestRef.current += 1;
    setClientLookupLoading(false);
    setClients((current) =>
      current.some((item) => item.id === client.id)
        ? current.map((item) => (item.id === client.id ? { ...item, ...client } : item))
        : [...current, client].sort((first, second) => first.name.localeCompare(second.name, 'ka')),
    );
    applyClientToOrderForm(client);
    setClientLookupMessage(`${getClientDisplayName(client)} არჩეულია.`);
  };

  const clearOrderClientSelection = () => {
    orderClientLookupRequestRef.current += 1;
    setClientLookupLoading(false);
    setClientLookupMessage('');
    clearOrderClient('');
  };

  const updateOrderProject = (projectId) => {
    const project = projects.find((item) => item.id === projectId);

    setOrderForm((current) => ({
      ...current,
      project_id: project?.id || '',
      project_name: project?.name || '',
    }));
  };

  const resetQuickClient = () => {
    setIsQuickClientModalOpen(false);
    setQuickClientForm(quickClientInitial);
    setQuickClientLookupMessage('');
    setQuickClientLastSearchedTin('');
    setQuickClientFetching(false);
    setQuickClientSaving(false);
  };

  const startQuickClientAdd = () => {
    const identificationNumber = cleanIdentificationNumber(orderForm.client_identification_number);

    setQuickClientForm({
      ...quickClientInitial,
      identification_number: identificationNumber,
    });
    setQuickClientLookupMessage('');
    setQuickClientLastSearchedTin('');
    setQuickClientFetching(false);
    setQuickClientSaving(false);
    setIsQuickClientModalOpen(true);
  };

  const closeQuickClientModal = () => {
    if (quickClientSaving) return;
    resetQuickClient();
  };

  const updateQuickClientForm = (field, value) => {
    setQuickClientForm((current) => ({ ...current, [field]: value }));
  };

  const updateQuickClientIdentificationNumber = (value) => {
    const identificationNumber = cleanIdentificationNumber(value);

    setQuickClientLookupMessage('');
    setQuickClientForm((current) => ({
      ...current,
      identification_number: identificationNumber,
    }));
  };

  const updateQuickClientAddress = (index, value) => {
    setQuickClientForm((current) => {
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

  const addQuickClientAddress = () => {
    setQuickClientForm((current) => {
      const addresses = normalizeAddresses(current.addresses, current.address);

      if (addresses.length >= maxClientAddresses) return current;

      return {
        ...current,
        addresses: [...addresses, ''],
      };
    });
  };

  const removeQuickClientAddress = (index) => {
    setQuickClientForm((current) => {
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

  const updateQuickClientPhone = (index, value) => {
    setQuickClientForm((current) => {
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

  const addQuickClientPhone = () => {
    setQuickClientForm((current) => {
      const phones = normalizePhones(current.phones, current.phone);

      if (phones.length >= maxClientPhones) return current;

      return {
        ...current,
        phones: [...phones, ''],
      };
    });
  };

  const removeQuickClientPhone = (index) => {
    setQuickClientForm((current) => {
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

  const updateQuickClientVatStatus = (value) => {
    const option = getVatStatusOption(value);

    setQuickClientForm((current) => ({
      ...current,
      vat_status: value,
      is_vat_payer: option ? option.isVatPayer : current.is_vat_payer,
    }));
  };

  const fetchQuickClientRsInfo = useCallback(async (tinToSearch) => {
    const identificationNumber = cleanIdentificationNumber(tinToSearch);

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

    return normalizeClientLookupInfo(data.data);
  }, []);

  const applyQuickClientRsInfoToForm = useCallback((rsInfo) => {
    const checkedAt = new Date().toISOString();

    setQuickClientForm((current) => {
      const normalizedRsInfo = normalizeClientLookupInfo(rsInfo, current.legal_form);
      const isVatPayer = getLookupVatPayer(normalizedRsInfo);

      return {
        ...current,
        name: normalizedRsInfo.name || current.name,
        address: normalizedRsInfo.address || current.address,
        addresses: normalizedRsInfo.address
          ? [normalizedRsInfo.address, ...normalizeAddresses(current.addresses, current.address).slice(1)].slice(0, maxClientAddresses)
          : current.addresses,
        is_vat_payer: isVatPayer,
        vat_status: normalizedRsInfo.vat_status || getVatStatusFromBoolean(isVatPayer),
        legal_form: normalizedRsInfo.legal_form || 'ფიზიკური პირი',
        small_business: normalizedRsInfo.small_business || 'არა',
        small_business_date: normalizedRsInfo.small_business_date || null,
        status: normalizedRsInfo.status || 'არა აქტიური',
        rs_lookup_checked_at: checkedAt,
      };
    });

    return checkedAt;
  }, []);

  const lookupQuickClient = useCallback(async (tinToSearch = quickClientForm.identification_number) => {
    const identificationNumber = cleanIdentificationNumber(tinToSearch);

    setQuickClientForm((current) => ({ ...current, identification_number: identificationNumber }));
    setQuickClientLookupMessage('');

    if (identificationNumber.length !== 9 && identificationNumber.length !== 11) {
      setQuickClientLookupMessage('საიდენტიფიკაციო ნომერი უნდა იყოს 9 ან 11 ციფრი.');
      return null;
    }

    setQuickClientFetching(true);
    setError('');
    setQuickClientLastSearchedTin(identificationNumber);

    try {
      const rsInfo = await fetchQuickClientRsInfo(identificationNumber);
      applyQuickClientRsInfoToForm(rsInfo);
      setQuickClientLookupMessage('მონაცემები წარმატებით განახლდა.');
      return rsInfo;
    } catch (lookupError) {
      setQuickClientLookupMessage(lookupError.message);
      return null;
    } finally {
      setQuickClientFetching(false);
    }
  }, [applyQuickClientRsInfoToForm, fetchQuickClientRsInfo, quickClientForm.identification_number]);

  useEffect(() => {
    const identificationNumber = cleanIdentificationNumber(quickClientForm.identification_number);

    if (
      isQuickClientModalOpen &&
      (identificationNumber.length === 9 || identificationNumber.length === 11) &&
      identificationNumber !== quickClientLastSearchedTin
    ) {
      lookupQuickClient(identificationNumber);
    }
  }, [isQuickClientModalOpen, lookupQuickClient, quickClientForm.identification_number, quickClientLastSearchedTin]);

  const saveQuickClient = async (event) => {
    event.preventDefault();
    setQuickClientSaving(true);
    setError('');
    setMessage('');

    let submitForm = quickClientForm;
    const submitIdentificationNumber = cleanIdentificationNumber(submitForm.identification_number);

    if (!submitIdentificationNumber) {
      setError('საიდენტიფიკაციო ნომერი სავალდებულოა.');
      setQuickClientSaving(false);
      return;
    }

    if (submitIdentificationNumber.length !== 9 && submitIdentificationNumber.length !== 11) {
      setError('საიდენტიფიკაციო ნომერი უნდა იყოს 9 ან 11 ციფრი.');
      setQuickClientSaving(false);
      return;
    }

    const { data: existingClients, error: existingError } = await supabase
      .from('clients')
      .select('*')
      .eq('identification_number', submitIdentificationNumber)
      .limit(1);

    if (existingError) {
      setError(existingError.message);
      setQuickClientSaving(false);
      return;
    }

    if (existingClients?.[0]) {
      const existingClient = existingClients[0];
      setClients((current) => (current.some((client) => client.id === existingClient.id) ? current : [...current, existingClient]));
      applyClientToOrderForm(existingClient);
      resetQuickClient();
      setMessage('კლიენტი უკვე არსებობდა და შეირჩა შეკვეთაში.');
      return;
    }

    if (!submitForm.name.trim() || submitIdentificationNumber !== quickClientLastSearchedTin) {
      try {
        const rsInfo = await fetchQuickClientRsInfo(submitIdentificationNumber);
        const normalizedRsInfo = normalizeClientLookupInfo(rsInfo, submitForm.legal_form);
        const checkedAt = new Date().toISOString();
        const isVatPayer = getLookupVatPayer(normalizedRsInfo);

        submitForm = {
          ...submitForm,
          name: normalizedRsInfo.name || submitForm.name,
          address: normalizedRsInfo.address || submitForm.address,
          addresses: normalizedRsInfo.address
            ? [normalizedRsInfo.address, ...normalizeAddresses(submitForm.addresses, submitForm.address).slice(1)].slice(0, maxClientAddresses)
            : submitForm.addresses,
          is_vat_payer: isVatPayer,
          vat_status: normalizedRsInfo.vat_status || getVatStatusFromBoolean(isVatPayer),
          legal_form: normalizedRsInfo.legal_form || submitForm.legal_form || 'ფიზიკური პირი',
          small_business: normalizedRsInfo.small_business || submitForm.small_business || 'არა',
          small_business_date: normalizedRsInfo.small_business_date || null,
          status: normalizedRsInfo.status || submitForm.status || 'არა აქტიური',
          rs_lookup_checked_at: checkedAt,
        };
        setQuickClientLastSearchedTin(submitIdentificationNumber);
        setQuickClientForm(submitForm);
      } catch (lookupError) {
        setError(lookupError.message);
        setQuickClientSaving(false);
        return;
      }
    }

    if (!submitForm.name.trim()) {
      setError('დასახელება რეესტრიდან ვერ მოიძებნა.');
      setQuickClientSaving(false);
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

    const { data: createdClient, error: saveError } = await supabase.from('clients').insert(payload).select('*').single();

    if (saveError) {
      setError(saveError.message);
      setQuickClientSaving(false);
      return;
    }

    invalidateQueryCache('directory:clients');
    setClients((current) => [...current, createdClient].sort((first, second) => first.name.localeCompare(second.name)));
    applyClientToOrderForm(createdClient);
    resetQuickClient();
    setMessage('ორგანიზაცია დაემატა და შეირჩა შეკვეთაში.');
  };

  const updateLineForm = (field, value) => {
    setLineForm((current) => ({ ...current, [field]: value }));
  };

  const cancelLineEdit = () => {
    setEditingLineId(null);
    setLineForm(lineInitial);
    setLineFormOpen(false);
    setLineFormHighlighted(false);
  };

  const openEditLine = (line) => {
    if (!selectedOrderCanChangeLines) return;

    const lineType = line.line_type || (line.service_id ? 'service' : 'product');
    const product = lineType === 'product' ? productsById[line.product_id] : null;
    const canRegenerateProduct = Boolean(product?.raw_material_id);

    setError('');
    setMessage('');
    setEditingLineId(line.id);
    setLineForm({
      ...lineInitial,
      line_type: lineType,
      product_mode: canRegenerateProduct ? 'generate' : 'existing',
      item_id: canRegenerateProduct ? '' : lineType === 'product' ? line.product_id || '' : line.service_id || '',
      raw_material_id: canRegenerateProduct ? product.raw_material_id : '',
      process_ids: canRegenerateProduct ? processIdsByProductId[product.id] || [] : [],
      generated_name: '',
      unit: line.unit || 'piece',
      unit_price: inputValue(line.unit_price),
      length_cm: inputValue(line.length_cm),
      width_cm: inputValue(line.width_cm),
      thickness_cm: inputValue(line.thickness_cm),
      pieces: inputValue(line.pieces ?? 1),
      manual_quantity: inputValue(line.manual_quantity),
      side: line.side || '',
      profile: line.profile || '',
      note: line.note || '',
    });
    setLineFormOpen(true);
    setLineFormHighlighted(true);
  };

  const toggleProcess = (processId) => {
    const process = processingOptions.find((item) => item.id === processId);

    setLineForm((current) => {
      if (process?.code === 1) {
        return {
          ...current,
          process_ids: current.process_ids.includes(processId) ? [] : [processId],
        };
      }

      const withoutStandaloneProduct = current.process_ids.filter((id) => {
        const item = processingOptions.find((option) => option.id === id);
        return item?.code !== 1;
      });

      return {
        ...current,
        process_ids: withoutStandaloneProduct.includes(processId)
          ? withoutStandaloneProduct.filter((id) => id !== processId)
          : [...withoutStandaloneProduct, processId],
      };
    });
  };

  const resetLineForType = (nextType) => {
    setLineForm({
      ...lineInitial,
      line_type: nextType,
      product_mode: nextType === 'product' ? 'generate' : 'existing',
      unit: nextType === 'product' ? 'sqm' : 'piece',
    });
  };

  const addClientAddressFromOrder = async () => {
    setError('');
    setMessage('');

    if (!selectedClient) {
      setError('ჯერ აირჩიე კლიენტი.');
      return;
    }

    const address = newClientAddress.trim();

    if (!address) {
      setError('მისამართი სავალდებულოა.');
      return;
    }

    const currentAddresses = cleanAddresses(selectedClient.addresses, selectedClient.address);

    if (currentAddresses.length >= maxClientAddresses) {
      setError(`კლიენტს მაქსიმუმ ${maxClientAddresses} მისამართი შეიძლება ჰქონდეს.`);
      return;
    }

    const nextAddresses = [...new Set([...currentAddresses, address])].slice(0, maxClientAddresses);

    const { error: updateError } = await supabase
      .from('clients')
      .update({
        address: nextAddresses[0] || null,
        addresses: nextAddresses,
      })
      .eq('id', selectedClient.id);

    if (updateError) {
      setError(updateError.message);
      return;
    }

    invalidateQueryCache('directory:clients');
    setClients((current) =>
      current.map((client) =>
        client.id === selectedClient.id
          ? {
              ...client,
              address: nextAddresses[0] || null,
              addresses: nextAddresses,
            }
          : client,
      ),
    );
    setOrderForm((current) => ({ ...current, project_address: address }));
    setNewClientAddress('');
    setAddingClientAddress(false);
    setMessage('მისამართი დაემატა კლიენტს.');
  };

  const addClientPhoneFromOrder = async () => {
    setError('');
    setMessage('');

    if (!selectedClient) {
      setError('ჯერ აირჩიე კლიენტი.');
      return;
    }

    const phone = newClientPhone.trim();

    if (!phone) {
      setError('ტელეფონის ნომერი სავალდებულოა.');
      return;
    }

    const currentPhones = cleanPhones(selectedClient.phones, selectedClient.phone);

    if (currentPhones.length >= maxClientPhones) {
      setError(`კლიენტს მაქსიმუმ ${maxClientPhones} ტელეფონის ნომერი შეიძლება ჰქონდეს.`);
      return;
    }

    const nextPhones = [...new Set([...currentPhones, phone])].slice(0, maxClientPhones);

    const { error: updateError } = await supabase
      .from('clients')
      .update({
        phone: nextPhones[0] || null,
        phones: nextPhones,
      })
      .eq('id', selectedClient.id);

    if (updateError) {
      setError(updateError.message);
      return;
    }

    invalidateQueryCache('directory:clients');
    setClients((current) =>
      current.map((client) =>
        client.id === selectedClient.id
          ? {
              ...client,
              phone: nextPhones[0] || null,
              phones: nextPhones,
            }
          : client,
      ),
    );
    setOrderForm((current) => ({ ...current, client_phone: phone }));
    setNewClientPhone('');
    setAddingClientPhone(false);
    setMessage('ტელეფონის ნომერი დაემატა კლიენტს.');
  };

  const createOrder = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');

    if (!canCreateOrder) {
      setError('ამ როლს შეკვეთის შექმნის უფლება არ აქვს.');
      return;
    }

    let client = clients.find((item) => item.id === orderForm.client_id);

    if (!client && (orderForm.client_identification_number.length === 9 || orderForm.client_identification_number.length === 11)) {
      client = await lookupOrderClientByIdentification(orderForm.client_identification_number);
    }

    if (!client) {
      setError('კლიენტი ვერ მოიძებნა. შეიყვანე არსებული ს/ნ ან დაამატე ორგანიზაცია.');
      return;
    }

    const project = projects.find((item) => item.id === orderForm.project_id);

    if (project && project.client_id !== client.id) {
      setError('აირჩიე ამ ორგანიზაციის პროექტი ცნობარიდან.');
      return;
    }

    const clientName = getClientDisplayName(client);
    const clientAddress = orderForm.project_address.trim() || cleanAddresses(client.addresses, client.address)[0] || null;
    const clientPhone = orderForm.client_phone.trim() || cleanPhones(client.phones, client.phone)[0] || null;

    const { data, error: saveError } = await supabase
      .from('orders')
      .insert({
        client_id: client.id,
        client_name: clientName,
        client_identification_number: client.identification_number,
        client_phone: clientPhone,
        client_address: clientAddress,
        project_id: project?.id || null,
        project_name: project?.name || null,
        project_address: clientAddress,
        due_date: orderForm.due_date || null,
        comment: orderForm.comment.trim() || null,
        created_by: user.id,
        last_changed_by: user.id,
      })
      .select('*')
      .single();

    if (saveError) {
      setError(saveError.message);
      return;
    }

    setMessage(`შეკვეთა შეიქმნა: ${data.order_number}. ახლა დაამატე პროდუქტი/ნედლეული ქვემოთ.`);
    setOrderForm(orderInitial);
    setAddingClientAddress(false);
    setAddingClientPhone(false);
    setClientLookupMessage('');
    setClientLookupLoading(false);
    resetQuickClient();
    setIsOrderModalOpen(false);
    invalidateQueryCache('orders');
    invalidateQueryCache('journal');
    await loadBaseData({ force: true });
    openOrderDetail(data.id, { focusLineForm: true });
  };

  const updateOrder = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');

    const currentOrder = orders.find((order) => order.id === editingOrderId);

    if (!currentOrder) {
      setError('რედაქტირებადი შეკვეთა ვერ მოიძებნა.');
      return;
    }

    if (!canModifyOrder(currentOrder)) {
      setError('შეკვეთის კორექტირება შესაძლებელია მხოლოდ დამტკიცებამდე და მხოლოდ შემქმნელისთვის.');
      return;
    }

    let client = clients.find((item) => item.id === orderForm.client_id);

    if (!client && (orderForm.client_identification_number.length === 9 || orderForm.client_identification_number.length === 11)) {
      client = await lookupOrderClientByIdentification(orderForm.client_identification_number);
    }

    if (!client) {
      setError('კლიენტი ვერ მოიძებნა. შეიყვანე არსებული ს/ნ ან დაამატე ორგანიზაცია.');
      return;
    }

    const project = projects.find((item) => item.id === orderForm.project_id);
    const isLegacyProject = String(orderForm.project_id).startsWith('legacy:') && orderForm.project_name.trim();

    if ((orderForm.project_id && !project && !isLegacyProject) || (project && project.client_id !== client.id)) {
      setError('აირჩიე ამ ორგანიზაციის პროექტი ცნობარიდან.');
      return;
    }

    const clientName = getClientDisplayName(client);
    const clientAddress = orderForm.project_address.trim() || cleanAddresses(client.addresses, client.address)[0] || null;
    const clientPhone = orderForm.client_phone.trim() || cleanPhones(client.phones, client.phone)[0] || null;
    const payload = {
      client_id: client.id,
      client_name: clientName,
      client_identification_number: client.identification_number,
      client_phone: clientPhone,
      client_address: clientAddress,
      project_id: project?.id || null,
      project_name: project?.name || orderForm.project_name.trim() || null,
      project_address: clientAddress,
      due_date: orderForm.due_date || null,
      comment: orderForm.comment.trim() || null,
      last_changed_by: user.id,
    };

    const { error: saveError } = await supabase.from('orders').update(payload).eq('id', currentOrder.id);

    if (saveError) {
      setError(saveError.message);
      return;
    }

    const updatedOrderId = currentOrder.id;
    setMessage(`შეკვეთა განახლდა: ${currentOrder.order_number}.`);
    closeOrderModal();
    invalidateQueryCache('orders');
    invalidateQueryCache('journal');
    await loadBaseData({ force: true });
    openOrderDetail(updatedOrderId);
  };

  const deleteOrder = async (order) => {
    setError('');
    setMessage('');

    if (!canModifyOrder(order)) {
      setError('შეკვეთის წაშლა შესაძლებელია მხოლოდ დამტკიცებამდე და მხოლოდ შემქმნელისთვის.');
      return;
    }

    const confirmed = window.confirm(`წავშალო შეკვეთა ${order.order_number}? წაიშლება მისი ხაზებიც.`);

    if (!confirmed) return;

    setDeletingOrderId(order.id);

    const { error: deleteError } = await supabase.from('orders').delete().eq('id', order.id);

    setDeletingOrderId(null);

    if (deleteError) {
      setError(deleteError.message);
      return;
    }

    if (selectedOrderId === order.id) {
      setSelectedOrderId('');
      setIsOrderDetailOpen(false);
      setLines([]);
      resetLineInteraction();
    }

    setMessage(`შეკვეთა წაიშალა: ${order.order_number}.`);
    invalidateQueryCache('orders');
    invalidateQueryCache('journal');
    await loadBaseData({ force: true });
  };

  const ensureGeneratedProduct = async () => {
    if (!generatedProduct || !selectedRawMaterial) {
      throw new Error('აირჩიე ნედლეული და მინიმუმ ერთი დამუშავება.');
    }

    const existingProduct = products.find((product) => product.code === generatedProduct.code);

    if (existingProduct) return existingProduct;

    const { data, error: rpcError } = await supabase.rpc('upsert_finished_product_from_order', {
      source_raw_material_id: selectedRawMaterial.id,
      selected_processing_option_ids: lineForm.process_ids,
      product_name: generatedProduct.name,
      product_unit: lineForm.unit,
      product_price: numberOrNull(lineForm.unit_price),
      product_dimension_code: generatedProduct.dimensionCode,
      product_thickness_code: generatedProduct.thicknessCode,
    });

    if (rpcError) {
      throw new Error(rpcError.message);
    }

    setProducts((current) => {
      if (!data || current.some((product) => product.id === data.id)) return current;
      return [...current, data].sort((first, second) => first.code.localeCompare(second.code));
    });
    setFinishedProductProcesses((current) => {
      if (!data) return current;

      const otherProducts = current.filter((relation) => relation.finished_product_id !== data.id);
      const selectedRelations = lineForm.process_ids.map((processingOptionId, index) => ({
        finished_product_id: data.id,
        processing_option_id: processingOptionId,
        sort_order: index + 1,
      }));

      return [...otherProducts, ...selectedRelations];
    });

    return data;
  };

  const resolveLineFormItem = async (currentLine = null) => {
    if (lineForm.line_type === 'product' && lineForm.product_mode === 'generate') {
      return ensureGeneratedProduct();
    }

    const source = lineForm.line_type === 'product' ? products : services;
    const item = source.find((entry) => entry.id === lineForm.item_id);

    if (item) return item;

    if (currentLine && currentLine.line_type === lineForm.line_type) {
      const preservedId = lineForm.line_type === 'product' ? currentLine.product_id : currentLine.service_id;

      if (preservedId) {
        return {
          id: preservedId,
          code: currentLine.code,
          name: currentLine.name,
          unit: currentLine.unit,
          calculation_unit: currentLine.unit,
          base_price: currentLine.unit_price,
        };
      }
    }

    return null;
  };

  const confirmProductThickness = (currentLine = null) => {
    if (lineForm.line_type !== 'product') return true;

    const existingProduct =
      productsById[lineForm.item_id] || productsById[currentLine?.product_id] || null;
    const sourceRawMaterial =
      lineForm.product_mode === 'generate'
        ? selectedRawMaterial
        : rawMaterialsById[existingProduct?.raw_material_id];
    const productThickness = numberOrNull(lineForm.thickness_cm);
    const rawMaterialThickness = getThicknessCm(
      sourceRawMaterial?.thicknessName,
      sourceRawMaterial?.thicknessCode,
    );

    if (
      !Number.isFinite(productThickness) ||
      !Number.isFinite(rawMaterialThickness) ||
      productThickness <= rawMaterialThickness
    ) {
      return true;
    }

    const confirmed = window.confirm(
      `მზა პროდუქციის სისქე (${formatDimensionValue(productThickness)} სმ) მეტია ნედლეულის სისქეზე (${formatDimensionValue(rawMaterialThickness)} სმ).\n\nგსურთ მაინც გაგრძელება?`,
    );

    if (!confirmed) {
      setError('შენახვა გაუქმდა. შეცვალე მზა პროდუქციის სისქე.');
      window.setTimeout(() => {
        lineThicknessInputRef.current?.focus();
        lineThicknessInputRef.current?.select();
      }, 0);
    }

    return confirmed;
  };

  const addLine = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');

    if (!selectedOrder) {
      setError('აირჩიე შეკვეთა.');
      return;
    }

    if (!selectedOrderEditable) {
      setError('ხაზების დამატება შესაძლებელია მხოლოდ დამტკიცებამდე, შეკვეთის შემქმნელისთვის ან ადმინისტრატორისთვის.');
      return;
    }

    if (!confirmProductThickness()) return;

    let item;

    try {
      item = await resolveLineFormItem();
    } catch (caughtError) {
      setError(caughtError.message);
      return;
    }

    if (!item) {
      setError('აირჩიე პროდუქტი ან მომსახურება.');
      return;
    }

    const nextLineNo = lines.length > 0 ? Math.max(...lines.map((line) => Number(line.line_no || 0))) + 1 : 1;
    const unit = lineForm.unit || item.unit || item.calculation_unit || 'piece';
    const unitPrice = lineForm.unit_price === '' ? Number(item.base_price || 0) : Number(lineForm.unit_price);

    const payload = {
      order_id: selectedOrder.id,
      line_no: nextLineNo,
      line_type: lineForm.line_type,
      product_id: lineForm.line_type === 'product' ? item.id : null,
      service_id: lineForm.line_type === 'service' ? item.id : null,
      code: item.code,
      name: item.name,
      unit,
      unit_price: unitPrice,
      side: lineForm.side.trim() || null,
      note: lineForm.note.trim() || null,
      profile: lineForm.profile.trim() || null,
      length_cm: numberOrNull(lineForm.length_cm),
      width_cm: numberOrNull(lineForm.width_cm),
      thickness_cm: numberOrNull(lineForm.thickness_cm),
      pieces: lineForm.pieces === '' ? 1 : Number(lineForm.pieces),
      manual_quantity: numberOrNull(lineForm.manual_quantity),
    };

    const { error: saveError } = await supabase.from('order_lines').insert(payload);

    if (saveError) {
      setError(saveError.message);
      return;
    }

    setMessage('ხაზი დაემატა.');
    setLineForm(lineInitial);
    setLineFormOpen(false);
    invalidateQueryCache(`orders:lines:${selectedOrder.id}`);
    invalidateQueryCache('orders:amounts');
    invalidateQueryCache('journal');
    void loadLines(selectedOrder, { force: true });
  };

  const updateLine = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');

    if (!selectedOrder || !editingLineId) {
      setError('აირჩიე ხაზი რედაქტირებისთვის.');
      return;
    }

    if (!selectedOrderCanChangeLines) {
      setError('ხაზის შეცვლა შესაძლებელია მხოლოდ დამტკიცებამდე და მხოლოდ შეკვეთის შემქმნელისთვის.');
      return;
    }

    const currentLine = lines.find((line) => line.id === editingLineId);

    if (!currentLine) {
      setError('რედაქტირებადი ხაზი ვერ მოიძებნა.');
      return;
    }

    if (!confirmProductThickness(currentLine)) return;

    let item;

    try {
      item = await resolveLineFormItem(currentLine);
    } catch (caughtError) {
      setError(caughtError.message);
      return;
    }

    if (!item) {
      setError('აირჩიე პროდუქტი ან მომსახურება.');
      return;
    }

    const unit = lineForm.unit || item.unit || item.calculation_unit || currentLine.unit || 'piece';
    const unitPrice = lineForm.unit_price === '' ? Number(item.base_price || currentLine.unit_price || 0) : Number(lineForm.unit_price);
    const payload = {
      line_type: lineForm.line_type,
      product_id: lineForm.line_type === 'product' ? item.id : null,
      service_id: lineForm.line_type === 'service' ? item.id : null,
      code: item.code,
      name: item.name,
      unit,
      unit_price: unitPrice,
      side: lineForm.side.trim() || null,
      note: lineForm.note.trim() || null,
      profile: lineForm.profile.trim() || null,
      length_cm: numberOrNull(lineForm.length_cm),
      width_cm: numberOrNull(lineForm.width_cm),
      thickness_cm: numberOrNull(lineForm.thickness_cm),
      pieces: lineForm.pieces === '' ? 1 : Number(lineForm.pieces),
      manual_quantity: numberOrNull(lineForm.manual_quantity),
    };

    const { error: saveError } = await supabase
      .from('order_lines')
      .update(payload)
      .eq('id', editingLineId)
      .eq('order_id', selectedOrder.id);

    if (saveError) {
      setError(saveError.message);
      return;
    }

    setMessage('ხაზი განახლდა.');
    cancelLineEdit();
    invalidateQueryCache(`orders:lines:${selectedOrder.id}`);
    invalidateQueryCache('orders:amounts');
    invalidateQueryCache('journal');
    void loadLines(selectedOrder, { force: true });
  };

  const saveLine = (event) => (editingLineId ? updateLine(event) : addLine(event));

  const deleteLine = async (line) => {
    if (!selectedOrder) return;

    setError('');
    setMessage('');

    if (!selectedOrderCanChangeLines) {
      setError('ხაზის წაშლა შესაძლებელია მხოლოდ დამტკიცებამდე და მხოლოდ შეკვეთის შემქმნელისთვის.');
      return;
    }

    const confirmed = window.confirm(`წავშალო ხაზი #${line.line_no}?`);

    if (!confirmed) return;

    setDeletingLineId(line.id);

    const { error: deleteError } = await supabase
      .from('order_lines')
      .delete()
      .eq('id', line.id)
      .eq('order_id', selectedOrder.id);

    setDeletingLineId(null);

    if (deleteError) {
      setError(deleteError.message);
      return;
    }

    if (editingLineId === line.id) {
      cancelLineEdit();
    }

    setMessage('ხაზი წაიშალა.');
    invalidateQueryCache(`orders:lines:${selectedOrder.id}`);
    invalidateQueryCache('orders:amounts');
    invalidateQueryCache('journal');
    void loadLines(selectedOrder, { force: true });
  };

  const canUseStatusAction = (action) => {
    if (!selectedOrder || selectedOrder.status !== action.from) return false;
    if (!canRole(role, action.roles)) return false;
    if (action.creatorOnly && !selectedOrderIsCreator && role !== 'admin') return false;
    return true;
  };

  const changeStatus = async (nextStatus, options = {}) => {
    if (!selectedOrder) return;

    setError('');
    setMessage('');

    const patch = {
      status: nextStatus,
      last_changed_by: user.id,
    };

    if (nextStatus === 'pending_approval' && selectedOrder.status === 'in_production') {
      patch.approval_removed_by = user.id;
      patch.approval_removed_at = new Date().toISOString();
      patch.approval_removed_comment = approvalRemovalComment.trim() || null;
      patch.approved_by = null;
      patch.approved_at = null;
    } else if (nextStatus === 'pending_approval') {
      patch.submitted_at = new Date().toISOString();
    }

    if (nextStatus === 'in_production') {
      patch.approved_by = user.id;
      patch.approved_at = new Date().toISOString();
    }
    if (nextStatus === 'ready_for_delivery') {
      patch.ready_by = user.id;
      patch.ready_at = new Date().toISOString();
    }
    if (nextStatus === 'delivered') {
      patch.delivered_by = user.id;
      patch.delivered_at = new Date().toISOString();
    }
    if (nextStatus === 'closed') {
      patch.closed_by = user.id;
      patch.closed_at = new Date().toISOString();
    }
    if (nextStatus === 'cancelled') {
      if (!cancelReason.trim()) {
        setError('გაუქმების მიზეზი სავალდებულოა.');
        return;
      }
      patch.cancelled_by = user.id;
      patch.cancelled_at = new Date().toISOString();
      patch.cancel_reason = cancelReason.trim();
    }

    const { error: updateError } = await supabase.from('orders').update(patch).eq('id', selectedOrder.id);

    if (updateError) {
      setError(updateError.message);
      return;
    }

    setMessage(`სტატუსი შეიცვალა: ${statusLabels[nextStatus]}`);
    setCancelReason('');
    if (options.clearApprovalComment) setApprovalRemovalComment('');
    invalidateQueryCache('orders');
    invalidateQueryCache('journal');
    await loadBaseData({ force: true });
    setSelectedOrderId(selectedOrder.id);
    setIsOrderDetailOpen(true);
  };

  const openPrintWindow = (exportType, version) => {
    const isFinancial = exportType === 'financial';
    const printWindow = window.open('', '_blank', 'noopener,noreferrer,width=1100,height=800');

    if (!printWindow) {
      setError('PDF preview ფანჯარა ვერ გაიხსნა. შეამოწმე popup blocker.');
      return;
    }

    const creatorName = profileNames[selectedOrder.created_by] || (selectedOrder.created_by === user?.id ? profile?.full_name : '-');
    const approverName = profileNames[selectedOrder.approved_by] || '-';
    const rawCodes = [
      ...new Set(
        lines
          .map((line) => productsById[line.product_id]?.raw_material_id)
          .map((rawId) => rawMaterialsById[rawId]?.code)
          .filter(Boolean),
      ),
    ];

    const moneyColumns = isFinancial
      ? '<th>ფასი</th><th>თანხა</th>'
      : '';
    const lineRows = lines
      .map((line) => {
        const sameCodeQuantity = line.same_code_total_quantity ?? sameCodeTotalsByCode.get(line.code);
        const moneyCells = isFinancial
          ? `<td>${escapeHtml(formatMoney(line.unit_price))}</td><td>${escapeHtml(formatMoney(line.amount))}</td>`
          : '';

        return `
          <tr>
            <td>${escapeHtml(line.line_no)}</td>
            <td>${escapeHtml(line.code)}</td>
            <td>${escapeHtml(formatOrderLineName(line.name))}</td>
            <td>${escapeHtml(unitLabels[line.unit] || line.unit)}</td>
            <td>${escapeHtml(formatQuantity(line.quantity, line.unit))}</td>
            <td>${escapeHtml(formatQuantity(sameCodeQuantity, line.unit))}</td>
            ${moneyCells}
            <td>${escapeHtml(line.side || '-')}</td>
            <td>${escapeHtml(line.profile || '-')}</td>
            <td>${escapeHtml(line.note || '-')}</td>
          </tr>
        `;
      })
      .join('');

    const totalBlock = isFinancial
      ? `<div class="total">ჯამი: ${escapeHtml(formatMoney(lines.reduce((sum, line) => sum + Number(line.amount || 0), 0)))}</div>`
      : '';

    const html = `
      <!doctype html>
      <html lang="ka">
        <head>
          <meta charset="utf-8" />
          <title>${escapeHtml(selectedOrder.order_number)} PDF</title>
          <style>
            body { font-family: Arial, sans-serif; color: #0f172a; margin: 32px; }
            h1 { font-size: 22px; margin: 0 0 8px; }
            h2 { font-size: 15px; margin: 24px 0 8px; }
            .meta { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 24px; margin: 18px 0; }
            .meta div { border-bottom: 1px solid #dbe3ef; padding: 6px 0; }
            .label { color: #64748b; font-size: 12px; display: block; }
            .status { display: inline-block; padding: 5px 10px; border: 1px solid #0f2d52; border-radius: 4px; font-weight: 700; }
            table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 12px; }
            th, td { border: 1px solid #dbe3ef; padding: 7px; text-align: left; vertical-align: top; }
            th { background: #f3f6fb; }
            .total { margin-top: 14px; text-align: right; font-weight: 800; }
            .footer { margin-top: 28px; color: #64748b; font-size: 11px; }
            @media print { body { margin: 18mm; } }
          </style>
        </head>
        <body>
          <h1>შეკვეთა ${escapeHtml(selectedOrder.order_number)}</h1>
          <span class="status">${escapeHtml(getPdfStatusLabel(selectedOrder.status))}</span>
          <div class="meta">
            <div><span class="label">კლიენტი</span>${escapeHtml(selectedOrder.client_name)}</div>
            <div><span class="label">ს/ნ ან პ/ნ</span>${escapeHtml(selectedOrder.client_identification_number || '-')}</div>
            <div><span class="label">ტელეფონი</span>${escapeHtml(selectedOrder.client_phone || '-')}</div>
            <div><span class="label">მისამართი</span>${escapeHtml(selectedOrder.project_address || selectedOrder.client_address || '-')}</div>
            <div><span class="label">პროექტი</span>${escapeHtml(selectedOrder.project_name || '-')}</div>
            <div><span class="label">ვადა</span>${escapeHtml(formatDate(selectedOrder.due_date) || '-')}</div>
            <div><span class="label">შექმნა</span>${escapeHtml(creatorName)}</div>
            <div><span class="label">დაამტკიცა</span>${escapeHtml(approverName)}</div>
          </div>
          <h2>ნედლეული</h2>
          <div>${rawCodes.length ? rawCodes.map(escapeHtml).join(', ') : '-'}</div>
          <h2>მზა პროდუქცია / მომსახურება</h2>
          <table>
            <thead>
              <tr>
                <th>N</th>
                <th>კოდი</th>
                <th>დასახელება</th>
                <th>ზომის ერთეული</th>
                <th>რაოდენობა</th>
                <th>ჯამური რაოდენობა</th>
                ${moneyColumns}
                <th>გვერდი</th>
                <th>პროფილი</th>
                <th>შენიშვნა</th>
              </tr>
            </thead>
            <tbody>${lineRows || '<tr><td colspan="10">ხაზები არ არის დამატებული</td></tr>'}</tbody>
          </table>
          ${totalBlock}
          <div class="footer">PDF ტიპი: ${isFinancial ? 'ფინანსური' : 'საწყობის'} / ვერსია v${version}</div>
          <script>window.setTimeout(() => window.print(), 250);</script>
        </body>
      </html>
    `;

    printWindow.document.write(html);
    printWindow.document.close();
  };

  const exportPdf = async (exportType) => {
    if (!selectedOrder) return;
    if (exportType === 'financial' && !canSeeFinancial) {
      setError('საწყობის მენეჯერისთვის ფინანსური PDF დამალულია.');
      return;
    }

    setPdfLoading(exportType);
    setError('');
    setMessage('');

    const { data: lastVersions, error: versionError } = await supabase
      .from('pdf_exports')
      .select('version')
      .eq('order_id', selectedOrder.id)
      .eq('export_type', exportType)
      .order('version', { ascending: false })
      .limit(1);

    if (versionError) {
      setError(versionError.message);
      setPdfLoading('');
      return;
    }

    const nextVersion = Number(lastVersions?.[0]?.version || 0) + 1;
    const { error: exportError } = await supabase.from('pdf_exports').insert({
      order_id: selectedOrder.id,
      version: nextVersion,
      export_type: exportType,
      generated_by: user.id,
    });

    if (exportError) {
      setError(exportError.message);
      setPdfLoading('');
      return;
    }

    openPrintWindow(exportType, nextVersion);
    setMessage(`PDF export ჩაიწერა ისტორიაში: v${nextVersion}`);
    setPdfLoading('');
  };

  const renderLineProductSelector = () => {
    if (lineForm.line_type !== 'product') return null;

    return (
      <>
        <div className="span-3 segmented-control" role="group" aria-label="პროდუქტის წყარო">
          <button
            className={lineForm.product_mode === 'generate' ? 'active' : ''}
            type="button"
            onClick={() =>
              setLineForm((current) => {
                const currentProduct = productsById[current.item_id];

                return {
                  ...current,
                  product_mode: 'generate',
                  item_id: '',
                  raw_material_id: currentProduct?.raw_material_id || current.raw_material_id,
                  process_ids: currentProduct
                    ? processIdsByProductId[currentProduct.id] || []
                    : current.process_ids,
                  generated_name: current.generated_name,
                };
              })
            }
          >
            ნედლეულიდან გენერაცია
          </button>
          <button
            className={lineForm.product_mode === 'existing' ? 'active' : ''}
            type="button"
            onClick={() => setLineForm((current) => ({ ...current, product_mode: 'existing', item_id: '', process_ids: [] }))}
          >
            არსებული მზა პროდუქტი
          </button>
        </div>

        {lineForm.product_mode === 'generate' ? (
          <>
            <label className="input-group span-2">
              <span className="input-label">ნედლეული</span>
              <select
                className="input-field"
                value={lineForm.raw_material_id}
                onChange={(event) => updateLineForm('raw_material_id', event.target.value)}
                required
              >
                <option value="">აირჩიე ნედლეული</option>
                {rawMaterialOptions.map((raw) => (
                  <option key={raw.id} value={raw.id}>
                    {raw.code} - {raw.displayName || raw.code}
                  </option>
                ))}
              </select>
            </label>

            <label className="input-group">
              <span className="input-label">გენერირებული კოდი</span>
              <span className="readonly-field generated-code-preview">{generatedProduct?.code || 'აირჩიე ნედლეული და დამუშავება'}</span>
            </label>

            <div className="input-group span-3">
              <span className="input-label">დამუშავებები</span>
              <div className="process-grid">
                {processingOptions.map((option) => {
                  const checked = lineForm.process_ids.includes(option.id);
                  return (
                    <button
                      className={`process-option ${checked ? 'active' : ''}`}
                      key={option.id}
                      type="button"
                      onClick={() => toggleProcess(option.id)}
                    >
                      <span>{option.code}</span>
                      {option.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="input-group span-3">
              <span className="input-label">მზა პროდუქტის დასახელება</span>
              <input
                className="input-field"
                value={lineForm.generated_name}
                onChange={(event) => updateLineForm('generated_name', event.target.value)}
                placeholder={generatedProduct?.name || 'დასახელება ავტომატურად შეივსება'}
              />
            </label>
          </>
        ) : (
          <label className="input-group span-3">
            <span className="input-label">მზა პროდუქტი</span>
            <select
              className="input-field"
              value={lineForm.item_id}
              onChange={(event) => {
                const item = products.find((entry) => entry.id === event.target.value);
                setLineForm((current) => ({
                  ...current,
                  item_id: event.target.value,
                  unit: item?.unit || 'piece',
                  unit_price: item?.base_price ?? '',
                }));
              }}
              required
            >
              <option value="">აირჩიე მზა პროდუქტი</option>
              {products.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.code} - {item.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </>
    );
  };

  const renderServiceSelector = () => {
    if (lineForm.line_type !== 'service') return null;

    return (
      <label className="input-group span-3">
        <span className="input-label">მომსახურება</span>
        <select
          className="input-field"
          value={lineForm.item_id}
          onChange={(event) => {
            const item = services.find((entry) => entry.id === event.target.value);
            setLineForm((current) => ({
              ...current,
              item_id: event.target.value,
              unit: item?.calculation_unit || 'piece',
              unit_price: item?.base_price ?? '',
            }));
          }}
          required
        >
          <option value="">აირჩიე მომსახურება</option>
          {services.map((item) => (
            <option key={item.id} value={item.id}>
              {item.code} - {item.name}
            </option>
          ))}
        </select>
      </label>
    );
  };

  const openOrderModal = () => {
    void loadReferenceData();
    orderClientLookupRequestRef.current += 1;
    setEditingOrderId(null);
    setOrderForm(orderInitial);
    setClientLookupMessage('');
    setClientLookupLoading(false);
    setAddingClientAddress(false);
    setAddingClientPhone(false);
    setNewClientAddress('');
    setNewClientPhone('');
    resetQuickClient();
    setIsOrderModalOpen(true);
  };

  const openEditOrderModal = (order) => {
    if (!canModifyOrder(order)) {
      setError('შეკვეთის კორექტირება შესაძლებელია მხოლოდ დამტკიცებამდე და მხოლოდ შემქმნელისთვის.');
      return;
    }

    void loadReferenceData();
    orderClientLookupRequestRef.current += 1;
    setEditingOrderId(order.id);
    setOrderForm({
      client_id: order.client_id || '',
      client_identification_number: cleanIdentificationNumber(order.client_identification_number),
      client_phone: order.client_phone || '',
      project_id: order.project_id || (order.project_name ? `legacy:${order.id}` : ''),
      project_name: order.project_name || '',
      project_address: order.project_address || order.client_address || '',
      due_date: order.due_date || '',
      comment: order.comment || '',
    });
    setError('');
    setMessage('');
    setClientLookupMessage('');
    setClientLookupLoading(false);
    setAddingClientAddress(false);
    setAddingClientPhone(false);
    setNewClientAddress('');
    setNewClientPhone('');
    resetQuickClient();
    setIsOrderModalOpen(true);
  };

  const closeOrderModal = () => {
    orderClientLookupRequestRef.current += 1;
    setEditingOrderId(null);
    setOrderForm(orderInitial);
    setClientLookupMessage('');
    setClientLookupLoading(false);
    setAddingClientAddress(false);
    setAddingClientPhone(false);
    setNewClientAddress('');
    setNewClientPhone('');
    resetQuickClient();
    setIsOrderModalOpen(false);
  };

  const renderQuickClientModal = () => (
    <div className="modal-backdrop" role="presentation" onMouseDown={closeQuickClientModal}>
      <section
        className="modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-client-create-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <h3 id="quick-client-create-title">ახალი კლიენტი</h3>
          <button className="icon-button" type="button" onClick={closeQuickClientModal} aria-label="დახურვა" title="დახურვა">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {error ? <div className="form-error">{error}</div> : null}

          <form className="form-grid" onSubmit={saveQuickClient}>
            <label className="input-group span-2">
              <span className="input-label">ს/ნ ან პ/ნ</span>
              <div className="input-with-action">
                <input
                  className="input-field"
                  value={quickClientForm.identification_number}
                  onChange={(event) => updateQuickClientIdentificationNumber(event.target.value)}
                  placeholder="9 ან 11 ციფრი"
                  autoFocus
                />
                <button
                  className="icon-button input-action-button"
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => lookupQuickClient(quickClientForm.identification_number)}
                  disabled={quickClientFetching}
                  aria-label="RS.GE-დან განახლება"
                  title="RS.GE-დან განახლება"
                >
                  <RefreshCw size={16} className={quickClientFetching ? 'animate-spin' : ''} />
                </button>
              </div>
              {quickClientFetching ? <span className="field-hint">მოწმდება...</span> : null}
              {quickClientLookupMessage ? <span className="field-hint">{quickClientLookupMessage}</span> : null}
            </label>

            <div className="input-group">
              <span className="input-label">სტატუსი რეესტრიდან</span>
              <input
                className="input-field"
                value={quickClientForm.status || 'არა აქტიური'}
                onChange={(event) => updateQuickClientForm('status', event.target.value)}
              />
            </div>

            <div className="input-group">
              <span className="input-label">დღგ სტატუსი</span>
              <select
                className="input-field"
                value={quickClientForm.vat_status || ''}
                onChange={(event) => updateQuickClientVatStatus(event.target.value)}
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
                value={quickClientForm.legal_form || ''}
                onChange={(event) => updateQuickClientForm('legal_form', event.target.value)}
                placeholder="მაგ. ფიზიკური პირი, ი/მ, შპს"
              />
            </div>

            <div className="input-group">
              <span className="input-label">მცირე ბიზნესი</span>
              <select
                className="input-field"
                value={quickClientForm.small_business || 'არა'}
                onChange={(event) => updateQuickClientForm('small_business', event.target.value)}
              >
                <option value="არა">არა</option>
                <option value="მცირე">მცირე</option>
              </select>
            </div>

            <label className="input-group span-3">
              <span className="input-label">მცირე ბიზნესის თარიღი</span>
              <input
                className="input-field"
                value={quickClientForm.small_business_date || ''}
                onChange={(event) => updateQuickClientForm('small_business_date', event.target.value)}
                placeholder="მაგ. 01 მაისი 2019 წელი"
              />
            </label>

            <label className="input-group span-3">
              <span className="input-label">დასახელება</span>
              <input
                className="input-field"
                value={quickClientForm.name}
                onChange={(event) => updateQuickClientForm('name', event.target.value)}
                readOnly
                placeholder="საიდენტიფიკაციო ნომრის შეყვანის შემდეგ შეივსება ავტომატურად"
              />
              <span className="field-hint">დასახელება რეესტრიდან წამოვა ფორმატით: შპს დასახელება ან სს დასახელება.</span>
            </label>

            <div className="input-group span-3">
              <div className="section-title-row">
                <span className="input-label">ტელეფონები</span>
                <button
                  className="icon-button"
                  type="button"
                  onClick={addQuickClientPhone}
                  disabled={normalizePhones(quickClientForm.phones, quickClientForm.phone).length >= maxClientPhones}
                  aria-label="ტელეფონის დამატება"
                  title="ტელეფონის დამატება"
                >
                  <Plus size={16} />
                </button>
              </div>

              <div className="stacked-fields">
                {normalizePhones(quickClientForm.phones, quickClientForm.phone).map((phone, index) => (
                  <div className="input-with-action" key={index}>
                    <PhoneInput value={phone} onChange={(value) => updateQuickClientPhone(index, value)} />
                    {index > 0 ? (
                      <button
                        className="icon-button danger-icon input-action-button"
                        type="button"
                        onClick={() => removeQuickClientPhone(index)}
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
                  onClick={addQuickClientAddress}
                  disabled={normalizeAddresses(quickClientForm.addresses, quickClientForm.address).length >= maxClientAddresses}
                  aria-label="მისამართის დამატება"
                  title="მისამართის დამატება"
                >
                  <Plus size={16} />
                </button>
              </div>

              <div className="stacked-fields">
                {normalizeAddresses(quickClientForm.addresses, quickClientForm.address).map((address, index) => (
                  <div className="input-with-action" key={index}>
                    <input
                      className="input-field"
                      value={address}
                      onChange={(event) => updateQuickClientAddress(index, event.target.value)}
                      placeholder={`მისამართი ${index + 1}`}
                    />
                    {index > 0 ? (
                      <button
                        className="icon-button danger-icon input-action-button"
                        type="button"
                        onClick={() => removeQuickClientAddress(index)}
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
                value={quickClientForm.comment}
                onChange={(event) => updateQuickClientForm('comment', event.target.value)}
              />
            </label>

            <div className="modal-actions span-3">
              <button className="btn btn-outline" type="button" onClick={closeQuickClientModal} disabled={quickClientSaving}>
                გაუქმება
              </button>
              <button className="btn btn-primary" type="submit" disabled={quickClientSaving || quickClientFetching}>
                <Plus size={16} />
                {quickClientSaving ? 'ინახება...' : quickClientFetching ? 'მოწმდება...' : 'შენახვა'}
              </button>
            </div>
          </form>
        </div>
      </section>
    </div>
  );

  const renderOrderCreateForm = () => {
    const editingOrder = orders.find((order) => order.id === editingOrderId);

    if (referenceLoading) {
      return <EmptyState title="იტვირთება" description="ფორმისთვის საჭირო ცნობარები იტვირთება..." />;
    }

    if (editingOrderId && !canModifyOrder(editingOrder)) {
      return <EmptyState title="კორექტირების უფლება არ გაქვს" description="შეკვეთის შეცვლა შესაძლებელია მხოლოდ დამტკიცებამდე და მხოლოდ შემქმნელისთვის." />;
    }

    if (!editingOrderId && !canCreateOrder) {
      return <EmptyState title="შეკვეთის შექმნის უფლება არ გაქვს" description="შექმნა შეუძლიათ ბუღალტერს, ოპერატორს და ადმინს." />;
    }

    return (
      <form className="form-grid" onSubmit={editingOrderId ? updateOrder : createOrder}>
        <OrganizationLookup
          className="span-3"
          clients={clients}
          selectedClient={selectedClient}
          identificationNumber={orderForm.client_identification_number}
          getClientDisplayName={getClientDisplayName}
          onIdentificationChange={updateOrderClientIdentificationNumber}
          onLookupByIdentification={lookupOrderClientByIdentification}
          onSelectClient={selectOrderClient}
          onClearClient={clearOrderClientSelection}
          loading={clientLookupLoading}
          message={clientLookupMessage}
          onAdd={startQuickClientAdd}
          addDisabled={Boolean(selectedClient) || clientLookupLoading || quickClientFetching || quickClientSaving}
        />

        <label className="input-group span-2">
          <span className="input-label">პროექტი</span>
          <select
            className="input-field"
            value={orderForm.project_id}
            onChange={(event) => updateOrderProject(event.target.value)}
            disabled={!selectedClient}
          >
            <option value="">
              {selectedClient ? 'პროექტის გარეშე' : 'ჯერ მოძებნე ორგანიზაცია'}
            </option>
            {String(orderForm.project_id).startsWith('legacy:') && orderForm.project_name ? (
              <option value={orderForm.project_id}>{orderForm.project_name} (ძველი ჩანაწერი)</option>
            ) : null}
            {availableProjects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name} ({formatDate(project.start_date)} - {formatDate(project.expected_end_date)})
              </option>
            ))}
          </select>
          {selectedProject ? (
            <span className="field-hint">
              პროექტის პერიოდი: {formatDate(selectedProject.start_date)} - {formatDate(selectedProject.expected_end_date)}
            </span>
          ) : null}
        </label>

        <label className="input-group">
          <span className="input-label">ვადა</span>
          <input className="input-field" type="date" value={orderForm.due_date} onChange={(event) => updateOrderForm('due_date', event.target.value)} />
        </label>

        <label className="input-group span-3">
          <div className="section-title-row">
            <span className="input-label">ტელეფონი</span>
            <button
              className="icon-button"
              type="button"
              onClick={() => setAddingClientPhone((current) => !current)}
              disabled={!selectedClient || selectedClientPhones.length >= maxClientPhones}
              aria-label="ტელეფონის დამატება"
              title="ტელეფონის დამატება"
            >
              <Plus size={16} />
            </button>
          </div>

          <select
            className="input-field"
            value={orderForm.client_phone}
            onChange={(event) => updateOrderForm('client_phone', event.target.value)}
            disabled={!selectedClient}
          >
            <option value="">{selectedClient ? 'აირჩიე ტელეფონი' : 'ჯერ მოძებნე კლიენტი'}</option>
            {selectedClientPhones.map((phone) => (
              <option key={phone} value={phone}>
                {phone}
              </option>
            ))}
          </select>

          {addingClientPhone ? (
            <div className="inline-add-row">
              <PhoneInput value={newClientPhone} onChange={setNewClientPhone} />
              <button className="btn btn-primary" type="button" onClick={addClientPhoneFromOrder}>
                <Plus size={16} />
                დამატება
              </button>
            </div>
          ) : null}

          {selectedClient ? (
            <span className="field-hint">
              {selectedClientPhones.length}/{maxClientPhones} ტელეფონი
            </span>
          ) : null}
        </label>

        <label className="input-group span-3">
          <div className="section-title-row">
            <span className="input-label">მისამართი</span>
            <button
              className="icon-button"
              type="button"
              onClick={() => setAddingClientAddress((current) => !current)}
              disabled={!selectedClient || selectedClientAddresses.length >= maxClientAddresses}
              aria-label="მისამართის დამატება"
              title="მისამართის დამატება"
            >
              <Plus size={16} />
            </button>
          </div>

          <select
            className="input-field"
            value={orderForm.project_address}
            onChange={(event) => updateOrderForm('project_address', event.target.value)}
            disabled={!selectedClient}
          >
            <option value="">{selectedClient ? 'აირჩიე მისამართი' : 'ჯერ მოძებნე კლიენტი'}</option>
            {selectedClientAddresses.map((address) => (
              <option key={address} value={address}>
                {address}
              </option>
            ))}
          </select>

          {addingClientAddress ? (
            <div className="inline-add-row">
              <input
                className="input-field"
                value={newClientAddress}
                onChange={(event) => setNewClientAddress(event.target.value)}
                placeholder="ახალი მისამართი"
              />
              <button className="btn btn-primary" type="button" onClick={addClientAddressFromOrder}>
                <Plus size={16} />
                დამატება
              </button>
            </div>
          ) : null}

          {selectedClient ? (
            <span className="field-hint">
              {selectedClientAddresses.length}/{maxClientAddresses} მისამართი
            </span>
          ) : null}
        </label>

        <label className="input-group span-3">
          <span className="input-label">კომენტარი</span>
          <textarea className="input-field" rows="4" value={orderForm.comment} onChange={(event) => updateOrderForm('comment', event.target.value)} />
        </label>

        <div className="modal-actions span-3">
          <button className="btn btn-outline" type="button" onClick={closeOrderModal}>
            გაუქმება
          </button>
          <button className="btn btn-primary" type="submit" disabled={clientLookupLoading}>
            {editingOrderId ? <Check size={16} /> : <Plus size={16} />}
            {editingOrderId ? 'შენახვა' : 'შეკვეთის შექმნა'}
          </button>
        </div>
      </form>
    );
  };

  return (
    <div className="page-shell animate-fade-in">
      <div className="page-heading">
        <div>
          <h2>შეკვეთები</h2>
          <p>შეკვეთის შექმნა, ნედლეულიდან პროდუქტის გენერაცია, ხაზები, PDF და სტატუსების workflow.</p>
        </div>
        <div className="action-row orders-page-actions">
          {canCreateOrder ? (
            <button className="btn btn-primary" type="button" onClick={openOrderModal}>
              <Plus size={16} />
              შეკვეთის დამატება
            </button>
          ) : null}
          <button className="btn btn-outline" type="button" onClick={loadBaseData}>
            <RefreshCw size={16} />
            განახლება
          </button>
        </div>
      </div>

      {error ? <div className="form-error">{error}</div> : null}
      {message ? <div className="form-success">{message}</div> : null}

      {isOrderModalOpen
        ? createPortal(
            <div className="modal-backdrop" role="presentation" onMouseDown={closeOrderModal}>
              <section
                className="modal-panel order-create-modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="order-create-title"
                onMouseDown={(event) => event.stopPropagation()}
              >
                <div className="modal-header">
                  <h3 id="order-create-title">{editingOrderId ? 'შეკვეთის კორექტირება' : 'ახალი შეკვეთა'}</h3>
                  <button className="icon-button" type="button" onClick={closeOrderModal} aria-label="დახურვა" title="დახურვა">
                    <X size={18} />
                  </button>
                </div>
                <div className="modal-body">{renderOrderCreateForm()}</div>
              </section>
            </div>,
            document.body,
          )
        : null}

      {isQuickClientModalOpen ? createPortal(renderQuickClientModal(), document.body) : null}

      <section className="panel">
        <div className="panel-header">
          <h3>შეკვეთების სია</h3>
          <span className="muted">{filteredOrders.length} ჩანაწერი</span>
        </div>
        <div className="table-responsive">
            {loading ? (
              <EmptyState title="იტვირთება" />
            ) : orders.length === 0 ? (
              <EmptyState title="შეკვეთები არ არის" description="დააჭირე შეკვეთის დამატებას; შექმნის შემდეგ ავტომატურად გადახვალ პროდუქტის/ნედლეულის დამატებაზე." />
            ) : (
              <table className="modern-table compact-table orders-table">
                <colgroup>
                  <col className="orders-col-number" />
                  <col className="orders-col-identification" />
                  <col className="orders-col-client" />
                  {canSeeFinancial ? <col className="orders-col-amount" /> : null}
                  <col className="orders-col-project" />
                  <col className="orders-col-phone" />
                  <col className="orders-col-date" />
                  <col className="orders-col-due-date" />
                  <col className="orders-col-created-by" />
                  <col className="orders-col-status" />
                  <col className="orders-col-actions" />
                </colgroup>
                <thead>
                  <tr>
                    <th>კოდი</th>
                    <th>ს/ნ ან პ/ნ</th>
                    <th>კლიენტი</th>
                    {canSeeFinancial ? <th>თანხა</th> : null}
                    <th>პროექტი</th>
                    <th>ტელეფონი</th>
                    <th>თარიღი</th>
                    <th>ვადა</th>
                    <th>შექმნა</th>
                    <th>სტატუსი</th>
                    <th>მოქმედება</th>
                  </tr>
                  <tr className="table-filter-row">
                    <th>
                      <input
                        className="table-filter-input"
                        value={orderFilters.order_number}
                        onChange={(event) => updateOrderFilter('order_number', event.target.value)}
                        placeholder="ფილტრი"
                      />
                    </th>
                    <th>
                      <input
                        className="table-filter-input"
                        value={orderFilters.client_identification_number}
                        onChange={(event) => updateOrderFilter('client_identification_number', event.target.value)}
                        placeholder="ფილტრი"
                      />
                    </th>
                    <th>
                      <input
                        className="table-filter-input"
                        value={orderFilters.client_name}
                        onChange={(event) => updateOrderFilter('client_name', event.target.value)}
                        placeholder="ფილტრი"
                      />
                    </th>
                    {canSeeFinancial ? (
                      <th>
                        <input
                          className="table-filter-input"
                          value={orderFilters.total_amount}
                          onChange={(event) => updateOrderFilter('total_amount', event.target.value)}
                          placeholder="ფილტრი"
                        />
                      </th>
                    ) : null}
                    <th>
                      <input
                        className="table-filter-input"
                        value={orderFilters.project_name}
                        onChange={(event) => updateOrderFilter('project_name', event.target.value)}
                        placeholder="ფილტრი"
                      />
                    </th>
                    <th>
                      <input
                        className="table-filter-input"
                        value={orderFilters.client_phone}
                        onChange={(event) => updateOrderFilter('client_phone', event.target.value)}
                        placeholder="ფილტრი"
                      />
                    </th>
                    <th>
                      <input
                        className="table-filter-input"
                        value={orderFilters.created_at}
                        onChange={(event) => updateOrderFilter('created_at', event.target.value)}
                        placeholder="ფილტრი"
                      />
                    </th>
                    <th>
                      <input
                        className="table-filter-input"
                        value={orderFilters.due_date}
                        onChange={(event) => updateOrderFilter('due_date', event.target.value)}
                        placeholder="ფილტრი"
                      />
                    </th>
                    <th />
                    <th>
                      <select
                        className="table-filter-input"
                        value={orderFilters.status}
                        onChange={(event) => updateOrderFilter('status', event.target.value)}
                      >
                        <option value="">ყველა</option>
                        {Object.entries(statusLabels).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {filteredOrders.length === 0 ? (
                    <tr>
                      <td colSpan={orderTableColumnCount} className="table-empty-cell">
                        ჩანაწერი ვერ მოიძებნა
                      </td>
                    </tr>
                  ) : (
                    filteredOrders.map((order) => {
                      const orderTotal = orderTotalsById[order.id] || 0;

                      return (
                        <tr
                          className={order.id === selectedOrderId ? 'selected-row' : ''}
                          key={order.id}
                          onClick={() => selectOrder(order.id)}
                          onDoubleClick={() => openOrderDetail(order.id, { focusLineForm: true })}
                          title="ერთჯერ დაჭერა მონიშნავს, ორჯერ დაჭერა გახსნის დეტალებს"
                        >
                          <td className="font-semibold text-primary">{order.order_number}</td>
                          <td>{order.client_identification_number || '-'}</td>
                          <td>{order.client_name}</td>
                          {canSeeFinancial ? <td>{formatMoney(orderTotal)}</td> : null}
                          <td>{order.project_name || '-'}</td>
                          <td>{order.client_phone || '-'}</td>
                          <td>{formatDate(order.created_at)}</td>
                          <td>{formatDate(order.due_date) || '-'}</td>
                          <td className="orders-created-by-cell">
                            {(() => {
                              const creatorName =
                                profileNames[order.created_by] ||
                                (order.created_by === user?.id ? profile?.full_name : '');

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
                            <StatusBadge status={order.status} />
                          </td>
                          <td>
                            {canModifyOrder(order) ? (
                              <div className="table-actions">
                                <button
                                  className="icon-button"
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    openEditOrderModal(order);
                                  }}
                                  aria-label="კორექტირება"
                                  title="კორექტირება"
                                >
                                  <Pencil size={16} />
                                </button>
                                <button
                                  className="icon-button danger-icon"
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    deleteOrder(order);
                                  }}
                                  disabled={deletingOrderId === order.id}
                                  aria-label="წაშლა"
                                  title="წაშლა"
                                >
                                  <Trash2 size={16} />
                                </button>
                              </div>
                            ) : (
                              <span className="muted">-</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            )}
        </div>
      </section>

      {selectedOrder && isOrderDetailOpen ? (
      <section className="panel" ref={orderDetailRef}>
        <div className="panel-header">
          <div>
            <h3>{selectedOrder ? `შეკვეთა ${selectedOrder.order_number}` : 'შეკვეთის დეტალები'}</h3>
            {selectedOrder ? <span className="muted">{selectedOrder.client_name}</span> : null}
          </div>
          {selectedOrder ? <StatusBadge status={selectedOrder.status} /> : null}
        </div>

        {!selectedOrder ? (
          <EmptyState title="აირჩიე შეკვეთა სიიდან" description="ზედა სიაში შეკვეთაზე დაჭერის შემდეგ აქ გამოჩნდება პროდუქტის, ნედლეულის და ზომების დამატება." />
        ) : (
          <div className="panel-body order-detail">
            <div className="order-summary-strip">
              <div>
                <span>პროექტი</span>
                <strong>{selectedOrder.project_name || '-'}</strong>
              </div>
              <div>
                <span>მისამართი</span>
                <strong>{selectedOrder.project_address || selectedOrder.client_address || '-'}</strong>
              </div>
              <div>
                <span>შექმნა</span>
                <strong>{profileNames[selectedOrder.created_by] || (selectedOrderIsCreator ? profile?.full_name : '-')}</strong>
              </div>
              <div>
                <span>დაამტკიცა</span>
                <strong>{profileNames[selectedOrder.approved_by] || '-'}</strong>
              </div>
            </div>

            <div className="status-actions">
              {statusActions.filter(canUseStatusAction).map((action) => {
                const Icon = action.icon;
                return (
                  <button
                    className={action.removesApproval ? 'btn btn-outline' : 'btn btn-primary'}
                    key={`${action.from}-${action.to}-${action.label}`}
                    type="button"
                    onClick={() => changeStatus(action.to, { clearApprovalComment: action.removesApproval })}
                  >
                    <Icon size={16} />
                    {action.label}
                  </button>
                );
              })}
              {canCancelSelectedOrder ? (
                <>
                  <input
                    className="input-field cancel-input"
                    placeholder="გაუქმების მიზეზი"
                    value={cancelReason}
                    onChange={(event) => setCancelReason(event.target.value)}
                  />
                  <button className="btn btn-outline danger-button" type="button" onClick={() => changeStatus('cancelled')}>
                    <XCircle size={16} />
                    გაუქმება
                  </button>
                </>
              ) : null}
            </div>

            {selectedOrder.status === 'in_production' && canRole(role, ['manager', 'director']) ? (
              <label className="input-group approval-comment-field">
                <span className="input-label">დამტკიცების მოხსნის კომენტარი</span>
                <input
                  className="input-field"
                  value={approvalRemovalComment}
                  onChange={(event) => setApprovalRemovalComment(event.target.value)}
                  placeholder="სურვილისამებრ"
                />
              </label>
            ) : null}

            <div className="pdf-actions">
              {canSeeFinancial ? (
                <button className="btn btn-outline" type="button" disabled={pdfLoading === 'financial'} onClick={() => exportPdf('financial')}>
                  <FileText size={16} />
                  ფინანსური PDF
                </button>
              ) : null}
              <button className="btn btn-outline" type="button" disabled={pdfLoading === 'warehouse'} onClick={() => exportPdf('warehouse')}>
                <FileText size={16} />
                საწყობის PDF
              </button>
            </div>

            {selectedOrderEditable || editingLineId ? (
              <div
                className={`order-line-entry ${lineFormHighlighted ? 'order-line-entry-highlight' : ''}`}
                ref={orderLineFormRef}
              >
                <div className="order-line-entry-header">
                  <div>
                    <span className="step-pill">{editingLineId ? 'რედაქტირება' : 'შემდეგი ნაბიჯი'}</span>
                    <h4>{editingLineId ? 'ხაზის რედაქტირება' : 'პროდუქტის / ნედლეულის დამატება'}</h4>
                    <p>
                      {editingLineId
                        ? 'შეცვალე პროდუქტი/მომსახურება, ზომები, ფასი და შენიშვნები. შენახვისას რაოდენობა და თანხა თავიდან დაითვლება.'
                        : 'აქ ირჩევ რომელი ქვა ან ნედლეული მზადდება, რა დამუშავება სჭირდება და რა ზომებია შეკვეთაში.'}
                    </p>
                  </div>
                  {editingLineId ? (
                    <button className="btn btn-outline" type="button" onClick={cancelLineEdit}>
                      <X size={16} />
                      რედაქტირების გაუქმება
                    </button>
                  ) : (
                    <button
                      className={lineFormOpen ? 'btn btn-outline' : 'btn btn-primary'}
                      type="button"
                      onClick={() => setLineFormOpen((current) => !current)}
                    >
                      {lineFormOpen ? <X size={16} /> : <PackagePlus size={16} />}
                      {lineFormOpen ? 'დაკეცვა' : 'პროდუქტის / ნედლეულის დამატება'}
                    </button>
                  )}
                </div>

                {lineFormOpen ? (
                  <form className="form-grid order-line-form" onSubmit={saveLine}>
                <label className="input-group">
                  <span className="input-label">ხაზის ტიპი</span>
                  <select className="input-field" value={lineForm.line_type} onChange={(event) => resetLineForType(event.target.value)}>
                    <option value="product">პროდუქტი</option>
                    <option value="service">მომსახურება</option>
                  </select>
                </label>

                {renderLineProductSelector()}
                {renderServiceSelector()}

                <label className="input-group">
                  <span className="input-label">ზომის ერთეული</span>
                  <select className="input-field" value={lineForm.unit} onChange={(event) => updateLineForm('unit', event.target.value)}>
                    {unitOptions.map((unit) => (
                      <option key={unit.value} value={unit.value}>
                        {unit.label}
                      </option>
                    ))}
                  </select>
                </label>

                {canSeeFinancial ? (
                  <label className="input-group">
                    <span className="input-label">ფასი</span>
                    <input
                      className="input-field"
                      type="number"
                      min="0"
                      step="0.01"
                      value={lineForm.unit_price}
                      onChange={(event) => updateLineForm('unit_price', event.target.value)}
                    />
                  </label>
                ) : null}

                <label className="input-group">
                  <span className="input-label">ცალი</span>
                  <input
                    className="input-field"
                    type="number"
                    min="0"
                    step="0.001"
                    value={lineForm.pieces}
                    onChange={(event) => updateLineForm('pieces', event.target.value)}
                  />
                </label>

                <label className="input-group">
                  <span className="input-label">სიგრძე სმ</span>
                  <input
                    className="input-field"
                    type="number"
                    min="0"
                    step="0.01"
                    value={lineForm.length_cm}
                    onChange={(event) => updateLineForm('length_cm', event.target.value)}
                  />
                </label>

                <label className="input-group">
                  <span className="input-label">სიგანე სმ</span>
                  <input
                    className="input-field"
                    type="number"
                    min="0"
                    step="0.01"
                    value={lineForm.width_cm}
                    onChange={(event) => updateLineForm('width_cm', event.target.value)}
                  />
                </label>

                <label className="input-group">
                  <span className="input-label">სისქე სმ</span>
                  <input
                    ref={lineThicknessInputRef}
                    className="input-field"
                    type="number"
                    min="0"
                    step="0.01"
                    value={lineForm.thickness_cm}
                    onChange={(event) => updateLineForm('thickness_cm', event.target.value)}
                  />
                </label>

                <label className="input-group">
                  <span className="input-label">ხელით რაოდენობა</span>
                  <input
                    className="input-field"
                    type="number"
                    min="0"
                    step="0.001"
                    value={lineForm.manual_quantity}
                    onChange={(event) => updateLineForm('manual_quantity', event.target.value)}
                  />
                </label>

                <label className="input-group">
                  <span className="input-label">გვერდი</span>
                  <input className="input-field" value={lineForm.side} onChange={(event) => updateLineForm('side', event.target.value)} />
                </label>

                <label className="input-group">
                  <span className="input-label">პროფილი</span>
                  <input className="input-field" value={lineForm.profile} onChange={(event) => updateLineForm('profile', event.target.value)} />
                </label>

                <label className="input-group span-3">
                  <span className="input-label">შენიშვნა</span>
                  <textarea className="input-field" rows="2" value={lineForm.note} onChange={(event) => updateLineForm('note', event.target.value)} />
                </label>

                <div className="span-3 line-form-actions">
                  <button className="btn btn-primary" type="submit">
                    {editingLineId ? <Check size={16} /> : <PackagePlus size={16} />}
                    {editingLineId ? 'შენახვა' : 'ხაზის დამატება'}
                  </button>
                  {editingLineId ? (
                    <button className="btn btn-outline" type="button" onClick={cancelLineEdit}>
                      <X size={16} />
                      გაუქმება
                    </button>
                  ) : null}
                </div>
                  </form>
                ) : null}
              </div>
            ) : (
              <div className="form-note">პროდუქტის/ნედლეულის დამატება შესაძლებელია მხოლოდ დამტკიცებამდე, შეკვეთის შემქმნელისთვის ან ადმინისტრატორისთვის.</div>
            )}

            <div className="table-responsive">
              {lineLoading ? (
                <EmptyState title="ხაზები იტვირთება" />
              ) : lines.length === 0 ? (
                <EmptyState
                  title="ხაზები არ არის"
                  description={
                    selectedOrderEditable
                      ? 'გახსენი პროდუქტის/ნედლეულის დამატება პირველი ხაზის შესაქმნელად.'
                      : 'ხაზების დამატება შესაძლებელია მხოლოდ დამტკიცებამდე, შეკვეთის შემქმნელისთვის ან ადმინისტრატორისთვის.'
                  }
                />
              ) : (
                <table className="modern-table compact-table order-lines-table">
                  <thead>
                    <tr>
                      <th className="order-lines-index-column">N</th>
                      <th>კოდი</th>
                      <th>დასახელება</th>
                      <th>ერთეული</th>
                      <th>რაოდ.</th>
                      {canSeeFinancial ? <th>ფასი</th> : null}
                      {canSeeFinancial ? <th>თანხა</th> : null}
                      <th>სიგრძე * სიგანე * სისქე</th>
                      <th>ცალი</th>
                      <th>გვერდი</th>
                      <th>პროფილი</th>
                      <th>შენიშვნა</th>
                      {selectedOrderCanChangeLines ? <th>მოქმედება</th> : null}
                    </tr>
                    <tr className="table-filter-row">
                      <th className="order-lines-index-column">
                        <input
                          className="table-filter-input"
                          value={lineFilters.line_no}
                          onChange={(event) => updateLineFilter('line_no', event.target.value)}
                          placeholder="ფილტრი"
                        />
                      </th>
                      <th>
                        <input
                          className="table-filter-input"
                          value={lineFilters.code}
                          onChange={(event) => updateLineFilter('code', event.target.value)}
                          placeholder="ფილტრი"
                        />
                      </th>
                      <th>
                        <input
                          className="table-filter-input"
                          value={lineFilters.name}
                          onChange={(event) => updateLineFilter('name', event.target.value)}
                          placeholder="ფილტრი"
                        />
                      </th>
                      <th>
                        <select
                          className="table-filter-input"
                          value={lineFilters.unit}
                          onChange={(event) => updateLineFilter('unit', event.target.value)}
                        >
                          <option value="">ყველა</option>
                          {unitOptions.map((unit) => (
                            <option key={unit.value} value={unit.value}>
                              {unit.label}
                            </option>
                          ))}
                        </select>
                      </th>
                      <th>
                        <input
                          className="table-filter-input"
                          value={lineFilters.quantity}
                          onChange={(event) => updateLineFilter('quantity', event.target.value)}
                          placeholder="ფილტრი"
                        />
                      </th>
                      {canSeeFinancial ? (
                        <th>
                          <input
                            className="table-filter-input"
                            value={lineFilters.unit_price}
                            onChange={(event) => updateLineFilter('unit_price', event.target.value)}
                            placeholder="ფილტრი"
                          />
                        </th>
                      ) : null}
                      {canSeeFinancial ? (
                        <th>
                          <input
                            className="table-filter-input"
                            value={lineFilters.amount}
                            onChange={(event) => updateLineFilter('amount', event.target.value)}
                            placeholder="ფილტრი"
                          />
                        </th>
                      ) : null}
                      <th>
                        <input
                          className="table-filter-input"
                          value={lineFilters.dimensions}
                          onChange={(event) => updateLineFilter('dimensions', event.target.value)}
                          placeholder="ფილტრი"
                        />
                      </th>
                      <th />
                      <th>
                        <input
                          className="table-filter-input"
                          value={lineFilters.side}
                          onChange={(event) => updateLineFilter('side', event.target.value)}
                          placeholder="ფილტრი"
                        />
                      </th>
                      <th>
                        <input
                          className="table-filter-input"
                          value={lineFilters.profile}
                          onChange={(event) => updateLineFilter('profile', event.target.value)}
                          placeholder="ფილტრი"
                        />
                      </th>
                      <th>
                        <input
                          className="table-filter-input"
                          value={lineFilters.note}
                          onChange={(event) => updateLineFilter('note', event.target.value)}
                          placeholder="ფილტრი"
                        />
                      </th>
                      {selectedOrderCanChangeLines ? <th /> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLines.length === 0 ? (
                      <tr>
                        <td colSpan={lineTableColumnCount} className="table-empty-cell">
                          ჩანაწერი ვერ მოიძებნა
                        </td>
                      </tr>
                    ) : (
                      groupedFilteredLines.map((group) => (
                        <Fragment key={group.key}>
                          <tr className="order-lines-material-row">
                            <td colSpan={lineTableColumnCount}>
                              <span>ნედლეული</span>
                              <strong>{group.label}</strong>
                            </td>
                          </tr>
                          {group.lines.map((line) => (
                            <tr key={line.id}>
                            <td className="order-lines-index-column">{line.line_no}</td>
                            <td className="font-semibold">{line.code}</td>
                            <td>{formatOrderLineName(line.name)}</td>
                            <td>{unitLabels[line.unit] || line.unit}</td>
                            <td>{formatQuantity(line.quantity, line.unit)}</td>
                            {canSeeFinancial ? <td>{formatMoney(line.unit_price)}</td> : null}
                            {canSeeFinancial ? <td>{formatMoney(line.amount)}</td> : null}
                            <td>{formatLineDimensions(line)}</td>
                            <td>{line.pieces || '-'}</td>
                            <td>{line.side || '-'}</td>
                            <td>{line.profile || '-'}</td>
                            <td>{line.note || '-'}</td>
                            {selectedOrderCanChangeLines ? (
                              <td>
                                <div className="table-actions">
                                  <button
                                    className="icon-button"
                                    type="button"
                                    onClick={() => openEditLine(line)}
                                    aria-label="რედაქტირება"
                                    title="რედაქტირება"
                                  >
                                    <Pencil size={16} />
                                  </button>
                                  <button
                                    className="icon-button danger-icon"
                                    type="button"
                                    onClick={() => deleteLine(line)}
                                    disabled={deletingLineId === line.id}
                                    aria-label="წაშლა"
                                    title="წაშლა"
                                  >
                                    <Trash2 size={16} />
                                  </button>
                                </div>
                              </td>
                            ) : null}
                            </tr>
                          ))}
                        </Fragment>
                      ))
                    )}
                    {canSeeFinancial ? (
                      <tr>
                        <td colSpan="6" className="font-semibold">
                          ჯამი
                        </td>
                        <td className="font-semibold">{formatMoney(totalAmount)}</td>
                        <td colSpan={5 + (selectedOrderCanChangeLines ? 1 : 0)} />
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </section>
      ) : null}
    </div>
  );
};

export default Orders;
