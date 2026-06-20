import { useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import EmptyState from '../components/EmptyState';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { statusLabels, unitLabels } from '../lib/constants';
import { formatDateTime, formatMoney, formatQuantity } from '../lib/format';
import { formatOrderLineName } from '../lib/orderLineName';
import { cachedQuery, invalidateQueryCache } from '../lib/queryCache';
import { matchesSelectFilter, matchesTextFilter } from '../lib/tableFilters';
import { supabase } from '../lib/supabaseClient';
import './DataPages.css';

const initialJournalFilters = {
  order_number: '',
  status: '',
  client_name: '',
  product_code: '',
  item_name: '',
  quantity: '',
  unit_price: '',
  amount: '',
  created_at: '',
};

const Journal = () => {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [filters, setFilters] = useState(initialJournalFilters);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const warehouseMode = profile?.role === 'warehouse_manager';

  const loadRows = async ({ force = false } = {}) => {
    setLoading(true);
    setError('');

    const tableName = warehouseMode ? 'warehouse_order_journal' : 'order_journal';
    const cacheKey = `journal:${tableName}:${statusFilter || 'all'}`;

    const { data, error: loadError } = await cachedQuery(
      cacheKey,
      () => {
        let request = supabase
          .from(tableName)
          .select('*')
          .order('created_at', { ascending: false })
          .limit(250);

        if (statusFilter) {
          request = request.eq('status', statusFilter);
        }

        return request;
      },
      { force, ttlMs: 20_000 },
    );

    if (loadError) {
      setError(loadError.message);
      setRows([]);
    } else {
      setRows(data || []);
    }

    setLoading(false);
  };

  useEffect(() => {
    void loadRows();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [warehouseMode]);

  const statuses = useMemo(() => [...new Set(rows.map((row) => row.status).filter(Boolean))], [rows]);

  const filteredRows = useMemo(
    () =>
      rows.filter((row) => {
        const quantity = `${formatQuantity(row.quantity, row.unit)} ${unitLabels[row.unit] || row.unit || ''}`;
        const itemName = formatOrderLineName(row.item_name);

        return (
          matchesTextFilter(row.order_number, filters.order_number) &&
          matchesSelectFilter(row.status, filters.status) &&
          matchesTextFilter(row.client_name, filters.client_name) &&
          matchesTextFilter(row.product_code, filters.product_code) &&
          matchesTextFilter(itemName, filters.item_name) &&
          matchesTextFilter(quantity, filters.quantity) &&
          (warehouseMode || matchesTextFilter(formatMoney(row.unit_price), filters.unit_price)) &&
          (warehouseMode || matchesTextFilter(formatMoney(row.amount), filters.amount)) &&
          matchesTextFilter(formatDateTime(row.created_at), filters.created_at)
        );
      }),
    [filters, rows, warehouseMode],
  );

  const updateFilter = (field, value) => {
    setFilters((current) => ({ ...current, [field]: value }));
  };

  const openOrder = (row) => {
    if (!row.order_id) {
      setError('შეკვეთის იდენტიფიკატორი ვერ მოიძებნა. განაახლე ჟურნალი და სცადე ხელახლა.');
      return;
    }

    navigate('/orders', { state: { openOrderId: row.order_id } });
  };

  return (
    <div className="page-shell animate-fade-in">
      <div className="page-heading">
        <div>
          <h2>საერთო ჟურნალი</h2>
          <p>შეკვეთების ხაზობრივი ჟურნალი რეპორტებისთვის.</p>
        </div>
        <div className="action-row">
          <select className="input-field" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
            <option value="">ყველა სტატუსი</option>
            {statuses.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
          <button
            className="btn btn-outline"
            type="button"
            onClick={() => {
              invalidateQueryCache('journal');
              void loadRows({ force: true });
            }}
          >
            <RefreshCw size={16} />
            განახლება
          </button>
        </div>
      </div>

      {error ? <div className="form-error">{error}</div> : null}

      <section className="panel">
        <div className="panel-header">
          <h3>{warehouseMode ? 'საწყობის ჟურნალი' : 'ფინანსური ჟურნალი'}</h3>
          <span className="muted">{filteredRows.length} ხაზი</span>
        </div>
        <div className="table-responsive">
          {loading ? (
            <EmptyState title="იტვირთება" />
          ) : rows.length === 0 ? (
            <EmptyState title="ჟურნალი ცარიელია" />
          ) : (
            <table className="modern-table compact-table journal-table">
              <thead>
                <tr>
                  <th>შეკვეთა</th>
                  <th>სტატუსი</th>
                  <th>კლიენტი</th>
                  <th>კოდი</th>
                  <th>დასახელება</th>
                  <th>რაოდენობა</th>
                  {!warehouseMode ? <th>ერთეულის ფასი</th> : null}
                  {!warehouseMode ? <th>თანხა</th> : null}
                  <th>შექმნა</th>
                </tr>
                <tr className="table-filter-row">
                  <th>
                    <input
                      className="table-filter-input journal-filter-compact"
                      value={filters.order_number}
                      onChange={(event) => updateFilter('order_number', event.target.value)}
                      placeholder="ფილტრი"
                    />
                  </th>
                  <th>
                    <select
                      className="table-filter-input journal-filter-compact"
                      value={filters.status}
                      onChange={(event) => updateFilter('status', event.target.value)}
                    >
                      <option value="">ყველა</option>
                      {Object.entries(statusLabels).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </th>
                  <th>
                    <input
                      className="table-filter-input"
                      value={filters.client_name}
                      onChange={(event) => updateFilter('client_name', event.target.value)}
                      placeholder="ფილტრი"
                    />
                  </th>
                  <th>
                    <input
                      className="table-filter-input"
                      value={filters.product_code}
                      onChange={(event) => updateFilter('product_code', event.target.value)}
                      placeholder="ფილტრი"
                    />
                  </th>
                  <th>
                    <input
                      className="table-filter-input"
                      value={filters.item_name}
                      onChange={(event) => updateFilter('item_name', event.target.value)}
                      placeholder="ფილტრი"
                    />
                  </th>
                  <th>
                    <input
                      className="table-filter-input journal-filter-number"
                      value={filters.quantity}
                      onChange={(event) => updateFilter('quantity', event.target.value)}
                      placeholder="ფილტრი"
                    />
                  </th>
                  {!warehouseMode ? (
                    <th>
                      <input
                        className="table-filter-input journal-filter-number"
                        value={filters.unit_price}
                        onChange={(event) => updateFilter('unit_price', event.target.value)}
                        placeholder="ფილტრი"
                      />
                    </th>
                  ) : null}
                  {!warehouseMode ? (
                    <th>
                      <input
                        className="table-filter-input journal-filter-number"
                        value={filters.amount}
                        onChange={(event) => updateFilter('amount', event.target.value)}
                        placeholder="ფილტრი"
                      />
                    </th>
                  ) : null}
                  <th>
                    <input
                      className="table-filter-input"
                      value={filters.created_at}
                      onChange={(event) => updateFilter('created_at', event.target.value)}
                      placeholder="ფილტრი"
                    />
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={warehouseMode ? 7 : 9} className="table-empty-cell">
                      ჩანაწერი ვერ მოიძებნა
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row, index) => (
                    <tr
                      className="interactive-table-row"
                      key={`${row.order_number}-${row.product_code}-${index}`}
                      onDoubleClick={() => openOrder(row)}
                      title="ორჯერ დააჭირე შეკვეთის გასახსნელად"
                    >
                      <td className="font-semibold">{row.order_number}</td>
                      <td>
                        <StatusBadge status={row.status} />
                      </td>
                      <td>{row.client_name}</td>
                      <td>{row.product_code}</td>
                      <td>{formatOrderLineName(row.item_name)}</td>
                      <td>
                        {formatQuantity(row.quantity, row.unit)} {unitLabels[row.unit] || row.unit}
                      </td>
                      {!warehouseMode ? <td>{formatMoney(row.unit_price)}</td> : null}
                      {!warehouseMode ? <td>{formatMoney(row.amount)}</td> : null}
                      <td>{formatDateTime(row.created_at)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
};

export default Journal;
