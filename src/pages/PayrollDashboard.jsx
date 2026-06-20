import { useEffect, useMemo, useState } from 'react';
import { CalendarPlus, ClipboardList, FileSpreadsheet, RefreshCw, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import EmptyState from '../components/EmptyState';
import PayrollStatusBadge from '../components/PayrollStatusBadge';
import { formatDateTime, formatMoney } from '../lib/format';
import {
  payrollErrorMessage,
  payrollMonthLabel,
  payrollValidationDescription,
  payrollValidationLabel,
  payrollValidationLink,
} from '../lib/payroll';
import { supabase } from '../lib/supabaseClient';
import './DataPages.css';
import './Payroll.css';

const now = new Date();

const PayrollDashboard = () => {
  const navigate = useNavigate();
  const [months, setMonths] = useState([]);
  const [selectedMonthId, setSelectedMonthId] = useState('');
  const [report, setReport] = useState(null);
  const [validation, setValidation] = useState(null);
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [previewModal, setPreviewModal] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const selectedMonth = useMemo(
    () => months.find((item) => item.id === selectedMonthId) || months[0] || null,
    [months, selectedMonthId],
  );

  const loadMonths = async () => {
    setLoading(true);
    setError('');
    const { data, error: loadError } = await supabase
      .from('payroll_month_list')
      .select('*')
      .order('year', { ascending: false })
      .order('month', { ascending: false });

    if (loadError) {
      setError(payrollErrorMessage(loadError));
      setMonths([]);
    } else {
      const rows = data || [];
      setMonths(rows);
      setSelectedMonthId((current) => current || rows[0]?.id || '');
    }
    setLoading(false);
  };

  useEffect(() => {
    loadMonths();
  }, []);

  useEffect(() => {
    if (!selectedMonth?.id) {
      setReport(null);
      setValidation(null);
      return;
    }

    let active = true;
    Promise.all([
      supabase.rpc('get_payroll_month_report', { month_id_input: selectedMonth.id }),
      selectedMonth.status === 'closed'
        ? Promise.resolve({ data: null, error: null })
        : supabase.rpc('validate_payroll_month', { month_id_input: selectedMonth.id }),
    ]).then(([reportResult, validationResult]) => {
      if (!active) return;
      if (reportResult.error || validationResult.error) {
        setError(payrollErrorMessage(reportResult.error || validationResult.error));
        return;
      }
      setReport(reportResult.data);
      setValidation(validationResult.data);
    });

    return () => {
      active = false;
    };
  }, [selectedMonth]);

  const openPreview = async (event) => {
    event.preventDefault();
    setPreviewLoading(true);
    setError('');
    const { data, error: previewError } = await supabase.rpc('preview_payroll_month', {
      year_input: Number(year),
      month_input: Number(month),
    });
    if (previewError) {
      setError(payrollErrorMessage(previewError));
    } else {
      setPreviewModal({ year: Number(year), month: Number(month), data });
    }
    setPreviewLoading(false);
  };

  const confirmCreate = async () => {
    if (!previewModal?.data?.can_create) return;
    setCreating(true);
    setError('');

    const { data, error: createError } = await supabase.rpc('create_payroll_month', {
      year_input: previewModal.year,
      month_input: previewModal.month,
    });

    if (createError) {
      setError(payrollErrorMessage(createError));
      setCreating(false);
      return;
    }

    await loadMonths();
    setCreating(false);
    setPreviewModal(null);
    navigate(`/payroll/months/${data.month_id}`);
  };

  const totals = report?.totals || {};
  const failedChecks = (validation?.checks || []).filter((check) => !check.ok);

  return (
    <div className="page-shell animate-fade-in payroll-page">
      <div className="page-heading">
        <div>
          <h2>სახელფასო Dashboard</h2>
          <p>პერიოდის მდგომარეობა, ჯამები და დახურვის მზადყოფნა.</p>
        </div>
        <button className="btn btn-outline" type="button" onClick={loadMonths}>
          <RefreshCw size={16} />
          განახლება
        </button>
      </div>

      {error ? <div className="form-error">{error}</div> : null}

      <section className="panel payroll-create-panel">
        <div className="panel-header">
          <h3>ახალი თვის შექმნა</h3>
        </div>
        <form className="payroll-inline-form" onSubmit={openPreview}>
          <label className="input-group">
            <span className="input-label">წელი</span>
            <input
              className="input-field"
              type="number"
              min="2000"
              max="2200"
              value={year}
              onChange={(event) => setYear(event.target.value)}
              required
            />
          </label>
          <label className="input-group">
            <span className="input-label">თვე</span>
            <select className="input-field" value={month} onChange={(event) => setMonth(event.target.value)}>
              {Array.from({ length: 12 }, (_, index) => (
                <option key={index + 1} value={index + 1}>
                  {payrollMonthLabel('', index + 1).trim()}
                </option>
              ))}
            </select>
          </label>
          <button className="btn btn-primary" type="submit" disabled={previewLoading}>
            <CalendarPlus size={16} />
            {previewLoading ? 'მუშავდება...' : 'შემოწმება და შექმნა'}
          </button>
        </form>
      </section>

      {loading ? (
        <section className="panel">
          <EmptyState title="იტვირთება" />
        </section>
      ) : months.length === 0 ? (
        <section className="panel">
          <EmptyState title="სახელფასო თვე ჯერ არ არის" description="შექმენი პირველი პერიოდი ზემოთ მოცემული ფორმით." />
        </section>
      ) : (
        <>
          <div className="payroll-period-bar">
            <label className="input-group">
              <span className="input-label">პერიოდი</span>
              <select
                className="input-field"
                value={selectedMonth?.id || ''}
                onChange={(event) => setSelectedMonthId(event.target.value)}
              >
                {months.map((item) => (
                  <option key={item.id} value={item.id}>
                    {payrollMonthLabel(item.year, item.month)}
                  </option>
                ))}
              </select>
            </label>
            <PayrollStatusBadge status={selectedMonth?.status} />
            <div className="action-row">
              <button
                className="btn btn-primary"
                type="button"
                onClick={() => navigate(`/payroll/months/${selectedMonth.id}`)}
              >
                <FileSpreadsheet size={16} />
                რეპორტი
              </button>
              <button className="btn btn-outline" type="button" onClick={() => navigate('/payroll/journal')}>
                <ClipboardList size={16} />
                ჟურნალი
              </button>
            </div>
          </div>

          <div className="payroll-kpi-grid">
            {[
              ['თანამშრომლები', totals.employees ?? selectedMonth.employee_count ?? 0],
              ['გამომუშავება', formatMoney(totals.earned_amount)],
              ['ფიქსირებული', formatMoney(totals.fixed_amount)],
              ['ბონუსი', formatMoney(totals.bonus)],
              ['კვება', formatMoney(totals.meal_net)],
              ['დაზღვევა', formatMoney(totals.insurance_net)],
              ['ხელზე ასაღები', formatMoney(totals.net_cash)],
            ].map(([label, value]) => (
              <div className="payroll-kpi-card" key={label}>
                <span>{label}</span>
                <strong>{value}</strong>
              </div>
            ))}
          </div>

          <div className="two-column">
            <section className="panel">
              <div className="panel-header">
                <h3>დახურვის მზადყოფნა</h3>
              </div>
              {selectedMonth.status === 'closed' ? (
                <div className="form-success">თვე დახურულია. ნაჩვენებია Version {selectedMonth.version} snapshot.</div>
              ) : failedChecks.length === 0 ? (
                <div className="form-success">ყველა სავალდებულო შემოწმება გავლილია.</div>
              ) : (
                <div className="payroll-issue-list">
                  {failedChecks.map((check) => {
                    const link = payrollValidationLink(check.code, selectedMonth);
                    return (
                      <div className="payroll-issue-card" key={check.code}>
                        <div className="payroll-issue-text">
                          <strong>{payrollValidationLabel(check.code)}</strong>
                          <span>{payrollValidationDescription(check.code)}</span>
                          {check.count ? <span className="muted">დაფიქსირდა {check.count}</span> : null}
                        </div>
                        {link ? (
                          <button className="btn btn-outline" type="button" onClick={() => navigate(link)}>
                            გადასვლა
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="panel">
              <div className="panel-header">
                <h3>პერიოდის ინფორმაცია</h3>
              </div>
              <dl className="payroll-definition-list">
                <div><dt>პერიოდი</dt><dd>{payrollMonthLabel(selectedMonth.year, selectedMonth.month)}</dd></div>
                <div><dt>სტატუსი</dt><dd><PayrollStatusBadge status={selectedMonth.status} /></dd></div>
                <div><dt>ვერსია</dt><dd>{selectedMonth.version}</dd></div>
                <div><dt>დახურა</dt><dd>{selectedMonth.closed_by_name || '-'}</dd></div>
                <div><dt>დახურვის დრო</dt><dd>{formatDateTime(selectedMonth.closed_at)}</dd></div>
              </dl>
            </section>
          </div>
        </>
      )}

      {previewModal ? (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => !creating && setPreviewModal(null)}>
          <section
            className="modal-panel payroll-preview-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="preview-modal-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <h3 id="preview-modal-title">
                ახალი თვის preview · {payrollMonthLabel(previewModal.year, previewModal.month)}
              </h3>
              <button className="icon-button" type="button" onClick={() => setPreviewModal(null)} aria-label="დახურვა">
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              {previewModal.data.already_exists ? (
                <div className="form-error">ეს თვე უკვე შექმნილია.</div>
              ) : null}

              {previewModal.data.previous_month && previewModal.data.previous_month.status !== 'closed' ? (
                <div className="form-error">
                  წინა თვე ({payrollMonthLabel(previewModal.data.previous_month.year, previewModal.data.previous_month.month)})
                  ჯერ კიდევ {previewModal.data.previous_month.status} სტატუსშია — შექმნა იბლოკება.
                </div>
              ) : null}

              <div className="payroll-preview-summary">
                <div className="payroll-preview-card">
                  <span>აქტიური</span>
                  <strong>{previewModal.data.totals.active}</strong>
                </div>
                <div className="payroll-preview-card success">
                  <span>ახალი დაქირავება</span>
                  <strong>{previewModal.data.totals.new_hires}</strong>
                </div>
                <div className="payroll-preview-card warning">
                  <span>აღარ აქტიური</span>
                  <strong>{previewModal.data.totals.departed}</strong>
                </div>
                <div className="payroll-preview-card muted">
                  <span>წინა თვე</span>
                  <strong>
                    {previewModal.data.previous_month
                      ? `${previewModal.data.previous_month.status}`
                      : 'პირველი თვე'}
                  </strong>
                </div>
              </div>

              <div className="payroll-preview-sections">
                <details open>
                  <summary>ყველა აქტიური თანამშრომელი ({previewModal.data.totals.active})</summary>
                  <ul className="payroll-preview-list">
                    {previewModal.data.active_employees.map((emp) => (
                      <li key={emp.employee_id}>
                        <span>{emp.full_name}</span>
                        <span className="muted">
                          {emp.is_new_hire ? '— ახალი დაქირავება' : `ფიქს. ${Number(emp.fixed_salary).toFixed(2)} ₾`}
                        </span>
                      </li>
                    ))}
                    {previewModal.data.active_employees.length === 0 ? (
                      <li className="muted">აქტიური თანამშრომელი ვერ მოიძებნა</li>
                    ) : null}
                  </ul>
                </details>

                {previewModal.data.new_hires.length > 0 ? (
                  <details>
                    <summary>ახალი დაქირავებულები ({previewModal.data.new_hires.length})</summary>
                    <ul className="payroll-preview-list">
                      {previewModal.data.new_hires.map((emp) => (
                        <li key={emp.employee_id}>
                          <span>{emp.full_name}</span>
                          <span className="muted">ფიქს./დაზღვევა/კვება — ხელით ან Excel იმპორტით</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}

                {previewModal.data.departed.length > 0 ? (
                  <details>
                    <summary>აღარ აქტიური თანამშრომელი ({previewModal.data.departed.length})</summary>
                    <ul className="payroll-preview-list">
                      {previewModal.data.departed.map((emp) => (
                        <li key={emp.employee_id}>
                          <span>{emp.full_name}</span>
                          <span className="muted">წინა მნიშვნელობები აღარ გადმოვა</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </div>

              <div className="modal-actions">
                <button className="btn btn-outline" type="button" onClick={() => setPreviewModal(null)} disabled={creating}>
                  გაუქმება
                </button>
                <button
                  className="btn btn-primary"
                  type="button"
                  onClick={confirmCreate}
                  disabled={creating || !previewModal.data.can_create}
                >
                  <CalendarPlus size={16} />
                  {creating ? 'იქმნება...' : 'შექმნის დადასტურება'}
                </button>
              </div>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
};

export default PayrollDashboard;
