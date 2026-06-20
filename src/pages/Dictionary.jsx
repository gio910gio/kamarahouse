import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import EmptyState from '../components/EmptyState';
import OrganizationLookup from '../components/OrganizationLookup';
import { dictionaryGroups, qualityOptions, unitLabels, unitOptions } from '../lib/constants';
import { formatDate, formatMoney } from '../lib/format';
import { cachedQuery, invalidateQueryCache } from '../lib/queryCache';
import { matchesTextFilter } from '../lib/tableFilters';
import { supabase } from '../lib/supabaseClient';
import './DataPages.css';

const itemInitial = {
  group_key: 'stone',
  code: '',
  name: '',
  description: '',
};

const serviceInitial = {
  code: '',
  name: '',
  description: '',
  base_price: '',
  calculation_unit: 'piece',
};

const productInitial = {
  code: '',
  name: '',
  unit: 'piece',
  base_price: '',
  source: 'manual',
};

const rawInitial = {
  dimension_id: '',
  stone_id: '',
  thickness_id: '',
  color_id: '',
  surface_id: '',
  quality_code: '33',
  country_id: '',
  comment: '',
};

const projectInitial = {
  client_id: '',
  client_identification_number: '',
  name: '',
  start_date: '',
  expected_end_date: '',
};

const legacyUnitCodes = ['sqm', 'cbm', 'piece', 'linear_m', 'ton'];
const codeDirectoryGroupKeys = ['unit', 'stone', 'thickness', 'color', 'surface', 'country'];
const hasLacquerText = (item) =>
  [item.code, item.name, item.description].some((value) => String(value || '').toLowerCase().includes('ლაკ'));

const tabs = [
  { id: 'items', label: 'კოდების ცნობარი' },
  { id: 'raw', label: 'ნედლეული' },
  { id: 'products', label: 'მზა პროდუქცია' },
  { id: 'services', label: 'მომსახურებები' },
  { id: 'projects', label: 'პროექტები' },
];

const byId = (rows) =>
  rows.reduce((map, row) => {
    map[row.id] = row;
    return map;
  }, {});

const cleanIdentificationNumber = (value) => String(value || '').replace(/\D/g, '').slice(0, 11);

const escapeRegExp = (value) => String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const getLegalFormPrefix = (legalForm) => {
  const value = String(legalForm || '').trim();

  if (!value || value === 'ფიზიკური პირი') return '';
  if (value.includes('შპს') || value.includes('შეზღუდული პასუხისმგებლობის საზოგადოება')) return 'შპს';
  if (value === 'სს' || value.includes('სააქციო საზოგადოება')) return 'სს';
  if (value.includes('ი/მ') || value.includes('ინდივიდუალური მეწარმე')) return 'ი/მ';

  return value;
};

const composeClientName = (name, legalForm) => {
  const trimmedName = String(name || '').trim();
  const prefix = getLegalFormPrefix(legalForm);
  const bareName = ['შპს', 'სს', 'ი/მ', String(legalForm || '').trim()]
    .filter(Boolean)
    .reduce(
      (currentName, currentPrefix) =>
        currentName.replace(new RegExp(`^${escapeRegExp(currentPrefix)}\\s+`, 'u'), '').trim(),
      trimmedName,
    );

  return prefix && bareName ? `${prefix} ${bareName}` : bareName || trimmedName;
};

const Dictionary = () => {
  const [activeTab, setActiveTab] = useState('items');
  const [dictionaryItems, setDictionaryItems] = useState([]);
  const [services, setServices] = useState([]);
  const [products, setProducts] = useState([]);
  const [rawMaterials, setRawMaterials] = useState([]);
  const [clients, setClients] = useState([]);
  const [projects, setProjects] = useState([]);
  const [dictionaryGroupFilters, setDictionaryGroupFilters] = useState({});
  const [itemForm, setItemForm] = useState(itemInitial);
  const [serviceForm, setServiceForm] = useState(serviceInitial);
  const [productForm, setProductForm] = useState(productInitial);
  const [rawForm, setRawForm] = useState(rawInitial);
  const [projectForm, setProjectForm] = useState(projectInitial);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingDictionaryItemId, setEditingDictionaryItemId] = useState(null);
  const [deletingDictionaryItemId, setDeletingDictionaryItemId] = useState(null);
  const [editingRawMaterialId, setEditingRawMaterialId] = useState(null);
  const [deletingRawMaterialId, setDeletingRawMaterialId] = useState(null);
  const [editingProjectId, setEditingProjectId] = useState(null);
  const [deletingProjectId, setDeletingProjectId] = useState(null);
  const [projectClientLookupLoading, setProjectClientLookupLoading] = useState(false);
  const [projectClientLookupMessage, setProjectClientLookupMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const projectClientLookupRequestRef = useRef(0);

  const itemsById = useMemo(() => byId(dictionaryItems), [dictionaryItems]);
  const clientsById = useMemo(() => byId(clients), [clients]);

  const groupedItems = useMemo(
    () =>
      dictionaryItems.reduce((groups, item) => {
        groups[item.group_key] = groups[item.group_key] || [];
        groups[item.group_key].push(item);
        return groups;
      }, {}),
    [dictionaryItems],
  );

  const codeDirectoryGroups = useMemo(
    () => dictionaryGroups.filter((group) => codeDirectoryGroupKeys.includes(group.value)),
    [],
  );

  const codeDirectoryItems = useMemo(
    () =>
      dictionaryItems.filter(
        (item) =>
          codeDirectoryGroupKeys.includes(item.group_key) &&
          !(item.group_key === 'unit' && legacyUnitCodes.includes(item.code)) &&
          !(item.group_key === 'surface' && hasLacquerText(item)),
      ),
    [dictionaryItems],
  );

  const dictionaryGroupSections = useMemo(
    () =>
      codeDirectoryGroups
        .map((group) => {
          const filters = dictionaryGroupFilters[group.value] || {};
          const allRows = codeDirectoryItems.filter((item) => item.group_key === group.value);
          const rows = allRows.filter(
            (item) => matchesTextFilter(item.code, filters.code) && matchesTextFilter(item.name, filters.name),
          );

          return {
            ...group,
            filters,
            rows,
            totalRows: allRows.length,
          };
        })
        .filter((group) => group.totalRows > 0),
    [codeDirectoryGroups, codeDirectoryItems, dictionaryGroupFilters],
  );

  const loadTabData = async (tabId, { force = false } = {}) => {
    setLoading(true);
    setError('');

    try {
      if (tabId === 'items') {
        const result = await cachedQuery(
          'directory:items:active',
          () => supabase
            .from('dictionary_items')
            .select('*')
            .eq('is_active', true)
            .order('group_key')
            .order('sort_order')
            .order('code'),
          { force, ttlMs: 300_000 },
        );
        if (result.error) throw result.error;
        setDictionaryItems(result.data || []);
      }

      if (tabId === 'raw') {
        const [itemsResult, rawResult] = await Promise.all([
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
            'directory:raw-materials:all',
            () => supabase.from('raw_materials').select('*').order('created_at', { ascending: false }),
            { force, ttlMs: 300_000 },
          ),
        ]);
        if (itemsResult.error) throw itemsResult.error;
        if (rawResult.error) throw rawResult.error;
        setDictionaryItems(itemsResult.data || []);
        setRawMaterials(rawResult.data || []);
      }

      if (tabId === 'products') {
        const result = await cachedQuery(
          'directory:finished-products:all',
          () => supabase.from('finished_products').select('*').order('created_at', { ascending: false }),
          { force, ttlMs: 300_000 },
        );
        if (result.error) throw result.error;
        setProducts(result.data || []);
      }

      if (tabId === 'services') {
        const result = await cachedQuery(
          'directory:services:all',
          () => supabase.from('services').select('*').order('created_at', { ascending: false }),
          { force, ttlMs: 300_000 },
        );
        if (result.error) throw result.error;
        setServices(result.data || []);
      }

      if (tabId === 'projects') {
        const [clientsResult, projectsResult] = await Promise.all([
          cachedQuery(
            'directory:clients:organization',
            () => supabase
              .from('clients')
              .select('id, name, identification_number, legal_form, phone, phones, address, addresses')
              .order('name'),
            { force, ttlMs: 60_000 },
          ),
          cachedQuery(
            'directory:projects:all',
            () => supabase.from('projects').select('*').order('name'),
            { force, ttlMs: 60_000 },
          ),
        ]);
        if (clientsResult.error) throw clientsResult.error;
        if (projectsResult.error) throw projectsResult.error;
        setClients(clientsResult.data || []);
        setProjects(projectsResult.data || []);
      }
    } catch (loadError) {
      setError(loadError?.message || 'ცნობარის მონაცემები ვერ ჩაიტვირთა.');
    } finally {
      setLoading(false);
    }
  };

  const loadAll = () => {
    const cachePrefixByTab = {
      items: 'directory:items',
      products: 'directory:finished-products',
      projects: 'directory:projects',
      raw: 'directory:raw-materials',
      services: 'directory:services',
    };

    invalidateQueryCache(cachePrefixByTab[activeTab]);
    return loadTabData(activeTab, { force: true });
  };

  useEffect(() => {
    void loadTabData(activeTab);
  }, [activeTab]);

  const updateDictionaryGroupFilter = (groupKey, field, value) => {
    setDictionaryGroupFilters((current) => ({
      ...current,
      [groupKey]: {
        ...(current[groupKey] || {}),
        [field]: value,
      },
    }));
  };

  const createModalTitles = {
    items: 'ახალი კოდი',
    raw: 'ნედლეულის დამატება',
    products: 'მზა პროდუქტის დამატება',
    services: 'მომსახურების დამატება',
    projects: 'პროექტის დამატება',
  };

  const canCreateActiveTab = Boolean(createModalTitles[activeTab]);
  const createModalTitle =
    activeTab === 'items' && editingDictionaryItemId
      ? 'კოდის რედაქტირება'
      : activeTab === 'raw' && editingRawMaterialId
        ? 'ნედლეულის რედაქტირება'
        : activeTab === 'projects' && editingProjectId
          ? 'პროექტის რედაქტირება'
        : createModalTitles[activeTab] || 'დამატება';

  const openCreateModal = () => {
    projectClientLookupRequestRef.current += 1;
    setError('');
    setMessage('');
    setEditingDictionaryItemId(null);
    setEditingRawMaterialId(null);
    setEditingProjectId(null);
    setProjectClientLookupLoading(false);
    setProjectClientLookupMessage('');
    if (activeTab === 'items') {
      setItemForm(itemInitial);
    }
    if (activeTab === 'raw') {
      setRawForm(rawInitial);
    }
    if (activeTab === 'projects') {
      setProjectForm(projectInitial);
    }
    setIsCreateOpen(true);
  };

  const closeCreateModal = () => {
    projectClientLookupRequestRef.current += 1;
    setError('');
    setEditingDictionaryItemId(null);
    setEditingRawMaterialId(null);
    setEditingProjectId(null);
    setProjectClientLookupLoading(false);
    setProjectClientLookupMessage('');
    setIsCreateOpen(false);
  };

  const selectTab = (tabId) => {
    projectClientLookupRequestRef.current += 1;
    setActiveTab(tabId);
    setError('');
    setEditingDictionaryItemId(null);
    setEditingRawMaterialId(null);
    setEditingProjectId(null);
    setProjectClientLookupLoading(false);
    setProjectClientLookupMessage('');
    setIsCreateOpen(false);
  };

  const openEditDictionaryItem = (item) => {
    setError('');
    setMessage('');
    setEditingDictionaryItemId(item.id);
    setItemForm({
      group_key: item.group_key,
      code: item.code,
      name: item.name,
      description: item.description || '',
    });
    setIsCreateOpen(true);
  };

  const saveDictionaryItem = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');

    const payload = {
      group_key: itemForm.group_key,
      code: itemForm.code.trim(),
      name: itemForm.name.trim(),
      description: itemForm.description.trim() || null,
      is_active: true,
    };

    const { error: saveError } = editingDictionaryItemId
      ? await supabase.from('dictionary_items').update(payload).eq('id', editingDictionaryItemId)
      : await supabase.from('dictionary_items').insert(payload);

    if (saveError) {
      setError(saveError.message);
      return;
    }

    setMessage(editingDictionaryItemId ? 'კოდის ჩანაწერი განახლდა.' : 'კოდის ჩანაწერი დაემატა.');
    setItemForm(itemInitial);
    setEditingDictionaryItemId(null);
    setIsCreateOpen(false);
    loadAll();
  };

  const deleteDictionaryItem = async (item) => {
    setError('');
    setMessage('');
    setDeletingDictionaryItemId(item.id);

    const referenceFilter = [
      `dimension_id.eq.${item.id}`,
      `stone_id.eq.${item.id}`,
      `thickness_id.eq.${item.id}`,
      `color_id.eq.${item.id}`,
      `surface_id.eq.${item.id}`,
      `country_id.eq.${item.id}`,
    ].join(',');

    const { count, error: usageError } = await supabase
      .from('raw_materials')
      .select('id', { count: 'exact', head: true })
      .or(referenceFilter);

    if (usageError) {
      setError(usageError.message);
      setDeletingDictionaryItemId(null);
      return;
    }

    if ((count || 0) > 0) {
      setError('ჩანაწერი გამოყენებულია და ვერ წაიშლება.');
      setDeletingDictionaryItemId(null);
      return;
    }

    const { error: deleteError } = await supabase.from('dictionary_items').update({ is_active: false }).eq('id', item.id);

    if (deleteError) {
      setError(deleteError.message);
      setDeletingDictionaryItemId(null);
      return;
    }

    setMessage('ჩანაწერი წაიშალა.');
    await loadAll();
    setDeletingDictionaryItemId(null);
  };

  const saveService = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');

    const { error: saveError } = await supabase.from('services').insert({
      code: serviceForm.code.trim(),
      name: serviceForm.name.trim(),
      description: serviceForm.description.trim() || null,
      base_price: serviceForm.base_price === '' ? null : Number(serviceForm.base_price),
      calculation_unit: serviceForm.calculation_unit,
    });

    if (saveError) {
      setError(saveError.message);
      return;
    }

    setMessage('მომსახურება დაემატა.');
    setServiceForm(serviceInitial);
    setIsCreateOpen(false);
    loadAll();
  };

  const saveProduct = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');

    const { error: saveError } = await supabase.from('finished_products').insert({
      code: productForm.code.trim(),
      name: productForm.name.trim(),
      unit: productForm.unit,
      base_price: productForm.base_price === '' ? null : Number(productForm.base_price),
      source: 'manual',
    });

    if (saveError) {
      setError(saveError.message);
      return;
    }

    setMessage('მზა პროდუქტი დაემატა.');
    setProductForm(productInitial);
    setIsCreateOpen(false);
    loadAll();
  };

  const saveRawMaterial = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');

    const dimension = itemsById[rawForm.dimension_id];
    const stone = itemsById[rawForm.stone_id];
    const thickness = itemsById[rawForm.thickness_id];
    const color = itemsById[rawForm.color_id];
    const surface = itemsById[rawForm.surface_id];
    const country = itemsById[rawForm.country_id];

    const code = [
      dimension?.code,
      stone?.code,
      thickness?.code,
      color?.code,
      surface?.code,
      rawForm.quality_code,
      country?.code,
    ]
      .filter(Boolean)
      .join('-');

    const payload = {
      code,
      dimension_id: rawForm.dimension_id,
      stone_id: rawForm.stone_id,
      thickness_id: rawForm.thickness_id,
      color_id: rawForm.color_id,
      surface_id: rawForm.surface_id,
      quality_code: rawForm.quality_code,
      country_id: rawForm.country_id,
      comment: rawForm.comment.trim() || null,
    };

    const { error: saveError } = editingRawMaterialId
      ? await supabase.from('raw_materials').update(payload).eq('id', editingRawMaterialId)
      : await supabase.from('raw_materials').insert(payload);

    if (saveError) {
      setError(saveError.message);
      return;
    }

    setMessage(editingRawMaterialId ? `ნედლეული განახლდა: ${code}` : `ნედლეული დაემატა: ${code}`);
    setRawForm(rawInitial);
    setEditingRawMaterialId(null);
    setIsCreateOpen(false);
    loadAll();
  };

  const openEditRawMaterial = (row) => {
    setError('');
    setMessage('');
    setEditingRawMaterialId(row.id);
    setRawForm({
      dimension_id: row.dimension_id || '',
      stone_id: row.stone_id || '',
      thickness_id: row.thickness_id || '',
      color_id: row.color_id || '',
      surface_id: row.surface_id || '',
      quality_code: row.quality_code || '33',
      country_id: row.country_id || '',
      comment: row.comment || '',
    });
    setIsCreateOpen(true);
  };

  const deleteRawMaterial = async (row) => {
    setError('');
    setMessage('');
    setDeletingRawMaterialId(row.id);

    const { error: deleteError } = await supabase.from('raw_materials').delete().eq('id', row.id);

    if (deleteError) {
      setError(deleteError.message);
      setDeletingRawMaterialId(null);
      return;
    }

    setMessage('ნედლეული წაიშალა.');
    await loadAll();
    setDeletingRawMaterialId(null);
  };

  const getClientDisplayName = (client) => composeClientName(client?.name, client?.legal_form) || client?.name || '';

  const applyClientToProjectForm = (client) => {
    setProjectForm((current) => ({
      ...current,
      client_id: client?.id || '',
      client_identification_number:
        cleanIdentificationNumber(client?.identification_number) || current.client_identification_number,
    }));
  };

  const clearProjectClient = (identificationNumber = '') => {
    setProjectForm((current) => ({
      ...current,
      client_id: '',
      client_identification_number: identificationNumber,
    }));
  };

  const lookupProjectClientByIdentification = async (identificationNumber) => {
    const normalizedTin = cleanIdentificationNumber(identificationNumber);
    const lookupRequestId = (projectClientLookupRequestRef.current += 1);
    const isCurrentLookup = () => projectClientLookupRequestRef.current === lookupRequestId;

    setProjectClientLookupMessage('');

    if (normalizedTin.length !== 9 && normalizedTin.length !== 11) {
      setProjectClientLookupLoading(false);
      clearProjectClient(normalizedTin);
      return null;
    }

    const localClient = clients.find(
      (client) => cleanIdentificationNumber(client.identification_number) === normalizedTin,
    );

    if (localClient) {
      setProjectClientLookupLoading(false);
      applyClientToProjectForm(localClient);
      setProjectClientLookupMessage(`${getClientDisplayName(localClient)} მოიძებნა.`);
      return localClient;
    }

    setProjectClientLookupLoading(true);

    const { data, error: lookupError } = await supabase
      .from('clients')
      .select('id, name, identification_number, legal_form')
      .eq('identification_number', normalizedTin)
      .limit(1);

    if (!isCurrentLookup()) return null;

    setProjectClientLookupLoading(false);

    if (lookupError) {
      setProjectClientLookupMessage(lookupError.message);
      clearProjectClient(normalizedTin);
      return null;
    }

    const databaseClient = data?.[0] || null;

    if (!databaseClient) {
      setProjectClientLookupMessage('ორგანიზაცია ამ ს/ნ-ით ვერ მოიძებნა. ჯერ დაამატე კლიენტების გვერდზე.');
      clearProjectClient(normalizedTin);
      return null;
    }

    setClients((current) =>
      current.some((client) => client.id === databaseClient.id)
        ? current
        : [...current, databaseClient].sort((first, second) => first.name.localeCompare(second.name)),
    );
    applyClientToProjectForm(databaseClient);
    setProjectClientLookupMessage(`${getClientDisplayName(databaseClient)} მოიძებნა.`);

    return databaseClient;
  };

  const updateProjectClientIdentificationNumber = (value) => {
    const identificationNumber = cleanIdentificationNumber(value);

    projectClientLookupRequestRef.current += 1;
    setProjectClientLookupLoading(false);
    setProjectClientLookupMessage('');
    clearProjectClient(identificationNumber);

    if (identificationNumber.length === 9 || identificationNumber.length === 11) {
      lookupProjectClientByIdentification(identificationNumber);
    }
  };

  const selectProjectClient = (client) => {
    projectClientLookupRequestRef.current += 1;
    setProjectClientLookupLoading(false);
    setClients((current) =>
      current.some((item) => item.id === client.id)
        ? current.map((item) => (item.id === client.id ? { ...item, ...client } : item))
        : [...current, client].sort((first, second) => first.name.localeCompare(second.name, 'ka')),
    );
    applyClientToProjectForm(client);
    setProjectClientLookupMessage(`${getClientDisplayName(client)} არჩეულია.`);
  };

  const clearProjectClientSelection = () => {
    projectClientLookupRequestRef.current += 1;
    setProjectClientLookupLoading(false);
    setProjectClientLookupMessage('');
    clearProjectClient('');
  };

  const openEditProject = (project) => {
    const client = clientsById[project.client_id];

    projectClientLookupRequestRef.current += 1;
    setError('');
    setMessage('');
    setEditingProjectId(project.id);
    setProjectForm({
      client_id: project.client_id || '',
      client_identification_number: cleanIdentificationNumber(client?.identification_number),
      name: project.name || '',
      start_date: project.start_date || '',
      expected_end_date: project.expected_end_date || '',
    });
    setProjectClientLookupLoading(false);
    setProjectClientLookupMessage(client ? `${getClientDisplayName(client)} არჩეულია.` : '');
    setIsCreateOpen(true);
  };

  const saveProject = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');

    let client = clientsById[projectForm.client_id];

    if (
      !client &&
      (projectForm.client_identification_number.length === 9 ||
        projectForm.client_identification_number.length === 11)
    ) {
      client = await lookupProjectClientByIdentification(projectForm.client_identification_number);
    }

    if (!client) {
      setError('ორგანიზაცია ვერ მოიძებნა. შეიყვანე ცნობარში არსებული ს/ნ.');
      return;
    }

    if (projectForm.expected_end_date < projectForm.start_date) {
      setError('სავარაუდო დასრულების თარიღი პროექტის დასაწყისზე ადრე ვერ იქნება.');
      return;
    }

    const payload = {
      client_id: client.id,
      name: projectForm.name.trim(),
      start_date: projectForm.start_date,
      expected_end_date: projectForm.expected_end_date,
    };

    const { error: saveError } = editingProjectId
      ? await supabase.from('projects').update(payload).eq('id', editingProjectId)
      : await supabase.from('projects').insert(payload);

    if (saveError) {
      setError(saveError.message);
      return;
    }

    setMessage(editingProjectId ? 'პროექტი განახლდა.' : 'პროექტი დაემატა.');
    setProjectForm(projectInitial);
    setEditingProjectId(null);
    setProjectClientLookupMessage('');
    setIsCreateOpen(false);
    await loadAll();
  };

  const deleteProject = async (project) => {
    const confirmed = window.confirm(`წავშალოთ პროექტი „${project.name}“?`);
    if (!confirmed) return;

    setError('');
    setMessage('');
    setDeletingProjectId(project.id);

    const { count, error: usageError } = await supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('project_id', project.id);

    if (usageError) {
      setError(usageError.message);
      setDeletingProjectId(null);
      return;
    }

    if ((count || 0) > 0) {
      setError('პროექტი გამოყენებულია შეკვეთაში და ვერ წაიშლება.');
      setDeletingProjectId(null);
      return;
    }

    const { error: deleteError } = await supabase.from('projects').delete().eq('id', project.id);

    if (deleteError) {
      setError(deleteError.message);
      setDeletingProjectId(null);
      return;
    }

    setMessage('პროექტი წაიშალა.');
    await loadAll();
    setDeletingProjectId(null);
  };

  const renderDictionaryForm = () => (
    <form className="form-grid" onSubmit={saveDictionaryItem}>
      <label className="input-group span-3">
        <span className="input-label">ჯგუფი</span>
        <select
          className="input-field"
          value={itemForm.group_key}
          onChange={(event) => setItemForm((current) => ({ ...current, group_key: event.target.value }))}
        >
          {codeDirectoryGroups.map((group) => (
            <option key={group.value} value={group.value}>
              {group.label}
            </option>
          ))}
        </select>
      </label>

      <label className="input-group">
        <span className="input-label">კოდი</span>
        <input
          className="input-field"
          value={itemForm.code}
          onChange={(event) => setItemForm((current) => ({ ...current, code: event.target.value }))}
          required
        />
      </label>

      <label className="input-group span-2">
        <span className="input-label">დასახელება</span>
        <input
          className="input-field"
          value={itemForm.name}
          onChange={(event) => setItemForm((current) => ({ ...current, name: event.target.value }))}
          required
        />
      </label>

      <label className="input-group span-3">
        <span className="input-label">აღწერა</span>
        <textarea
          className="input-field"
          rows="3"
          value={itemForm.description}
          onChange={(event) => setItemForm((current) => ({ ...current, description: event.target.value }))}
        />
      </label>

      <div className="modal-actions span-3">
        <button className="btn btn-outline" type="button" onClick={closeCreateModal}>
          გაუქმება
        </button>
        <button className="btn btn-primary" type="submit">
          <Plus size={16} />
          {editingDictionaryItemId ? 'შენახვა' : 'დამატება'}
        </button>
      </div>
    </form>
  );

  const renderRawMaterialForm = () => (
    <form className="form-grid" onSubmit={saveRawMaterial}>
      {[
        ['dimension_id', 'განზომილება', 'unit'],
        ['stone_id', 'ქვა', 'stone'],
        ['thickness_id', 'სისქე', 'thickness'],
        ['color_id', 'ფერი', 'color'],
        ['surface_id', 'ზედაპირი', 'surface'],
        ['country_id', 'ქვეყანა', 'country'],
      ].map(([field, label, group]) => (
        <label className="input-group" key={field}>
          <span className="input-label">{label}</span>
          <select
            className="input-field"
            value={rawForm[field]}
            onChange={(event) => setRawForm((current) => ({ ...current, [field]: event.target.value }))}
            required
          >
            <option value="">აირჩიე</option>
            {(groupedItems[group] || []).map((item) => (
              <option key={item.id} value={item.id}>
                {item.code} - {item.name}
              </option>
            ))}
          </select>
        </label>
      ))}

      <label className="input-group">
        <span className="input-label">ხარისხი</span>
        <select
          className="input-field"
          value={rawForm.quality_code}
          onChange={(event) => setRawForm((current) => ({ ...current, quality_code: event.target.value }))}
        >
          {qualityOptions.map((quality) => (
            <option key={quality} value={quality}>
              {quality}
            </option>
          ))}
        </select>
      </label>

      <label className="input-group span-3">
        <span className="input-label">კომენტარი</span>
        <textarea
          className="input-field"
          rows="3"
          value={rawForm.comment}
          onChange={(event) => setRawForm((current) => ({ ...current, comment: event.target.value }))}
        />
      </label>

      <div className="modal-actions span-3">
        <button className="btn btn-outline" type="button" onClick={closeCreateModal}>
          გაუქმება
        </button>
        <button className="btn btn-primary" type="submit">
          <Plus size={16} />
          გენერაცია და დამატება
        </button>
      </div>
    </form>
  );

  const renderProductForm = () => (
    <form className="form-grid" onSubmit={saveProduct}>
      <label className="input-group">
        <span className="input-label">კოდი</span>
        <input
          className="input-field"
          value={productForm.code}
          onChange={(event) => setProductForm((current) => ({ ...current, code: event.target.value }))}
          required
        />
      </label>
      <label className="input-group span-2">
        <span className="input-label">დასახელება</span>
        <input
          className="input-field"
          value={productForm.name}
          onChange={(event) => setProductForm((current) => ({ ...current, name: event.target.value }))}
          required
        />
      </label>
      <label className="input-group">
        <span className="input-label">ზომის ერთეული</span>
        <select
          className="input-field"
          value={productForm.unit}
          onChange={(event) => setProductForm((current) => ({ ...current, unit: event.target.value }))}
        >
          {unitOptions.map((unit) => (
            <option key={unit.value} value={unit.value}>
              {unit.label}
            </option>
          ))}
        </select>
      </label>
      <label className="input-group">
        <span className="input-label">საბაზო ფასი</span>
        <input
          className="input-field"
          type="number"
          min="0"
          step="0.01"
          value={productForm.base_price}
          onChange={(event) => setProductForm((current) => ({ ...current, base_price: event.target.value }))}
        />
      </label>
      <div className="modal-actions span-3">
        <button className="btn btn-outline" type="button" onClick={closeCreateModal}>
          გაუქმება
        </button>
        <button className="btn btn-primary" type="submit">
          <Plus size={16} />
          დამატება
        </button>
      </div>
    </form>
  );

  const renderServiceForm = () => (
    <form className="form-grid" onSubmit={saveService}>
      <label className="input-group">
        <span className="input-label">კოდი</span>
        <input
          className="input-field"
          value={serviceForm.code}
          onChange={(event) => setServiceForm((current) => ({ ...current, code: event.target.value }))}
          required
        />
      </label>
      <label className="input-group span-2">
        <span className="input-label">დასახელება</span>
        <input
          className="input-field"
          value={serviceForm.name}
          onChange={(event) => setServiceForm((current) => ({ ...current, name: event.target.value }))}
          required
        />
      </label>
      <label className="input-group">
        <span className="input-label">დათვლის ერთეული</span>
        <select
          className="input-field"
          value={serviceForm.calculation_unit}
          onChange={(event) => setServiceForm((current) => ({ ...current, calculation_unit: event.target.value }))}
        >
          {unitOptions.map((unit) => (
            <option key={unit.value} value={unit.value}>
              {unit.label}
            </option>
          ))}
        </select>
      </label>
      <label className="input-group">
        <span className="input-label">საბაზო ფასი</span>
        <input
          className="input-field"
          type="number"
          min="0"
          step="0.01"
          value={serviceForm.base_price}
          onChange={(event) => setServiceForm((current) => ({ ...current, base_price: event.target.value }))}
        />
      </label>
      <label className="input-group span-3">
        <span className="input-label">აღწერა</span>
        <textarea
          className="input-field"
          rows="3"
          value={serviceForm.description}
          onChange={(event) => setServiceForm((current) => ({ ...current, description: event.target.value }))}
        />
      </label>
      <div className="modal-actions span-3">
        <button className="btn btn-outline" type="button" onClick={closeCreateModal}>
          გაუქმება
        </button>
        <button className="btn btn-primary" type="submit">
          <Plus size={16} />
          დამატება
        </button>
      </div>
    </form>
  );

  const renderProjectForm = () => {
    const selectedProjectClient = clientsById[projectForm.client_id] || null;

    return (
      <form className="form-grid" onSubmit={saveProject}>
        <OrganizationLookup
          className="span-3"
          clients={clients}
          selectedClient={selectedProjectClient}
          identificationNumber={projectForm.client_identification_number}
          getClientDisplayName={getClientDisplayName}
          onIdentificationChange={updateProjectClientIdentificationNumber}
          onLookupByIdentification={lookupProjectClientByIdentification}
          onSelectClient={selectProjectClient}
          onClearClient={clearProjectClientSelection}
          loading={projectClientLookupLoading}
          message={projectClientLookupMessage}
          identificationPlaceholder="ჩაწერე ორგანიზაციის ს/ნ ან პ/ნ"
        />

        <label className="input-group span-3">
          <span className="input-label">პროექტის სახელი</span>
          <input
            className="input-field"
            value={projectForm.name}
            onChange={(event) => setProjectForm((current) => ({ ...current, name: event.target.value }))}
            required
          />
        </label>

        <label className="input-group">
          <span className="input-label">პროექტის დასაწყისი</span>
          <input
            className="input-field"
            type="date"
            value={projectForm.start_date}
            onChange={(event) => setProjectForm((current) => ({ ...current, start_date: event.target.value }))}
            required
          />
        </label>

        <label className="input-group">
          <span className="input-label">სავარაუდო დასრულება</span>
          <input
            className="input-field"
            type="date"
            min={projectForm.start_date || undefined}
            value={projectForm.expected_end_date}
            onChange={(event) =>
              setProjectForm((current) => ({ ...current, expected_end_date: event.target.value }))
            }
            required
          />
        </label>

        <div className="modal-actions span-3">
          <button className="btn btn-outline" type="button" onClick={closeCreateModal}>
            გაუქმება
          </button>
          <button className="btn btn-primary" type="submit" disabled={projectClientLookupLoading}>
            <Plus size={16} />
            {editingProjectId ? 'შენახვა' : 'დამატება'}
          </button>
        </div>
      </form>
    );
  };

  const renderCreateForm = () => {
    if (activeTab === 'items') return renderDictionaryForm();
    if (activeTab === 'raw') return renderRawMaterialForm();
    if (activeTab === 'products') return renderProductForm();
    if (activeTab === 'services') return renderServiceForm();
    if (activeTab === 'projects') return renderProjectForm();

    return null;
  };

  const renderDictionaryItems = () => (
    <section className="panel">
      <div className="panel-header">
        <h3>კოდები</h3>
        <span className="muted">{codeDirectoryItems.length} ჩანაწერი</span>
      </div>
      <div className="dictionary-groups">
        {codeDirectoryItems.length === 0 ? (
          <EmptyState title="ცნობარი ცარიელია" />
        ) : dictionaryGroupSections.length === 0 ? (
          <EmptyState title="ჩანაწერი ვერ მოიძებნა" />
        ) : (
          dictionaryGroupSections.map((group) => (
            <details className="dictionary-group" key={group.value}>
              <summary className="dictionary-group-summary">
                <span>{group.label}</span>
                <span className="muted">{group.rows.length} ჩანაწერი</span>
              </summary>
              <div className="dictionary-group-filters">
                <input
                  className="table-filter-input"
                  value={group.filters.code || ''}
                  onChange={(event) => updateDictionaryGroupFilter(group.value, 'code', event.target.value)}
                  placeholder="კოდი"
                />
                <input
                  className="table-filter-input"
                  value={group.filters.name || ''}
                  onChange={(event) => updateDictionaryGroupFilter(group.value, 'name', event.target.value)}
                  placeholder="დასახელება"
                />
              </div>
              <div className="table-responsive">
                <table className="modern-table compact-table dictionary-group-table">
                  <colgroup>
                    <col className="dictionary-col-code" />
                    <col className="dictionary-col-name" />
                    <col className="dictionary-col-actions" />
                  </colgroup>
                  <thead>
                    <tr>
                      <th>კოდი</th>
                      <th>დასახელება</th>
                      <th aria-label="მოქმედებები" />
                    </tr>
                  </thead>
                  <tbody>
                    {group.rows.length === 0 ? (
                      <tr>
                        <td colSpan="3" className="table-empty-cell">
                          ჩანაწერი ვერ მოიძებნა
                        </td>
                      </tr>
                    ) : (
                      group.rows.map((item) => (
                        <tr key={item.id}>
                          <td className="font-semibold dictionary-code-cell">{item.code}</td>
                          <td className="dictionary-name-cell" title={item.name}>
                            {item.name}
                          </td>
                          <td>
                            <div className="table-actions">
                              <button
                                className="icon-button"
                                type="button"
                                onClick={() => openEditDictionaryItem(item)}
                                aria-label="რედაქტირება"
                                title="რედაქტირება"
                              >
                                <Pencil size={16} />
                              </button>
                              <button
                                className="icon-button danger-icon"
                                type="button"
                                onClick={() => deleteDictionaryItem(item)}
                                disabled={deletingDictionaryItemId === item.id}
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
              </div>
            </details>
          ))
        )}
      </div>
    </section>
  );

  const renderRawMaterials = () => {
    const enrichedRows = rawMaterials.map((row) => {
      const stone = itemsById[row.stone_id];
      const thickness = itemsById[row.thickness_id];
      const color = itemsById[row.color_id];
      const surface = itemsById[row.surface_id];
      const dimension = itemsById[row.dimension_id];

      const nameParts = [
        stone?.name,
        thickness?.name,
        color?.name,
        surface && surface.code !== '2' ? surface.name : null,
      ].filter(Boolean);

      return {
        ...row,
        name: nameParts.join(' '),
        unit: dimension?.name || '',
      };
    });

    return (
      <RecordsTable
        title="ნედლეულის სია"
        rows={enrichedRows}
        columns={[
          ['code', 'კოდი'],
          ['name', 'დასახელება'],
          ['unit', 'ზომის ერთეული'],
          ['comment', 'კომენტარი'],
        ]}
        renderActions={(row) => (
          <div className="table-actions">
            <button
              className="icon-button"
              type="button"
              onClick={() => openEditRawMaterial(row)}
              aria-label="რედაქტირება"
              title="რედაქტირება"
            >
              <Pencil size={16} />
            </button>
            <button
              className="icon-button danger-icon"
              type="button"
              onClick={() => deleteRawMaterial(row)}
              disabled={deletingRawMaterialId === row.id}
              aria-label="წაშლა"
              title="წაშლა"
            >
              <Trash2 size={16} />
            </button>
          </div>
        )}
      />
    );
  };

  const renderProducts = () => (
    <RecordsTable
      title="მზა პროდუქციის სია"
      rows={products}
      columns={[
        ['code', 'კოდი'],
        ['name', 'დასახელება'],
        ['unit', 'ერთეული', (value) => unitLabels[value] || value],
        ['base_price', 'ფასი', formatMoney],
      ]}
    />
  );

  const renderServices = () => (
    <RecordsTable
      title="მომსახურებების სია"
      rows={services}
      columns={[
        ['code', 'კოდი'],
        ['name', 'დასახელება'],
        ['calculation_unit', 'ერთეული', (value) => unitLabels[value] || value],
        ['base_price', 'ფასი', formatMoney],
      ]}
    />
  );

  const renderProjects = () => {
    const projectRows = projects.map((project) => {
      const client = clientsById[project.client_id];

      return {
        ...project,
        client_identification_number: client?.identification_number || '',
        client_name: getClientDisplayName(client),
      };
    });

    return (
      <RecordsTable
        title="პროექტების სია"
        rows={projectRows}
        columns={[
          ['client_identification_number', 'ს/ნ ან პ/ნ'],
          ['client_name', 'ორგანიზაცია'],
          ['name', 'პროექტი'],
          ['start_date', 'დასაწყისი', formatDate],
          ['expected_end_date', 'სავარაუდო დასრულება', formatDate],
        ]}
        renderActions={(project) => (
          <div className="table-actions">
            <button
              className="icon-button"
              type="button"
              onClick={() => openEditProject(project)}
              aria-label="რედაქტირება"
              title="რედაქტირება"
            >
              <Pencil size={16} />
            </button>
            <button
              className="icon-button danger-icon"
              type="button"
              onClick={() => deleteProject(project)}
              disabled={deletingProjectId === project.id}
              aria-label="წაშლა"
              title="წაშლა"
            >
              <Trash2 size={16} />
            </button>
          </div>
        )}
      />
    );
  };

  return (
    <div className="page-shell animate-fade-in">
      <div className="page-heading">
        <div>
          <h2>ცნობარი</h2>
          <p>კოდები, ნედლეული, მზა პროდუქცია, მომსახურებები და პროექტები.</p>
        </div>
        <div className="action-row dictionary-page-actions">
          {canCreateActiveTab ? (
            <button className="btn btn-primary" type="button" onClick={openCreateModal}>
              <Plus size={16} />
              დამატება
            </button>
          ) : null}
          <button className="btn btn-outline" type="button" onClick={loadAll}>
            <RefreshCw size={16} />
            განახლება
          </button>
        </div>
      </div>

      <div className="tabs">
        {tabs.map((tab) => (
          <button
            className={`tab-button ${activeTab === tab.id ? 'active' : ''}`}
            key={tab.id}
            type="button"
            onClick={() => selectTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error && !isCreateOpen ? <div className="form-error">{error}</div> : null}
      {message ? <div className="form-success">{message}</div> : null}

      {loading ? (
        <section className="panel">
          <EmptyState title="იტვირთება" description="ცნობარის მონაცემები იტვირთება." />
        </section>
      ) : (
        <>
          {activeTab === 'items' ? renderDictionaryItems() : null}
          {activeTab === 'raw' ? renderRawMaterials() : null}
          {activeTab === 'products' ? renderProducts() : null}
          {activeTab === 'services' ? renderServices() : null}
          {activeTab === 'projects' ? renderProjects() : null}
        </>
      )}

      {isCreateOpen
        ? createPortal(
            <div className="modal-backdrop" role="presentation" onMouseDown={closeCreateModal}>
              <section
                className="modal-panel"
                role="dialog"
                aria-modal="true"
                aria-labelledby="dictionary-create-title"
                onMouseDown={(event) => event.stopPropagation()}
              >
                <div className="modal-header">
                  <h3 id="dictionary-create-title">{createModalTitle}</h3>
                  <button className="icon-button" type="button" onClick={closeCreateModal} aria-label="დახურვა">
                    <X size={18} />
                  </button>
                </div>

                <div className="modal-body">
                  {error ? <div className="form-error">{error}</div> : null}
                  {renderCreateForm()}
                </div>
              </section>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
};

const RecordsTable = ({ title, rows, columns, renderActions }) => {
  const [filters, setFilters] = useState({});

  const filteredRows = useMemo(
    () =>
      rows.filter((row) =>
        columns.every(([field, , formatter]) => {
          const value = formatter ? formatter(row[field]) : row[field];

          return matchesTextFilter(value, filters[field]);
        }),
      ),
    [columns, filters, rows],
  );

  const updateFilter = (field, value) => {
    setFilters((current) => ({ ...current, [field]: value }));
  };

  const totalColumns = columns.length + (renderActions ? 1 : 0);

  return (
    <section className="panel">
      <div className="panel-header">
        <h3>{title}</h3>
        <span className="muted">{filteredRows.length} ჩანაწერი</span>
      </div>
      <div className="table-responsive">
        {rows.length === 0 ? (
          <EmptyState />
        ) : (
          <table className="modern-table compact-table">
            <thead>
              <tr>
                {columns.map(([, label]) => (
                  <th key={label}>{label}</th>
                ))}
                {renderActions ? <th aria-label="მოქმედებები" /> : null}
              </tr>
              <tr className="table-filter-row">
                {columns.map(([field, label]) => (
                  <th key={label}>
                    <input
                      className="table-filter-input"
                      value={filters[field] || ''}
                      onChange={(event) => updateFilter(field, event.target.value)}
                      placeholder="ფილტრი"
                    />
                  </th>
                ))}
                {renderActions ? <th /> : null}
              </tr>
            </thead>
            <tbody>
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={totalColumns} className="table-empty-cell">
                    ჩანაწერი ვერ მოიძებნა
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => (
                  <tr key={row.id}>
                    {columns.map(([field, label, formatter]) => (
                      <td key={label}>{formatter ? formatter(row[field]) : row[field] || '-'}</td>
                    ))}
                    {renderActions ? <td>{renderActions(row)}</td> : null}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
};

export default Dictionary;
