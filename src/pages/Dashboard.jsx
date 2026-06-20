import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock, Package, TrendingUp, Users } from 'lucide-react';
import EmptyState from '../components/EmptyState';
import StatusBadge from '../components/StatusBadge';
import { statusLabels } from '../lib/constants';
import { formatDate, formatMoney } from '../lib/format';
import { matchesSelectFilter, matchesTextFilter } from '../lib/tableFilters';
import { supabase } from '../lib/supabaseClient';
import './Dashboard.css';

const DASHBOARD_CACHE_TTL_MS = 30_000;
const dashboardCache = {
  data: null,
  loadedAt: 0,
  promise: null,
};

async function fetchDashboardData() {
  const viewMissing = typeof window !== 'undefined'
    && window.localStorage.getItem('kamarahouse:dashboard-view-missing') === '1';

  const revenueQuery = viewMissing
    ? supabase.from('order_journal').select('amount').limit(500)
    : supabase.from('dashboard_revenue_summary').select('revenue').maybeSingle();

  const [ordersResult, clientsResult, revenueResult] = await Promise.all([
    supabase
      .from('orders')
      .select('id, order_number, client_identification_number, client_name, client_phone, status, created_at, due_date')
      .order('created_at', { ascending: false })
      .limit(8),
    supabase.from('clients').select('id', { count: 'estimated', head: true }),
    revenueQuery,
  ]);

  if (ordersResult.error) throw ordersResult.error;
  if (clientsResult.error) throw clientsResult.error;

  let resolvedRevenue;
  if (viewMissing) {
    if (revenueResult.error) throw revenueResult.error;
    resolvedRevenue = (revenueResult.data || []).reduce(
      (sum, row) => sum + Number(row.amount || 0),
      0,
    );
  } else if (!revenueResult.error) {
    resolvedRevenue = Number(revenueResult.data?.revenue || 0);
  } else {
    try {
      window.localStorage.setItem('kamarahouse:dashboard-view-missing', '1');
    } catch {
      // localStorage can be unavailable in restricted browser contexts.
    }

    const { data: fallbackRows, error: fallbackError } = await supabase
      .from('order_journal')
      .select('amount')
      .limit(500);

    if (fallbackError) throw fallbackError;
    resolvedRevenue = (fallbackRows || []).reduce(
      (sum, row) => sum + Number(row.amount || 0),
      0,
    );
  }

  const recentOrders = ordersResult.data || [];
  let lineTotals = {};

  if (recentOrders.length > 0) {
    const { data: amountRows, error: amountError } = await supabase
      .from('order_lines')
      .select('order_id, amount')
      .in('order_id', recentOrders.map((order) => order.id));

    if (amountError) throw amountError;

    lineTotals = (amountRows || []).reduce((totals, line) => {
      totals[line.order_id] = (totals[line.order_id] || 0) + Number(line.amount || 0);
      return totals;
    }, {});
  }

  return {
    orders: recentOrders,
    clientCount: clientsResult.count || 0,
    revenue: resolvedRevenue,
    orderTotalsById: lineTotals,
  };
}

function getDashboardData({ force = false } = {}) {
  if (dashboardCache.promise) {
    return dashboardCache.promise;
  }

  const cacheIsFresh =
    dashboardCache.data
    && Date.now() - dashboardCache.loadedAt < DASHBOARD_CACHE_TTL_MS;

  if (!force && cacheIsFresh) {
    return Promise.resolve(dashboardCache.data);
  }

  dashboardCache.promise = fetchDashboardData()
    .then((data) => {
      dashboardCache.data = data;
      dashboardCache.loadedAt = Date.now();
      return data;
    })
    .finally(() => {
      dashboardCache.promise = null;
    });

  return dashboardCache.promise;
}

const initialOrderFilters = {
  order_number: '',
  client_identification_number: '',
  client_name: '',
  client_phone: '',
  status: '',
  created_at: '',
  total_amount: '',
  due_date: '',
};

const Dashboard = () => {
  const navigate = useNavigate();
  const [orders, setOrders] = useState([]);
  const [orderFilters, setOrderFilters] = useState(initialOrderFilters);
  const [orderTotalsById, setOrderTotalsById] = useState({});
  const [clientCount, setClientCount] = useState(0);
  const [revenue, setRevenue] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = useCallback(async ({ force = false } = {}) => {
    setLoading(true);
    setError('');

    try {
      const data = await getDashboardData({ force });
      setOrders(data.orders);
      setOrderTotalsById(data.orderTotalsById);
      setClientCount(data.clientCount);
      setRevenue(data.revenue);
    } catch (loadError) {
      setError(loadError?.message || 'მთავარი დაფის მონაცემები ვერ ჩაიტვირთა.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const stats = useMemo(() => {
    const activeOrders = orders.filter((order) => !['closed', 'cancelled'].includes(order.status)).length;
    const inProduction = orders.filter((order) => order.status === 'in_production').length;
    const pending = orders.filter((order) => order.status === 'pending_approval').length;

    return [
      { title: 'აქტიური შეკვეთები', value: activeOrders, icon: Package, color: 'var(--color-primary)' },
      { title: 'წარმოებაშია', value: inProduction, icon: TrendingUp, color: 'var(--color-warning)' },
      { title: 'კლიენტები', value: clientCount, icon: Users, color: 'var(--color-success)' },
      { title: 'დასამტკიცებელი', value: pending, icon: Clock, color: 'var(--color-danger)' },
      { title: 'ჟურნალის თანხა', value: formatMoney(revenue), icon: TrendingUp, color: 'var(--color-info)' },
    ];
  }, [clientCount, revenue, orders]);

  const filteredOrders = useMemo(
    () =>
      orders.filter(
        (order) => {
          const totalAmountLabel = formatMoney(orderTotalsById[order.id] || 0);

          return (
          matchesTextFilter(order.order_number, orderFilters.order_number) &&
          matchesTextFilter(order.client_identification_number, orderFilters.client_identification_number) &&
          matchesTextFilter(order.client_name, orderFilters.client_name) &&
          matchesTextFilter(order.client_phone, orderFilters.client_phone) &&
          matchesSelectFilter(order.status, orderFilters.status) &&
          matchesTextFilter(formatDate(order.created_at), orderFilters.created_at) &&
          matchesTextFilter(totalAmountLabel, orderFilters.total_amount) &&
          matchesTextFilter(formatDate(order.due_date), orderFilters.due_date)
          );
        },
      ),
    [orderFilters, orderTotalsById, orders],
  );

  const updateOrderFilter = (field, value) => {
    setOrderFilters((current) => ({ ...current, [field]: value }));
  };

  const openOrderInOrdersPage = (order) => {
    navigate('/orders', { state: { openOrderId: order.id } });
  };

  return (
    <div className="dashboard-container animate-fade-in">
      {error ? (
        <div className="form-error">
          <span>{error}</span>
          <button className="btn btn-outline" type="button" onClick={() => loadDashboard({ force: true })}>
            ხელახლა ცდა
          </button>
        </div>
      ) : null}

      <div className="stats-grid">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div key={stat.title} className="stat-card glass-panel">
              <div className="stat-icon" style={{ backgroundColor: `${stat.color}15`, color: stat.color }}>
                <Icon size={24} />
              </div>
              <div className="stat-info">
                <h3 className="stat-value">{stat.value}</h3>
                <p className="stat-title">{stat.title}</p>
              </div>
            </div>
          );
        })}
      </div>

      <div className="recent-orders-section glass-panel">
        <div className="section-header">
          <h2>ბოლო შეკვეთები</h2>
        </div>

        <div className="table-responsive">
          {loading ? (
            <EmptyState title="იტვირთება" />
          ) : orders.length === 0 ? (
            <EmptyState title="შეკვეთები ჯერ არ არის" description="შეკვეთების გვერდიდან შექმენი პირველი ორდერი." />
          ) : (
            <table className="modern-table compact-table dashboard-orders-table">
              <thead>
                <tr>
                  <th>კოდი</th>
                  <th>ს/ნ ან პ/ნ</th>
                  <th>კლიენტი</th>
                  <th>ტელეფონი</th>
                  <th>სტატუსი</th>
                  <th>თარიღი</th>
                  <th>თანხა</th>
                  <th>ვადა</th>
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
                  <th>
                    <input
                      className="table-filter-input"
                      value={orderFilters.client_phone}
                      onChange={(event) => updateOrderFilter('client_phone', event.target.value)}
                      placeholder="ფილტრი"
                    />
                  </th>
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
                      value={orderFilters.total_amount}
                      onChange={(event) => updateOrderFilter('total_amount', event.target.value)}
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
                </tr>
              </thead>
              <tbody>
                {filteredOrders.length === 0 ? (
                  <tr>
                    <td colSpan="8" className="table-empty-cell">
                      ჩანაწერი ვერ მოიძებნა
                    </td>
                  </tr>
                ) : (
                  filteredOrders.map((order) => {
                    const orderTotal = orderTotalsById[order.id] || 0;

                    return (
                      <tr
                        key={order.id}
                        onDoubleClick={() => openOrderInOrdersPage(order)}
                        title="ორჯერ დაჭერა გახსნის შეკვეთას"
                      >
                        <td className="font-medium text-primary">{order.order_number}</td>
                        <td>{order.client_identification_number || '-'}</td>
                        <td>{order.client_name}</td>
                        <td>{order.client_phone || '-'}</td>
                        <td>
                          <StatusBadge status={order.status} />
                        </td>
                        <td>{formatDate(order.created_at)}</td>
                        <td>{formatMoney(orderTotal)}</td>
                        <td>{formatDate(order.due_date) || '-'}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
