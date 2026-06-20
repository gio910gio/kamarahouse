import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { supabase } from '../lib/supabaseClient';

const normalizeSearchText = (value) =>
  String(value || '')
    .trim()
    .toLocaleLowerCase('ka-GE');

const OrganizationLookup = ({
  clients,
  selectedClient,
  identificationNumber,
  getClientDisplayName,
  onIdentificationChange,
  onLookupByIdentification,
  onSelectClient,
  onClearClient,
  loading = false,
  message = '',
  onAdd,
  addDisabled = false,
  identificationPlaceholder = 'ჩაწერე ს/ნ ან პ/ნ',
  className = '',
}) => {
  const [nameQuery, setNameQuery] = useState('');
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [remoteSuggestions, setRemoteSuggestions] = useState([]);
  const [nameSearchLoading, setNameSearchLoading] = useState(false);
  const [nameSearchError, setNameSearchError] = useState('');
  const nameSearchRequestRef = useRef(0);
  const nameSearchCacheRef = useRef(new Map());
  const [identificationSuggestions, setIdentificationSuggestions] = useState([]);
  const [identificationSuggestionsOpen, setIdentificationSuggestionsOpen] = useState(false);
  const [identificationSearchLoading, setIdentificationSearchLoading] = useState(false);
  const [identificationSearchError, setIdentificationSearchError] = useState('');
  const identificationSearchRequestRef = useRef(0);
  const identificationSearchCacheRef = useRef(new Map());

  const selectedLabel = selectedClient ? getClientDisplayName(selectedClient) : '';

  useEffect(() => {
    if (selectedClient) {
      setNameQuery(selectedLabel);
      setSuggestionsOpen(false);
      setRemoteSuggestions([]);
      setNameSearchLoading(false);
      setNameSearchError('');
      setIdentificationSuggestions([]);
      setIdentificationSuggestionsOpen(false);
      setIdentificationSearchLoading(false);
      setIdentificationSearchError('');
    }
  }, [selectedClient, selectedLabel]);

  const localSuggestions = useMemo(() => {
    const query = normalizeSearchText(nameQuery);

    if (query.length < 2 || selectedLabel === nameQuery) return [];

    return clients
      .filter((client) => {
        const displayName = getClientDisplayName(client);
        const searchableValue = `${client.identification_number || ''} ${displayName} ${client.name || ''}`;

        return normalizeSearchText(searchableValue).includes(query);
      })
      .sort((first, second) => getClientDisplayName(first).localeCompare(getClientDisplayName(second), 'ka'))
      .slice(0, 10);
  }, [clients, getClientDisplayName, nameQuery, selectedLabel]);

  const suggestions = useMemo(() => {
    const suggestionsById = new Map();

    [...localSuggestions, ...remoteSuggestions].forEach((client) => {
      suggestionsById.set(client.id, client);
    });

    return [...suggestionsById.values()]
      .sort((first, second) => getClientDisplayName(first).localeCompare(getClientDisplayName(second), 'ka'))
      .slice(0, 10);
  }, [getClientDisplayName, localSuggestions, remoteSuggestions]);

  useEffect(() => {
    const query = nameQuery.trim();
    const normalizedQuery = normalizeSearchText(query);
    const requestId = (nameSearchRequestRef.current += 1);

    if (normalizedQuery.length < 2 || selectedLabel === nameQuery) {
      setRemoteSuggestions([]);
      setNameSearchLoading(false);
      setNameSearchError('');
      return undefined;
    }

    const cachedSuggestions = nameSearchCacheRef.current.get(normalizedQuery);

    if (cachedSuggestions) {
      setRemoteSuggestions(cachedSuggestions);
      setNameSearchLoading(false);
      setNameSearchError('');
      return undefined;
    }

    const timer = window.setTimeout(async () => {
      setNameSearchLoading(true);
      setNameSearchError('');

      const safeQuery = query.replace(/[%_]/g, '').trim();

      if (safeQuery.length < 2) {
        setRemoteSuggestions([]);
        setNameSearchLoading(false);
        return;
      }

      const { data, error } = await supabase
        .from('clients')
        .select('id, name, identification_number, legal_form, phone, phones, address, addresses')
        .ilike('name', `%${safeQuery}%`)
        .order('name')
        .limit(10);

      if (nameSearchRequestRef.current !== requestId) return;

      setNameSearchLoading(false);

      if (error) {
        setRemoteSuggestions([]);
        setNameSearchError(error.message);
        return;
      }

      const nextSuggestions = data || [];
      nameSearchCacheRef.current.set(normalizedQuery, nextSuggestions);
      setRemoteSuggestions(nextSuggestions);
    }, 100);

    return () => window.clearTimeout(timer);
  }, [nameQuery, selectedLabel]);

  useEffect(() => {
    const query = String(identificationNumber || '').replace(/\D/g, '');
    const requestId = (identificationSearchRequestRef.current += 1);

    if (query.length < 3 || selectedClient) {
      setIdentificationSuggestions([]);
      setIdentificationSearchLoading(false);
      setIdentificationSearchError('');
      return undefined;
    }

    const localMatches = clients
      .filter((client) => String(client.identification_number || '').startsWith(query))
      .slice(0, 10);
    const cachedSuggestions = identificationSearchCacheRef.current.get(query);

    if (cachedSuggestions) {
      const suggestionsById = new Map([...localMatches, ...cachedSuggestions].map((client) => [client.id, client]));
      setIdentificationSuggestions([...suggestionsById.values()].slice(0, 10));
      setIdentificationSearchLoading(false);
      setIdentificationSearchError('');
      return undefined;
    }

    setIdentificationSuggestions(localMatches);

    const timer = window.setTimeout(async () => {
      setIdentificationSearchLoading(true);
      setIdentificationSearchError('');

      const { data, error } = await supabase
        .from('clients')
        .select('id, name, identification_number, legal_form, phone, phones, address, addresses')
        .like('identification_number', `${query}%`)
        .order('identification_number')
        .limit(10);

      if (identificationSearchRequestRef.current !== requestId) return;

      setIdentificationSearchLoading(false);

      if (error) {
        setIdentificationSearchError(error.message);
        return;
      }

      const remoteMatches = data || [];
      const suggestionsById = new Map([...localMatches, ...remoteMatches].map((client) => [client.id, client]));

      identificationSearchCacheRef.current.set(query, remoteMatches);
      setIdentificationSuggestions([...suggestionsById.values()].slice(0, 10));
    }, 100);

    return () => window.clearTimeout(timer);
  }, [clients, identificationNumber, selectedClient]);

  const updateIdentificationNumber = (value) => {
    nameSearchRequestRef.current += 1;
    setNameQuery('');
    setSuggestionsOpen(false);
    setRemoteSuggestions([]);
    setNameSearchLoading(false);
    setNameSearchError('');
    setIdentificationSuggestionsOpen(true);
    setIdentificationSearchError('');
    onIdentificationChange(value);
  };

  const updateNameQuery = (value) => {
    setNameQuery(value);
    setSuggestionsOpen(true);
    setNameSearchError('');

    if (selectedClient && value !== selectedLabel) {
      onClearClient();
    }
  };

  const selectClient = (client) => {
    setNameQuery(getClientDisplayName(client));
    setSuggestionsOpen(false);
    setRemoteSuggestions([]);
    setNameSearchLoading(false);
    setNameSearchError('');
    setIdentificationSuggestions([]);
    setIdentificationSuggestionsOpen(false);
    setIdentificationSearchLoading(false);
    setIdentificationSearchError('');
    onSelectClient(client);
  };

  const renderSuggestions = (items, searching, emptyMessage) => (
    <div className="organization-suggestions" role="listbox" aria-label="ორგანიზაციების ჩამონათვალი">
      {items.length > 0 ? (
        items.map((client) => (
          <button
            className="organization-suggestion"
            type="button"
            role="option"
            key={client.id}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => selectClient(client)}
          >
            <span className="organization-suggestion-tin">{client.identification_number || '-'}</span>
            <span aria-hidden="true">-</span>
            <span>{getClientDisplayName(client)}</span>
          </button>
        ))
      ) : searching ? (
        <div className="organization-suggestion-empty">ორგანიზაციები იძებნება...</div>
      ) : (
        <div className="organization-suggestion-empty">{emptyMessage}</div>
      )}
    </div>
  );

  return (
    <div className={`input-group organization-lookup ${className}`.trim()}>
      <div className="section-title-row">
        <span className="input-label">ს/ნ ან პ/ნ</span>
      </div>

      <div className="organization-identification-search">
        <div className="input-with-action">
          <input
            className="input-field"
            value={identificationNumber}
            onChange={(event) => updateIdentificationNumber(event.target.value)}
            onFocus={() => {
              if (!selectedClient && String(identificationNumber || '').length >= 3) {
                setIdentificationSuggestionsOpen(true);
              }
            }}
            onBlur={(event) => {
              setIdentificationSuggestionsOpen(false);
              const value = event.target.value.replace(/\D/g, '');

              if (value.length === 9 || value.length === 11) {
                onLookupByIdentification(value);
              }
            }}
            inputMode="numeric"
            placeholder={identificationPlaceholder}
            required
          />

          {onAdd ? (
            <button
              className="icon-button input-action-button"
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={onAdd}
              disabled={addDisabled}
              aria-label="ორგანიზაციის დამატება"
              title="ორგანიზაციის დამატება"
            >
              <Plus size={16} />
            </button>
          ) : null}

          <button
            className="icon-button input-action-button"
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onLookupByIdentification(identificationNumber)}
            disabled={loading}
            aria-label="ორგანიზაციის მოძებნა"
            title="ორგანიზაციის მოძებნა"
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>

        {identificationSuggestionsOpen && String(identificationNumber || '').length >= 3
          ? renderSuggestions(
              identificationSuggestions,
              identificationSearchLoading,
              'შესაბამისი ს/ნ ვერ მოიძებნა',
            )
          : null}
      </div>

      <div className="organization-name-search">
        <span className="input-label">დასახელება</span>
        <input
          className="input-field"
          value={nameQuery}
          onChange={(event) => updateNameQuery(event.target.value)}
          onFocus={() => {
            if (!selectedClient && nameQuery.trim().length >= 2) {
              setSuggestionsOpen(true);
            }
          }}
          onBlur={() => setSuggestionsOpen(false)}
          placeholder="ჩაწერე დასახელების მინიმუმ 2 ასო"
          autoComplete="off"
          required
        />

        {suggestionsOpen && nameQuery.trim().length >= 2 ? (
          renderSuggestions(suggestions, nameSearchLoading, 'შესაბამისი ორგანიზაცია ვერ მოიძებნა')
        ) : null}
      </div>

      {identificationSearchError ? <span className="field-hint form-error">{identificationSearchError}</span> : null}
      {nameSearchError ? <span className="field-hint form-error">{nameSearchError}</span> : null}
      {message ? <span className="field-hint">{message}</span> : null}
    </div>
  );
};

export default OrganizationLookup;
