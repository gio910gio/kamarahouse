import { useEffect, useMemo, useState } from 'react';
import EmptyState from '../components/EmptyState';
import { useAuth } from '../context/AuthContext';
import { formatMoney, formatQuantity } from '../lib/format';
import { payrollErrorMessage, payrollMonthLabel } from '../lib/payroll';
import { supabase } from '../lib/supabaseClient';
import './DataPages.css';
import './Payroll.css';

const MyPayroll = () => {
  const { user } = useAuth();
  const [months, setMonths] = useState([]);
  const [monthId, setMonthId] = useState('');
  const [report, setReport] = useState(null);
  const [journal, setJournal] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const selectedMonth = useMemo(() => months.find((month) => month.id === monthId) || null, [monthId, months]);

  useEffect(() => {
    const loadMonths = async () => {
      const { data, error: loadError } = await supabase
        .from('payroll_months')
        .select('id,year,month,status,version,closed_at')
        .eq('status', 'closed')
        .order('year', { ascending: false })
        .order('month', { ascending: false });
      if (loadError) setError(payrollErrorMessage(loadError));
      else {
        setMonths(data || []);
        setMonthId(data?.[0]?.id || '');
      }
      setLoading(false);
    };
    loadMonths();
  }, []);

  useEffect(() => {
    if (!selectedMonth || !user?.id) return;
    const start = `${selectedMonth.year}-${String(selectedMonth.month).padStart(2, '0')}-01`;
    const end = new Date(selectedMonth.year, selectedMonth.month, 0).toLocaleDateString('en-CA');
    Promise.all([
      supabase.rpc('get_payroll_month_report', { month_id_input: selectedMonth.id }),
      supabase
        .from('payroll_journal_view')
        .select('*')
        .eq('employee_id', user.id)
        .gte('work_date', start)
        .lte('work_date', end)
        .order('work_date'),
    ]).then(([reportResult, journalResult]) => {
      if (reportResult.error || journalResult.error) {
        setError(payrollErrorMessage(reportResult.error || journalResult.error));
        return;
      }
      setReport(reportResult.data);
      setJournal(journalResult.data || []);
    });
  }, [selectedMonth, user?.id]);

  const line = report?.lines?.[0] || null;

  return (
    <div className="page-shell animate-fade-in payroll-page">
      <div className="page-heading">
        <div><h2>ჩემი ხელფასი</h2><p>მხოლოდ შენი დახურული თვეების სრული დეტალი.</p></div>
        <label className="input-group payroll-month-picker">
          <span className="input-label">დახურული პერიოდი</span>
          <select className="input-field" value={monthId} onChange={(event) => setMonthId(event.target.value)}>
            {months.map((month) => <option key={month.id} value={month.id}>{payrollMonthLabel(month.year, month.month)}</option>)}
          </select>
        </label>
      </div>
      {error ? <div className="form-error">{error}</div> : null}
      {loading ? <section className="panel"><EmptyState title="იტვირთება" /></section> : null}
      {!loading && months.length === 0 ? <section className="panel"><EmptyState title="დახურული სახელფასო თვე არ არის" /></section> : null}
      {line ? (
        <>
          <div className="payroll-kpi-grid">
            {[
              ['ფიქსირებული', line.fixed_amount],
              ['გამომუშავება', line.earned_amount],
              ['დაზღვევა', line.insurance_net],
              ['კვება', line.meal_net],
              ['ბონუსი', line.bonus],
              ['დარიცხული', line.gross_accrued],
              ['ხელზე ასაღები', line.net_cash],
            ].map(([label, value]) => (
              <div className="payroll-kpi-card" key={label}><span>{label}</span><strong>{formatMoney(value)}</strong></div>
            ))}
          </div>
          <section className="panel">
            <div className="panel-header"><h3>შესრულებული სამუშაოები</h3><span className="muted">{journal.length} ჩანაწერი</span></div>
            <div className="table-responsive">
              <table className="modern-table compact-table">
                <thead><tr><th>თარიღი</th><th>სამუშაო</th><th>რაოდენობა</th><th>ტარიფი</th><th>ინდ. ტარიფი</th><th>თანხა</th><th>შენიშვნა</th></tr></thead>
                <tbody>
                  {journal.length ? journal.map((row) => (
                    <tr key={row.id}>
                      <td>{row.work_date}</td>
                      <td>{row.entry_kind === 'daily' ? row.daily_rate_name : row.work_name}</td>
                      <td>{formatQuantity(row.quantity, row.unit_snapshot)} {row.unit_snapshot}</td>
                      <td>{formatMoney(row.tariff_rate_snapshot)}</td>
                      <td>{formatMoney(row.individual_rate_snapshot)}</td>
                      <td className="font-semibold">{formatMoney(row.amount)}</td>
                      <td>{row.note || '-'}</td>
                    </tr>
                  )) : <tr><td className="table-empty-cell" colSpan="7">ამ თვეში სამუშაო ჩანაწერი არ არის</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
};

export default MyPayroll;
