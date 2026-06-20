import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import EmptyState from '../components/EmptyState';
import PayrollStatusBadge from '../components/PayrollStatusBadge';
import { formatDateTime, formatMoney } from '../lib/format';
import { matchesTextFilter } from '../lib/tableFilters';
import { payrollErrorMessage, payrollMonthLabel } from '../lib/payroll';
import { supabase } from '../lib/supabaseClient';
import './DataPages.css';
import './Payroll.css';

const initialFilters = {
  period: '',
  status: '',
  closed_by: '',
  year: '',
};

const PayrollMonthsList = () => {
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [filters, setFilters] = useState(initialFilters);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadRows = async () => {
    setLoading(true);
    setError('');
    const { data, error: loadError } = await supabase
      .from('payroll_month_list')
      .select('*')
      .order('year', { ascending: false })
      .order('month', { ascending: false });

    if (loadError) setError(payrollErrorMessage(loadError));
    else setRows(data || []);
    setLoading(false);
  };

  useEffect(() => {
    loadRows();
  }, []);

  const filteredRows = useMemo(
    () =>
      rows.filter((row) => {
        const periodLabel = payrollMonthLabel(row.year, row.month);
        return (
          matchesTextFilter(periodLabel, filters.period) &&
          matchesTextFilter(row.status, filters.status) &&
          matchesTextFilter(row.closed_by_name, filters.closed_by) &&
          (!filters.year || String(row.year) === filters.year)
        );
      }),
    [rows, filters],
  );

  const totals = useMemo(
    () =>
      filteredRows.reduce(
        (sum, row) => {
          sum.earned += Number(row.earned_amount || 0);
          sum.net_cash += Number(row.net_cash || 0);
          sum.gross_accrued += Number(row.gross_accrued || 0);
          sum.fixed_amount += Number(row.fixed_amount || 0);
          return sum;
        },
        { earned: 0, net_cash: 0, gross_accrued: 0, fixed_amount: 0 },
      ),
    [filteredRows],
  );

  const yearOptions = useMemo(
    () => Array.from(new Set(rows.map((row) => row.year))).sort((a, b) => b - a),
    [rows],
  );

  const updateFilter = (field, value) => setFilters((current) => ({ ...current, [field]: value }));

  return (
    <div className="page-shell animate-fade-in payroll-page">
      <div className="page-heading">
        <div>
          <h2>თვის რეპორტები</h2>
          <p>ყველა სახელფასო თვის სია სტატუსით, ჯამებითა და ვერსიით.</p>
        </div>
        <button className="btn btn-outline" type="button" onClick={loadRows}>
          <RefreshCw size={16} />
          განახლება
        </button>
      </div>

      {error ? <div className="form-error">{error}</div> : null}

      <section className="panel">
        <div className="panel-header">
          <h3>თვის რეპორტების სია</h3>
          <span className="muted">{filteredRows.length} თვე</span>
        </div>
        <div className="table-responsive">
          {loading ? (
            <EmptyState title="იტვირთება" />
          ) : rows.length === 0 ? (
            <EmptyState
              title="სახელფასო თვე ჯერ არ არის"
              description="შექმენი პირველი თვე სახელფასო Dashboard-დან."
            />
          ) : (
            <table className="modern-table compact-table payroll-months-table">
              <thead>
                <tr>
                  <th>პერიოდი</th>
                  <th>სტატუსი</th>
                  <th>თანამშრომლები</th>
                  <th>ფიქს. დარიცხული</th>
                  <th>გამომუშავება</th>
                  <th>დარიცხული</th>
                  <th>ხელზე ასაღები</th>
                  <th>ვერსია</th>
                  <th>დახურა</th>
                  <th>დახურვის დრო</th>
                  <th />
                </tr>
                <tr className="table-filter-row">
                  <th>
                    <input
                      className="table-filter-input"
                      value={filters.period}
                      onChange={(event) => updateFilter('period', event.target.value)}
                      placeholder="თვე / წელი"
                    />
                  </th>
                  <th>
                    <select
                      className="table-filter-input"
                      value={filters.status}
                      onChange={(event) => updateFilter('status', event.target.value)}
                    >
                      <option value="">ყველა</option>
                      <option value="draft">draft</option>
                      <option value="closed">closed</option>
                      <option value="reopen_requested">reopen_requested</option>
                      <option value="reopened">reopened</option>
                    </select>
                  </th>
                  <th colSpan="5">
                    <select
                      className="table-filter-input"
                      value={filters.year}
                      onChange={(event) => updateFilter('year', event.target.value)}
                    >
                      <option value="">ყველა წელი</option>
                      {yearOptions.map((year) => (
                        <option key={year} value={year}>
                          {year}
                        </option>
                      ))}
                    </select>
                  </th>
                  <th />
                  <th>
                    <input
                      className="table-filter-input"
                      value={filters.closed_by}
                      onChange={(event) => updateFilter('closed_by', event.target.value)}
                      placeholder="დახურა"
                    />
                  </th>
                  <th colSpan="2" />
                </tr>
              </thead>
              <tbody>
                {filteredRows.length === 0 ? (
                  <tr>
                    <td className="table-empty-cell" colSpan="11">
                      ფილტრის შესაბამისი ჩანაწერი ვერ მოიძებნა
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row) => (
                    <tr key={row.id}>
                      <td className="font-semibold">{payrollMonthLabel(row.year, row.month)}</td>
                      <td><PayrollStatusBadge status={row.status} /></td>
                      <td>{row.employee_count}</td>
                      <td>{formatMoney(row.fixed_amount)}</td>
                      <td>{formatMoney(row.earned_amount)}</td>
                      <td>{formatMoney(row.gross_accrued)}</td>
                      <td className="font-semibold">{formatMoney(row.net_cash)}</td>
                      <td>{row.version > 0 ? `V${row.version}` : '-'}</td>
                      <td>{row.closed_by_name || '-'}</td>
                      <td>{formatDateTime(row.closed_at)}</td>
                      <td>
                        <button
                          className="icon-button"
                          type="button"
                          title="რეპორტი"
                          onClick={() => navigate(`/payroll/months/${row.id}`)}
                        >
                          <ExternalLink size={16} />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
                {filteredRows.length > 0 ? (
                  <tr className="payroll-total-row">
                    <td colSpan="3">ჯამი</td>
                    <td>{formatMoney(totals.fixed_amount)}</td>
                    <td>{formatMoney(totals.earned)}</td>
                    <td>{formatMoney(totals.gross_accrued)}</td>
                    <td>{formatMoney(totals.net_cash)}</td>
                    <td colSpan="4" />
                  </tr>
                ) : null}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
};

export default PayrollMonthsList;
