import { useEffect, useState } from 'react';
import { Check, RefreshCw, X, XCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatDateTime } from '../lib/format';
import { payrollErrorMessage, payrollMonthLabel } from '../lib/payroll';
import { supabase } from '../lib/supabaseClient';
import './DataPages.css';
import './Payroll.css';

const requestStatusLabels = {
  pending: 'მოლოდინში',
  approved: 'დამტკიცებული',
  rejected: 'უარყოფილი',
  completed: 'დასრულებული',
  cancelled: 'გაუქმებული',
};

const PayrollReopenRequests = () => {
  const { profile, user } = useAuth();
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [decisionModal, setDecisionModal] = useState(null);
  const [decisionSubmitting, setDecisionSubmitting] = useState(false);

  const canApprove = ['admin', 'director'].includes(profile?.role);

  const loadRequests = async () => {
    setLoading(true);
    setError('');
    const { data, error: loadError } = await supabase
      .from('payroll_reopen_requests')
      .select('*, month:payroll_months(year,month,status,version), requester:profiles!payroll_reopen_requests_requester_id_fkey(full_name), approver:profiles!payroll_reopen_requests_approver_id_fkey(full_name)')
      .order('created_at', { ascending: false });
    if (loadError) setError(payrollErrorMessage(loadError));
    else setRequests(data || []);
    setLoading(false);
  };

  useEffect(() => {
    loadRequests();
  }, []);

  const openDecision = (request, decision) => {
    setDecisionModal({ request, decision, comment: '' });
  };

  const submitDecision = async (event) => {
    event.preventDefault();
    if (!decisionModal) return;
    const { request, decision, comment } = decisionModal;
    if (decision === 'reject' && !comment.trim()) {
      setError('უარყოფის კომენტარი სავალდებულოა.');
      return;
    }
    setDecisionSubmitting(true);
    const { error: decisionError } = await supabase.rpc('decide_payroll_reopen', {
      request_id_input: request.id,
      decision_input: decision,
      comment_input: comment.trim(),
    });
    if (decisionError) {
      setError(payrollErrorMessage(decisionError));
    } else {
      setMessage(decision === 'approve' ? 'მოთხოვნა დამტკიცდა.' : 'მოთხოვნა უარყოფილია.');
      setDecisionModal(null);
      await loadRequests();
    }
    setDecisionSubmitting(false);
  };

  const cancel = async (request) => {
    if (!window.confirm('გაუქმდეს გახსნის მოთხოვნა?')) return;
    const { error: cancelError } = await supabase.rpc('cancel_payroll_reopen', {
      request_id_input: request.id,
    });
    if (cancelError) setError(payrollErrorMessage(cancelError));
    else {
      setMessage('მოთხოვნა გაუქმდა.');
      await loadRequests();
    }
  };

  return (
    <div className="page-shell animate-fade-in payroll-page">
      <div className="page-heading">
        <div><h2>გახსნის მოთხოვნები</h2><p>დახურული თვის გახსნის სრული approval რიგი.</p></div>
        <button className="btn btn-outline" type="button" onClick={loadRequests}><RefreshCw size={16} />განახლება</button>
      </div>
      {error ? <div className="form-error">{error}</div> : null}
      {message ? <div className="form-success">{message}</div> : null}
      <section className="panel">
        <div className="table-responsive">
          <table className="modern-table compact-table">
            <thead>
              <tr><th>პერიოდი</th><th>ავტორი</th><th>მიზეზი</th><th>ტიპი</th><th>შექმნა</th><th>სტატუსი</th><th>გადაწყვეტილება</th></tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td className="table-empty-cell" colSpan="7">იტვირთება...</td></tr>
              ) : requests.length === 0 ? (
                <tr><td className="table-empty-cell" colSpan="7">მოთხოვნა არ არის</td></tr>
              ) : requests.map((request) => (
                <tr key={request.id}>
                  <td>{payrollMonthLabel(request.month?.year, request.month?.month)}</td>
                  <td>{request.requester?.full_name || '-'}</td>
                  <td className="payroll-reason-cell">{request.reason}</td>
                  <td>ჟურნალი და რეპორტი</td>
                  <td>{formatDateTime(request.created_at)}</td>
                  <td><span className="status-pill status-info">{requestStatusLabels[request.status]}</span></td>
                  <td>
                    <div className="table-actions">
                      {request.status === 'pending' && canApprove && request.requester_id !== user?.id ? (
                        <>
                          <button className="icon-button" type="button" title="დადასტურება" onClick={() => openDecision(request, 'approve')}><Check size={16} /></button>
                          <button className="icon-button danger-icon" type="button" title="უარყოფა" onClick={() => openDecision(request, 'reject')}><XCircle size={16} /></button>
                        </>
                      ) : null}
                      {request.status === 'pending' && request.requester_id === user?.id ? (
                        <button className="btn btn-outline" type="button" onClick={() => cancel(request)}>გაუქმება</button>
                      ) : null}
                      {request.approver?.full_name ? <span className="muted">{request.approver.full_name}</span> : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {decisionModal ? (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => !decisionSubmitting && setDecisionModal(null)}>
          <section
            className="modal-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="decision-modal-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <h3 id="decision-modal-title">
                {decisionModal.decision === 'approve' ? 'მოთხოვნის დადასტურება' : 'მოთხოვნის უარყოფა'}
              </h3>
              <button className="icon-button" type="button" onClick={() => setDecisionModal(null)} aria-label="დახურვა">
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <form className="form-grid" onSubmit={submitDecision}>
                <label className="input-group span-3">
                  <span className="input-label">პერიოდი</span>
                  <div className="readonly-field">
                    {payrollMonthLabel(decisionModal.request.month?.year, decisionModal.request.month?.month)}
                  </div>
                </label>
                <label className="input-group span-3">
                  <span className="input-label">მოთხოვნის ავტორი</span>
                  <div className="readonly-field">{decisionModal.request.requester?.full_name || '-'}</div>
                </label>
                <label className="input-group span-3">
                  <span className="input-label">მიზეზი</span>
                  <div className="readonly-field payroll-reason-readonly">{decisionModal.request.reason}</div>
                </label>
                <label className="input-group span-3">
                  <span className="input-label">
                    {decisionModal.decision === 'reject' ? 'უარყოფის კომენტარი (სავალდებულო)' : 'დადასტურების კომენტარი (არასავალდებულო)'}
                  </span>
                  <textarea
                    className="input-field"
                    rows="3"
                    value={decisionModal.comment}
                    onChange={(event) => setDecisionModal((current) => ({ ...current, comment: event.target.value }))}
                    required={decisionModal.decision === 'reject'}
                  />
                </label>
                <div className="modal-actions span-3">
                  <button
                    className="btn btn-outline"
                    type="button"
                    onClick={() => setDecisionModal(null)}
                    disabled={decisionSubmitting}
                  >
                    გაუქმება
                  </button>
                  <button className="btn btn-primary" type="submit" disabled={decisionSubmitting}>
                    {decisionSubmitting
                      ? 'მუშავდება...'
                      : decisionModal.decision === 'approve' ? 'დადასტურება' : 'უარყოფა'}
                  </button>
                </div>
              </form>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
};

export default PayrollReopenRequests;
