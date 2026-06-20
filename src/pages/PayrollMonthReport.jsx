import { useEffect, useMemo, useState } from 'react';
import { Download, FileText, LockKeyhole, RefreshCw, RotateCcw, Upload, X } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import EmptyState from '../components/EmptyState';
import PayrollStatusBadge from '../components/PayrollStatusBadge';
import { useAuth } from '../context/AuthContext';
import { formatMoney } from '../lib/format';
import {
  createIdempotencyKey,
  diffSnapshots,
  exportPayrollExcel,
  openPayrollPdf,
  parsePayrollWorkbook,
  payrollErrorMessage,
  payrollMonthLabel,
} from '../lib/payroll';
import { supabase } from '../lib/supabaseClient';
import './DataPages.css';
import './Payroll.css';

const editableFields = ['fixed_salary_base', 'insurance_net', 'meal_net', 'bonus', 'note'];

const PayrollMonthReport = () => {
  const { monthId } = useParams();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const [report, setReport] = useState(null);
  const [lines, setLines] = useState([]);
  const [validation, setValidation] = useState(null);
  const [reopenRequests, setReopenRequests] = useState([]);
  const [versions, setVersions] = useState([]);
  const [selectedVersionId, setSelectedVersionId] = useState('');
  const [importPreview, setImportPreview] = useState(null);
  const [versionDiff, setVersionDiff] = useState(null);
  const [diffSelector, setDiffSelector] = useState(null);
  const [reopenModal, setReopenModal] = useState(null);
  const [reopenSubmitting, setReopenSubmitting] = useState(false);
  const [reopenJournalOptions, setReopenJournalOptions] = useState([]);
  const [importing, setImporting] = useState(false);
  const [closing, setClosing] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const month = report?.month;
  const editable = ['draft', 'reopened'].includes(month?.status);
  const activeReopenRequest = useMemo(
    () => reopenRequests.find((request) => request.status === 'approved' || request.status === 'pending') || null,
    [reopenRequests],
  );

  const loadReport = async () => {
    setLoading(true);
    setError('');

    const [reportResult, requestsResult, versionsResult] = await Promise.all([
      supabase.rpc('get_payroll_month_report', { month_id_input: monthId }),
      supabase
        .from('payroll_reopen_requests')
        .select('*, requester:profiles!payroll_reopen_requests_requester_id_fkey(full_name), approver:profiles!payroll_reopen_requests_approver_id_fkey(full_name)')
        .eq('payroll_month_id', monthId)
        .order('created_at', { ascending: false }),
      supabase
        .from('payroll_report_versions')
        .select('id, version_number, totals, closed_at, closed_by, reopen_request_id, closer:profiles!payroll_report_versions_closed_by_fkey(full_name)')
        .eq('payroll_month_id', monthId)
        .order('version_number', { ascending: false }),
    ]);

    if (reportResult.error || requestsResult.error || versionsResult.error) {
      setError(payrollErrorMessage(reportResult.error || requestsResult.error || versionsResult.error));
      setReport(null);
      setLines([]);
    } else {
      setReport(reportResult.data);
      setLines(reportResult.data?.lines || []);
      setReopenRequests(requestsResult.data || []);
      setVersions(versionsResult.data || []);
      setSelectedVersionId(reportResult.data?.report_version_id || '');

      if (reportResult.data?.month?.status !== 'closed') {
        const validationResult = await supabase.rpc('validate_payroll_month', { month_id_input: monthId });
        if (validationResult.error) setError(payrollErrorMessage(validationResult.error));
        else setValidation(validationResult.data);
      } else {
        setValidation(reportResult.data?.validation || null);
      }
    }

    setLoading(false);
  };

  const loadVersion = async (versionId) => {
    if (!versionId || versionId === report?.report_version_id) return;
    setLoading(true);
    const { data, error: versionError } = await supabase.rpc('get_payroll_report_version', {
      version_id_input: versionId,
    });
    if (versionError) {
      setError(payrollErrorMessage(versionError));
    } else {
      setReport((current) => ({
        ...current,
        report_version_id: data.report_version_id,
        totals: data.totals,
        lines: data.lines,
      }));
      setLines(data.lines || []);
      setSelectedVersionId(versionId);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monthId]);

  const updateLocalValue = (lineId, field, value) => {
    setLines((current) =>
      current.map((line) => (line.month_line_id === lineId || line.line_id === lineId ? { ...line, [field]: value } : line)),
    );
  };

  const autosave = async (line, field) => {
    if (!editable || !editableFields.includes(field)) return;
    if (field === 'note' && profile?.role !== 'accountant') return;

    const apiField = field === 'fixed_salary_base' ? 'fixed_salary' : field;
    const value = line[field] ?? '';
    let reason = '';

    if (field === 'bonus' && Number(value || 0) < 0) {
      reason = window.prompt('მიუთითე უარყოფითი ბონუსის მიზეზი:')?.trim() || '';
      if (!reason) {
        setError('უარყოფითი ბონუსის მიზეზი სავალდებულოა.');
        await loadReport();
        return;
      }
    }

    const { data, error: saveError } = await supabase.rpc('autosave_payroll_manual_value', {
      payload: {
        month_line_id: line.month_line_id || line.line_id,
        field: apiField,
        value: value === '' ? 0 : value,
        reason,
        expected_lock_version: line.lock_version,
      },
    });

    if (saveError) {
      setError(payrollErrorMessage(saveError));
      await loadReport();
      return;
    }

    setLines((current) =>
      current.map((item) =>
        (item.month_line_id || item.line_id) === (line.month_line_id || line.line_id)
          ? { ...item, ...data }
          : item,
      ),
    );
    setMessage('ცვლილება ავტომატურად შეინახა.');
    setError('');
  };

  const closeMonth = async () => {
    if (!confirmed || !validation?.ok) return;
    setClosing(true);
    setError('');
    const functionName = month.status === 'reopened' ? 'reclose_payroll_month' : 'close_payroll_month';
    const parameters =
      month.status === 'reopened'
        ? {
            month_id_input: month.id,
            request_id_input: activeReopenRequest?.id,
            idempotency_key_input: createIdempotencyKey('reclose'),
          }
        : {
            month_id_input: month.id,
            expected_lock_version_input: month.lock_version,
            idempotency_key_input: createIdempotencyKey('close'),
          };
    const { error: closeError } = await supabase.rpc(functionName, parameters);

    if (closeError) setError(payrollErrorMessage(closeError));
    else {
      setMessage('თვე ატომურად დაიხურა და snapshot შეიქმნა.');
      setConfirmed(false);
      await loadReport();
    }
    setClosing(false);
  };

  const openReopenModal = () => {
    setReopenModal({
      reason: '',
      target_employee_id: '',
      target_journal_entry_id: '',
    });
    setReopenJournalOptions([]);
  };

  const loadReopenJournalOptions = async (employeeId) => {
    if (!employeeId || !month?.id) {
      setReopenJournalOptions([]);
      return;
    }
    const start = `${month.year}-${String(month.month).padStart(2, '0')}-01`;
    const end = new Date(month.year, month.month, 0).toLocaleDateString('en-CA');
    const { data, error: optionsError } = await supabase
      .from('payroll_journal_view')
      .select('id, work_date, work_name, daily_rate_name, entry_kind, amount')
      .eq('employee_id', employeeId)
      .gte('work_date', start)
      .lte('work_date', end)
      .order('work_date');
    if (optionsError) setError(payrollErrorMessage(optionsError));
    else setReopenJournalOptions(data || []);
  };

  const submitReopen = async (event) => {
    event.preventDefault();
    if (!reopenModal) return;
    const reason = reopenModal.reason.trim();
    if (reason.length < 10 || reason.length > 2000) {
      setError('გახსნის მიზეზი 10-დან 2000 სიმბოლომდე უნდა იყოს.');
      return;
    }
    setReopenSubmitting(true);
    const { error: requestError } = await supabase.rpc('request_payroll_reopen', {
      month_id_input: month.id,
      reason_input: reason,
      target_employee_id_input: reopenModal.target_employee_id || null,
      target_journal_entry_id_input: reopenModal.target_journal_entry_id || null,
    });
    if (requestError) {
      setError(payrollErrorMessage(requestError));
    } else {
      setMessage('გახსნის მოთხოვნა გაიგზავნა.');
      setReopenModal(null);
      await loadReport();
    }
    setReopenSubmitting(false);
  };

  const exportReport = async (format) => {
    const { error: logError } = await supabase.rpc('log_payroll_export', {
      month_id_input: month.id,
      format_input: format,
      version_id_input: selectedVersionId || null,
    });
    if (logError) {
      setError(payrollErrorMessage(logError));
      return;
    }

    if (format === 'excel') await exportPayrollExcel({ ...report, lines });
    else openPayrollPdf({ ...report, lines });
    setMessage(`${format.toUpperCase()} ექსპორტი audit-ში ჩაიწერა.`);
  };

  const compareVersions = async (versionA, versionB) => {
    if (!versionA || !versionB || versionA === versionB) return;
    const { data, error: compareError } = await supabase.rpc('compare_payroll_versions', {
      month_id_input: month.id,
      version_a_input: Number(versionA),
      version_b_input: Number(versionB),
    });
    if (compareError) setError(payrollErrorMessage(compareError));
    else setVersionDiff({ versionA: Number(versionA), versionB: Number(versionB), rows: data || [] });
  };

  const previewImport = async (file) => {
    if (!file) return;
    setImporting(true);
    setError('');
    setImportPreview(null);

    try {
      const payload = await parsePayrollWorkbook(file, month.year, month.month, month.id);
      const { data, error: previewError } = await supabase.rpc('import_payroll_month_preview', { file: payload });
      if (previewError) throw previewError;
      setImportPreview(data);
      if (!data.ok) setError(`იმპორტი დაბლოკილია: ${data.errors.length} შეცდომა.`);
    } catch (previewError) {
      setError(payrollErrorMessage(previewError, previewError.message));
    }
    setImporting(false);
  };

  const commitImport = async () => {
    if (!importPreview?.ok || !window.confirm('დადასტურდეს preview-ში ნაჩვენები ყველა გადაწერა?')) return;
    setImporting(true);
    const { error: commitError } = await supabase.rpc('commit_payroll_month_import', {
      import_id_input: importPreview.import_id,
    });
    if (commitError) setError(payrollErrorMessage(commitError));
    else {
      setMessage('Excel იმპორტი ატომურად შესრულდა.');
      setImportPreview(null);
      await loadReport();
    }
    setImporting(false);
  };

  const totals = useMemo(
    () =>
      lines.reduce(
        (sum, line) => {
          ['fixed_amount', 'earned_amount', 'insurance_net', 'meal_net', 'bonus', 'gross_accrued', 'net_cash'].forEach(
            (field) => {
              sum[field] += Number(line[field] || 0);
            },
          );
          return sum;
        },
        {
          fixed_amount: 0,
          earned_amount: 0,
          insurance_net: 0,
          meal_net: 0,
          bonus: 0,
          gross_accrued: 0,
          net_cash: 0,
        },
      ),
    [lines],
  );

  if (loading) {
    return <section className="panel"><EmptyState title="რეპორტი იტვირთება" /></section>;
  }

  if (!report) {
    return <div className="form-error">{error || 'რეპორტი ვერ მოიძებნა.'}</div>;
  }

  return (
    <div className="page-shell animate-fade-in payroll-page">
      <div className="page-heading">
        <div>
          <h2>{payrollMonthLabel(month.year, month.month)}</h2>
          <div className="action-row payroll-heading-status">
            <PayrollStatusBadge status={month.status} />
            {versions.length > 1 ? (
              <label className="payroll-version-picker">
                <span className="input-label">ვერსია</span>
                <select
                  className="input-field"
                  value={selectedVersionId}
                  onChange={(event) => loadVersion(event.target.value)}
                >
                  {versions.map((version) => (
                    <option key={version.id} value={version.id}>
                      Version {version.version_number}
                      {version.closer?.full_name ? ` · ${version.closer.full_name}` : ''}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span className="muted">Version {month.version}</span>
            )}
          </div>
        </div>
        <div className="action-row">
          <button className="btn btn-outline" type="button" onClick={() => navigate('/payroll')}>
            თვეების სია
          </button>
          <button className="btn btn-outline" type="button" onClick={loadReport}>
            <RefreshCw size={16} />
            განახლება
          </button>
        </div>
      </div>

      {error ? <div className="form-error">{error}</div> : null}
      {message ? <div className="form-success">{message}</div> : null}

      <div className="action-row payroll-report-actions">
        <button className="btn btn-outline" type="button" onClick={() => exportReport('excel')}>
          <Download size={16} />
          Excel
        </button>
        <button className="btn btn-outline" type="button" onClick={() => exportReport('pdf')}>
          <FileText size={16} />
          PDF
        </button>
        {versions.length > 1 ? (
          <button
            className="btn btn-outline"
            type="button"
            onClick={() => setDiffSelector({ versionA: versions[1]?.version_number || 1, versionB: versions[0]?.version_number || month.version })}
          >
            ვერსიების შედარება
          </button>
        ) : null}
        {month.status === 'closed' && profile?.role === 'accountant' ? (
          <button className="btn btn-outline" type="button" onClick={openReopenModal}>
            <RotateCcw size={16} />
            გახსნის მოთხოვნა
          </button>
        ) : null}
        {editable ? (
          <label className="btn btn-outline payroll-file-button">
            <Upload size={16} />
            {importing ? 'მუშავდება...' : 'Excel იმპორტი'}
            <input type="file" accept=".xlsx,.xls" disabled={importing} onChange={(event) => previewImport(event.target.files?.[0])} />
          </label>
        ) : null}
      </div>

      {importPreview ? (
        <section className="panel payroll-import-preview">
          <div className="panel-header">
            <h3>იმპორტის preview</h3>
            <span>{importPreview.row_count || 0} თანამშრომელი</span>
          </div>
          {importPreview.ok ? (
            <>
              <div className="table-responsive">
                <table className="modern-table compact-table">
                  <thead><tr><th>თანამშრომელი</th><th>ძველი</th><th>ახალი</th></tr></thead>
                  <tbody>
                    {(importPreview.preview || []).map((row) => (
                      <tr key={row.personal_number}>
                        <td>{row.employee_name}</td>
                        <td>{JSON.stringify(row.old)}</td>
                        <td>{JSON.stringify(row.new)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button className="btn btn-primary" type="button" disabled={importing} onClick={commitImport}>
                იმპორტის დადასტურება
              </button>
            </>
          ) : (
            <div className="form-error">{JSON.stringify(importPreview.errors)}</div>
          )}
        </section>
      ) : null}

      {versionDiff ? (
        <section className="panel">
          <div className="panel-header">
            <h3>Version {versionDiff.versionA} vs Version {versionDiff.versionB}</h3>
            <button className="icon-button" type="button" onClick={() => setVersionDiff(null)}><X size={18} /></button>
          </div>
          <div className="payroll-diff-list">
            {versionDiff.rows.length === 0 ? (
              <div className="empty-state">ცვლილება არ ფიქსირდება.</div>
            ) : null}
            {versionDiff.rows.map((row) => {
              const diff = diffSnapshots(row.version_a, row.version_b);
              if (diff.length === 0) return null;
              return (
                <div className="payroll-diff-card" key={row.employee_id}>
                  <div className="payroll-diff-card-header">
                    <strong>{row.employee_name}</strong>
                    <span className="muted">{diff.length} ცვლილება</span>
                  </div>
                  <table className="modern-table compact-table payroll-diff-table">
                    <thead>
                      <tr>
                        <th>ველი</th>
                        <th>V{versionDiff.versionA}</th>
                        <th>V{versionDiff.versionB}</th>
                        <th>სხვაობა</th>
                      </tr>
                    </thead>
                    <tbody>
                      {diff.map((change) => (
                        <tr key={change.field}>
                          <td className="font-semibold">{change.label}</td>
                          <td>{change.numeric ? formatMoney(change.a) : (change.a ?? '-')}</td>
                          <td>{change.numeric ? formatMoney(change.b) : (change.b ?? '-')}</td>
                          <td className={`payroll-diff-delta ${change.numeric && change.delta > 0 ? 'positive' : ''} ${change.numeric && change.delta < 0 ? 'negative' : ''}`}>
                            {change.numeric
                              ? `${change.delta > 0 ? '+' : ''}${formatMoney(change.delta)}`
                              : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {reopenModal ? (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => !reopenSubmitting && setReopenModal(null)}>
          <section
            className="modal-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="reopen-modal-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <h3 id="reopen-modal-title">გახსნის მოთხოვნა — {payrollMonthLabel(month.year, month.month)}</h3>
              <button className="icon-button" type="button" onClick={() => setReopenModal(null)} aria-label="დახურვა">
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <form className="form-grid" onSubmit={submitReopen}>
                <label className="input-group span-3">
                  <span className="input-label">პერიოდი</span>
                  <div className="readonly-field">{payrollMonthLabel(month.year, month.month)} · ჟურნალი და რეპორტი ერთად</div>
                </label>
                <label className="input-group span-3">
                  <span className="input-label">მიზეზი (10–2000 სიმბოლო)</span>
                  <textarea
                    className="input-field"
                    rows="4"
                    minLength={10}
                    maxLength={2000}
                    value={reopenModal.reason}
                    onChange={(event) => setReopenModal((current) => ({ ...current, reason: event.target.value }))}
                    required
                  />
                  <span className="field-hint">{reopenModal.reason.trim().length} / 2000</span>
                </label>
                <label className="input-group span-3">
                  <span className="input-label">თანამშრომელი (არასავალდებულო)</span>
                  <select
                    className="input-field"
                    value={reopenModal.target_employee_id}
                    onChange={(event) => {
                      const value = event.target.value;
                      setReopenModal((current) => ({
                        ...current,
                        target_employee_id: value,
                        target_journal_entry_id: '',
                      }));
                      loadReopenJournalOptions(value);
                    }}
                  >
                    <option value="">— ყველა —</option>
                    {(report?.lines || []).map((line) => (
                      <option key={line.employee_id} value={line.employee_id}>
                        {line.employee_name}
                      </option>
                    ))}
                  </select>
                </label>
                {reopenModal.target_employee_id ? (
                  <label className="input-group span-3">
                    <span className="input-label">ჟურნალის ჩანაწერი (არასავალდებულო)</span>
                    <select
                      className="input-field"
                      value={reopenModal.target_journal_entry_id}
                      onChange={(event) => setReopenModal((current) => ({ ...current, target_journal_entry_id: event.target.value }))}
                    >
                      <option value="">— არ მითითდეს კონკრეტული ჩანაწერი —</option>
                      {reopenJournalOptions.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.work_date} · {entry.entry_kind === 'daily' ? entry.daily_rate_name : entry.work_name} · {Number(entry.amount).toFixed(2)} ₾
                        </option>
                      ))}
                    </select>
                    {reopenJournalOptions.length === 0 ? (
                      <span className="field-hint">ამ თანამშრომელს ამ თვეში ჟურნალის ჩანაწერი არ აქვს.</span>
                    ) : null}
                  </label>
                ) : null}
                <div className="modal-actions span-3">
                  <button className="btn btn-outline" type="button" onClick={() => setReopenModal(null)} disabled={reopenSubmitting}>
                    გაუქმება
                  </button>
                  <button className="btn btn-primary" type="submit" disabled={reopenSubmitting}>
                    {reopenSubmitting ? 'იგზავნება...' : 'მოთხოვნის გაგზავნა'}
                  </button>
                </div>
              </form>
            </div>
          </section>
        </div>
      ) : null}

      {diffSelector ? (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setDiffSelector(null)}>
          <section
            className="modal-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="diff-selector-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <h3 id="diff-selector-title">ვერსიების შედარება</h3>
              <button className="icon-button" type="button" onClick={() => setDiffSelector(null)} aria-label="დახურვა">
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <form
                className="form-grid"
                onSubmit={(event) => {
                  event.preventDefault();
                  compareVersions(diffSelector.versionA, diffSelector.versionB);
                  setDiffSelector(null);
                }}
              >
                <label className="input-group">
                  <span className="input-label">პირველი ვერსია</span>
                  <select
                    className="input-field"
                    value={diffSelector.versionA}
                    onChange={(event) => setDiffSelector((current) => ({ ...current, versionA: event.target.value }))}
                  >
                    {versions.map((version) => (
                      <option key={version.id} value={version.version_number}>
                        Version {version.version_number}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="input-group">
                  <span className="input-label">მეორე ვერსია</span>
                  <select
                    className="input-field"
                    value={diffSelector.versionB}
                    onChange={(event) => setDiffSelector((current) => ({ ...current, versionB: event.target.value }))}
                  >
                    {versions.map((version) => (
                      <option key={version.id} value={version.version_number}>
                        Version {version.version_number}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="modal-actions span-3">
                  <button className="btn btn-outline" type="button" onClick={() => setDiffSelector(null)}>გაუქმება</button>
                  <button className="btn btn-primary" type="submit">შედარება</button>
                </div>
              </form>
            </div>
          </section>
        </div>
      ) : null}

      <section className="panel">
        <div className="panel-header">
          <h3>თანამშრომლების სახელფასო ხაზები</h3>
          <span className="muted">{lines.length} თანამშრომელი</span>
        </div>
        <div className="table-responsive">
          <table className="modern-table compact-table payroll-report-table">
            <thead>
              <tr>
                <th>თანამშრომელი</th>
                <th>პ/ნ</th>
                <th>ფიქს. საბაზო</th>
                <th>ფიქს. დარიცხ.</th>
                <th>გამომუშავება</th>
                <th>დაზღვევა</th>
                <th>კვება</th>
                <th>ბონუსი</th>
                <th>დარიცხული</th>
                <th>ხელზე</th>
                <th>შენიშვნა</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => {
                const lineId = line.month_line_id || line.line_id;
                return (
                  <tr key={line.employee_id}>
                    <td className="font-semibold">{line.employee_name}</td>
                    <td>{line.personal_number || '-'}</td>
                    <td>
                      {editable ? (
                        <input
                          className="payroll-cell-input"
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.fixed_salary_base ?? ''}
                          onChange={(event) => updateLocalValue(lineId, 'fixed_salary_base', event.target.value)}
                          onBlur={() => autosave(line, 'fixed_salary_base')}
                        />
                      ) : formatMoney(line.fixed_salary_base)}
                    </td>
                    <td>{formatMoney(line.fixed_amount)}</td>
                    <td>
                      <button
                        className="payroll-link-button"
                        type="button"
                        onClick={() =>
                          navigate(`/payroll/journal?employee=${line.employee_id}&year=${month.year}&month=${month.month}`)
                        }
                      >
                        {formatMoney(line.earned_amount)}
                      </button>
                    </td>
                    {['insurance_net', 'meal_net', 'bonus'].map((field) => (
                      <td key={field}>
                        {editable ? (
                          <input
                            className="payroll-cell-input"
                            type="number"
                            step="0.01"
                            min={field === 'bonus' ? undefined : 0}
                            value={line[field] ?? ''}
                            onChange={(event) => updateLocalValue(lineId, field, event.target.value)}
                            onBlur={() => autosave(line, field)}
                          />
                        ) : formatMoney(line[field])}
                      </td>
                    ))}
                    <td>{formatMoney(line.gross_accrued)}</td>
                    <td className="font-semibold">{formatMoney(line.net_cash)}</td>
                    <td>
                      {editable && profile?.role === 'accountant' ? (
                        <input
                          className="payroll-cell-input payroll-note-input"
                          value={line.note || ''}
                          onChange={(event) => updateLocalValue(lineId, 'note', event.target.value)}
                          onBlur={() => autosave(line, 'note')}
                        />
                      ) : line.note || '-'}
                    </td>
                  </tr>
                );
              })}
              <tr className="payroll-total-row">
                <td colSpan="3">ჯამი</td>
                <td>{formatMoney(totals.fixed_amount)}</td>
                <td>{formatMoney(totals.earned_amount)}</td>
                <td>{formatMoney(totals.insurance_net)}</td>
                <td>{formatMoney(totals.meal_net)}</td>
                <td>{formatMoney(totals.bonus)}</td>
                <td>{formatMoney(totals.gross_accrued)}</td>
                <td>{formatMoney(totals.net_cash)}</td>
                <td />
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {editable ? (
        <section className="panel payroll-close-panel">
          <div className="panel-header">
            <h3>{month.status === 'reopened' ? 'ხელახალი დახურვა' : 'თვის დახურვა'}</h3>
          </div>
          <div className={validation?.ok ? 'form-success' : 'form-error'}>
            {validation?.ok ? 'ყველა სავალდებულო შემოწმება გავლილია.' : 'არსებობს დახურვის დამბლოკავი შეცდომა.'}
          </div>
          <div className="payroll-checks">
            {(validation?.checks || []).map((check) => (
              <span className={check.ok ? 'status-pill status-success' : 'status-pill status-danger'} key={check.code}>
                {check.ok ? 'PASS' : 'FAIL'} · {check.code}
              </span>
            ))}
          </div>
          <label className="payroll-confirm-row">
            <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
            ვადასტურებ, რომ მონაცემები გადამოწმებულია
          </label>
          <button
            className="btn btn-primary"
            type="button"
            disabled={!confirmed || !validation?.ok || closing}
            onClick={closeMonth}
          >
            <LockKeyhole size={16} />
            {closing ? 'იხურება...' : month.status === 'reopened' ? 'ხელახლა დახურვა' : 'თვის დახურვა'}
          </button>
        </section>
      ) : null}
    </div>
  );
};

export default PayrollMonthReport;
