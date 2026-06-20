import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import EmptyState from '../components/EmptyState';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { statusLabels } from '../lib/constants';
import { formatMoney } from '../lib/format';
import { matchesSelectFilter, matchesTextFilter } from '../lib/tableFilters';
import { supabase } from '../lib/supabaseClient';
import './DataPages.css';

const REPORTS_CACHE_TTL_MS = 30_000;
const reportsCache = new Map();

const initialStatusFilters = {
  status: '',
  count: '',
};

const initialClientFilters = {
  client: '',
  quantity: '',
  amount: '',
};

function aggregateReportRows(rows, warehouseMode) {
  const grouped = (rows || []).reduce((map, row) => {
    const key = row.client_name || 'უცნობი';
    map[key] = map[key] || { client_name: key, quantity: 0, amount: 0 };
    map[key].quantity += Number(row.quantity || 0);
    if (!warehouseMode) map[key].amount += Number(row.amount || 0);
    return map;
  }, {});

  return Object.values(grouped)
    .sort((a, b) => (warehouseMode ? b.quantity - a.quantity : b.amount - a.amount))
    .slice(0, 10);
}

async function fetchReportsData(warehouseMode) {
  const byClientView = warehouseMode
    ? 'report_warehouse_journal_by_client'
    : 'report_journal_by_client';

  const cacheKey = `kamarahouse:reports-view-missing:${byClientView}`;
  const viewMissing = typeof window !== 'undefined'
    && window.localStorage.getItem(cacheKey) === '1';

  const fallbackTable = warehouseMode ? 'warehouse_order_journal' : 'order_journal';
  const fallbackColumns = warehouseMode
    ? 'client_name, quantity'
    : 'client_name, quantity, amount';

  const journalQuery = viewMissing
    ? supabase.from(fallbackTable).select(fallbackColumns).limit(1000)
    : warehouseMode
      ? supabase
          .from(byClientView)
          .select('client_name, quantity')
          .order('quantity', { ascending: false })
          .limit(10)
      : supabase
          .from(byClientView)
          .select('client_name, quantity, amount')
          .order('amount', { ascending: false })
          .limit(10);

  const [ordersResult, journalResult] = await Promise.all([
    supabase
      .from('orders')
      .select('id, status')
      .order('created_at', { ascending: false }),
    journalQuery,
  ]);

  if (ordersResult.error) throw ordersResult.error;

  let resolvedRows;
  if (viewMissing) {
    if (journalResult.error) throw journalResult.error;
    resolvedRows = aggregateReportRows(journalResult.data, warehouseMode);
  } else if (!journalResult.error) {
    resolvedRows = journalResult.data || [];
  } else {
    try {
      window.localStorage.setItem(cacheKey, '1');
    } catch {
      // localStorage can be unavailable in restricted browser contexts.
    }

    const { data: fallbackRows, error: fallbackError } = await supabase
      .from(fallbackTable)
      .select(fallbackColumns)
      .limit(1000);

    if (fallbackError) throw fallbackError;
    resolvedRows = aggregateReportRows(fallbackRows, warehouseMode);
  }

  return {
    orders: ordersResult.data || [],
    journalRows: resolvedRows,
  };
}

function getReportsData(warehouseMode, { force = false } = {}) {
  const key = warehouseMode ? 'warehouse' : 'standard';
  const cached = reportsCache.get(key) || { data: null, loadedAt: 0, promise: null };

  if (cached.promise) {
    return cached.promise;
  }

  const cacheIsFresh =
    cached.data
    && Date.now() - cached.loadedAt < REPORTS_CACHE_TTL_MS;

  if (!force && cacheIsFresh) {
    return Promise.resolve(cached.data);
  }

  cached.promise = fetchReportsData(warehouseMode)
    .then((data) => {
      cached.data = data;
      cached.loadedAt = Date.now();
      return data;
    })
    .finally(() => {
      cached.promise = null;
    });

  reportsCache.set(key, cached);
  return cached.promise;
}

const Reports = () => {
  const { profile } = useAuth();
  const [orders, setOrders] = useState([]);
  const [journalRows, setJournalRows] = useState([]);
  const [statusFilters, setStatusFilters] = useState(initialStatusFilters);
  const [clientFilters, setClientFilters] = useState(initialClientFilters);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const warehouseMode = profile?.role === 'warehouse_manager';

  const loadReports = useCallback(async ({ force = false } = {}) => {
    setLoading(true);
    setError('');

    try {
      const data = await getReportsData(warehouseMode, { force });
      setOrders(data.orders);
      setJournalRows(data.journalRows);
    } catch (loadError) {
      setError(loadError?.message || 'რეპორტების მონაცემები ვერ ჩაიტვირთა.');
    } finally {
      setLoading(false);
    }
  }, [warehouseMode]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const byStatus = useMemo(
    () =>
      Object.entries(
        orders.reduce((map, order) => {
          map[order.status] = (map[order.status] || 0) + 1;
          return map;
        }, {}),
      ),
    [orders],
  );

  const byClient = useMemo(
    () =>
      journalRows.map((row) => ({
        client: row.client_name || 'უცნობი',
        quantity: Number(row.quantity || 0),
        amount: Number(row.amount || 0),
      })),
    [journalRows],
  );

  const filteredByStatus = useMemo(
    () =>
      byStatus.filter(
        ([status, count]) =>
          matchesSelectFilter(status, statusFilters.status) &&
          matchesTextFilter(count, statusFilters.count),
      ),
    [byStatus, statusFilters],
  );

  const filteredByClient = useMemo(
    () =>
      byClient.filter(
        (row) =>
          matchesTextFilter(row.client, clientFilters.client) &&
          matchesTextFilter(row.quantity.toFixed(3), clientFilters.quantity) &&
          (warehouseMode || matchesTextFilter(formatMoney(row.amount), clientFilters.amount)),
      ),
    [byClient, clientFilters, warehouseMode],
  );

  const updateStatusFilter = (field, value) => {
    setStatusFilters((current) => ({ ...current, [field]: value }));
  };

  const updateClientFilter = (field, value) => {
    setClientFilters((current) => ({ ...current, [field]: value }));
  };

  return (
    <div className="page-shell animate-fade-in">
      <div className="page-heading">
        <div>
          <h2>რეპორტები</h2>
          <p>პირველი რეპორტები საერთო ჟურნალიდან.</p>
        </div>
        <button className="btn btn-outline" type="button" onClick={() => loadReports({ force: true })}>
          <RefreshCw size={16} />
          განახლება
        </button>
      </div>

      {error ? <div className="form-error">{error}</div> : null}

      <div className="two-column">
        <section className="panel">
          <div className="panel-header">
            <h3>შეკვეთები სტატუსებით</h3>
          </div>
          <div className="table-responsive">
            {loading ? (
              <EmptyState title="იტვირთება" />
            ) : byStatus.length === 0 ? (
              <EmptyState title="რეპორტი ცარიელია" />
            ) : (
              <table className="modern-table compact-table">
                <thead>
                  <tr>
                    <th>სტატუსი</th>
                    <th>რაოდენობა</th>
                  </tr>
                  <tr className="table-filter-row">
                    <th>
                      <select
                        className="table-filter-input"
                        value={statusFilters.status}
                        onChange={(event) => updateStatusFilter('status', event.target.value)}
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
                        value={statusFilters.count}
                        onChange={(event) => updateStatusFilter('count', event.target.value)}
                        placeholder="ფილტრი"
                      />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredByStatus.length === 0 ? (
                    <tr>
                      <td colSpan="2" className="table-empty-cell">
                        ჩანაწერი ვერ მოიძებნა
                      </td>
                    </tr>
                  ) : (
                    filteredByStatus.map(([status, count]) => (
                      <tr key={status}>
                        <td>
                          <StatusBadge status={status} /> <span className="muted">{statusLabels[status]}</span>
                        </td>
                        <td className="font-semibold">{count}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <h3>{warehouseMode ? 'კლიენტების რაოდენობრივი რეპორტი' : 'გაყიდვები კლიენტებით'}</h3>
          </div>
          <div className="table-responsive">
            {loading ? (
              <EmptyState title="იტვირთება" />
            ) : byClient.length === 0 ? (
              <EmptyState title="რეპორტი ცარიელია" />
            ) : (
              <table className="modern-table compact-table">
                <thead>
                  <tr>
                    <th>კლიენტი</th>
                    <th>რაოდენობა</th>
                    {!warehouseMode ? <th>თანხა</th> : null}
                  </tr>
                  <tr className="table-filter-row">
                    <th>
                      <input
                        className="table-filter-input"
                        value={clientFilters.client}
                        onChange={(event) => updateClientFilter('client', event.target.value)}
                        placeholder="ფილტრი"
                      />
                    </th>
                    <th>
                      <input
                        className="table-filter-input"
                        value={clientFilters.quantity}
                        onChange={(event) => updateClientFilter('quantity', event.target.value)}
                        placeholder="ფილტრი"
                      />
                    </th>
                    {!warehouseMode ? (
                      <th>
                        <input
                          className="table-filter-input"
                          value={clientFilters.amount}
                          onChange={(event) => updateClientFilter('amount', event.target.value)}
                          placeholder="ფილტრი"
                        />
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  {filteredByClient.length === 0 ? (
                    <tr>
                      <td colSpan={warehouseMode ? 2 : 3} className="table-empty-cell">
                        ჩანაწერი ვერ მოიძებნა
                      </td>
                    </tr>
                  ) : (
                    filteredByClient.map((row) => (
                      <tr key={row.client}>
                        <td>{row.client}</td>
                        <td>{row.quantity.toFixed(3)}</td>
                        {!warehouseMode ? <td>{formatMoney(row.amount)}</td> : null}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};

export default Reports;
