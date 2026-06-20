import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import EmptyState from '../components/EmptyState';
import PayrollStatusBadge from '../components/PayrollStatusBadge';
import { formatMoney, formatQuantity } from '../lib/format';
import { payrollErrorMessage } from '../lib/payroll';
import { supabase } from '../lib/supabaseClient';
import './DataPages.css';
import './Payroll.css';

const pageSize = 50;
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Tbilisi' });

const emptyForm = {
  id: '',
  work_date: today,
  employee_id: '',
  order_id: '',
  entry_kind: 'work',
  work_type_id: '',
  daily_rate_type_id: '',
  quantity: '1',
  note: '',
  amount_override: '',
  amount_override_reason: '',
  expected_lock_version: 0,
};

const emptySubentry = () => ({
  key: crypto.randomUUID(),
  work_type_id: '',
  manual_name: '',
  quantity: '1',
  unit_id: '',
  add_to_common_list: false,
});

const PayrollJournal = () => {
  const [searchParams] = useSearchParams();
  const [rows, setRows] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [periods, setPeriods] = useState([]);
  const [orders, setOrders] = useState([]);
  const [workTypes, setWorkTypes] = useState([]);
  const [dailyTypes, setDailyTypes] = useState([]);
  const [units, setUnits] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [subentries, setSubentries] = useState([emptySubentry()]);
  const [modalOpen, setModalOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [employeeFilter, setEmployeeFilter] = useState(searchParams.get('employee') || '');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    const year = Number(searchParams.get('year'));
    const month = Number(searchParams.get('month'));
    if (year && month) {
      const start = `${year}-${String(month).padStart(2, '0')}-01`;
      const end = new Date(year, month, 0).toLocaleDateString('en-CA');
      setDateFrom(start);
      setDateTo(end);
    }
  }, [searchParams]);

  const loadReferences = async () => {
    const [profilesResult, periodsResult, ordersResult, workResult, dailyResult, unitsResult] = await Promise.all([
      supabase.from('profiles').select('id,full_name,personal_number').order('full_name'),
      supabase.from('employee_employment_periods').select('*').order('start_date'),
      supabase.from('orders').select('id,order_number,project_name').order('created_at', { ascending: false }).limit(500),
      supabase.from('work_types').select('*, unit:measurement_units(*)').eq('is_active', true).order('name'),
      supabase.from('daily_rate_types').select('*').eq('is_active', true).order('name'),
      supabase.from('measurement_units').select('*').eq('is_active', true).order('name'),
    ]);
    const referenceError =
      profilesResult.error ||
      periodsResult.error ||
      ordersResult.error ||
      workResult.error ||
      dailyResult.error ||
      unitsResult.error;
    if (referenceError) {
      setError(payrollErrorMessage(referenceError));
      return;
    }
    setProfiles(profilesResult.data || []);
    setPeriods(periodsResult.data || []);
    setOrders(ordersResult.data || []);
    setWorkTypes(workResult.data || []);
    setDailyTypes(dailyResult.data || []);
    setUnits(unitsResult.data || []);
  };

  const loadRows = async (nextPage = page) => {
    setLoading(true);
    setError('');
    let request = supabase
      .from('payroll_journal_view')
      .select('*', { count: 'exact' })
      .order('work_date', { ascending: false })
      .order('created_at', { ascending: false })
      .range(nextPage * pageSize, nextPage * pageSize + pageSize - 1);

    if (dateFrom) request = request.gte('work_date', dateFrom);
    if (dateTo) request = request.lte('work_date', dateTo);
    if (employeeFilter) request = request.eq('employee_id', employeeFilter);

    const { data, count, error: loadError } = await request;
    if (loadError) {
      setError(payrollErrorMessage(loadError));
      setRows([]);
    } else {
      setRows(data || []);
      setTotal(count || 0);
      setPage(nextPage);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadReferences();
  }, []);

  useEffect(() => {
    loadRows(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateFrom, dateTo, employeeFilter]);

  useEffect(() => {
    if (!modalOpen) return undefined;

    const contentArea = document.querySelector('.content-area');
    const previousBodyOverflow = document.body.style.overflow;
    const previousContentOverflow = contentArea?.style.overflow || '';

    document.body.style.overflow = 'hidden';
    if (contentArea) contentArea.style.overflow = 'hidden';

    const closeOnEscape = (event) => {
      if (event.key === 'Escape' && !saving) setModalOpen(false);
    };

    window.addEventListener('keydown', closeOnEscape);

    return () => {
      document.body.style.overflow = previousBodyOverflow;
      if (contentArea) contentArea.style.overflow = previousContentOverflow;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [modalOpen, saving]);

  const activeEmployees = useMemo(
    () =>
      profiles.filter((profile) =>
        periods.some(
          (period) =>
            period.employee_id === profile.id &&
            period.start_date <= form.work_date &&
            (!period.end_date || form.work_date <= period.end_date),
        ),
      ),
    [form.work_date, periods, profiles],
  );

  const openCreate = () => {
    setForm(emptyForm);
    setSubentries([emptySubentry()]);
    setError('');
    setModalOpen(true);
  };

  const openEdit = async (row) => {
    setForm({
      id: row.id,
      work_date: row.work_date,
      employee_id: row.employee_id,
      order_id: row.order_id || '',
      entry_kind: row.entry_kind,
      work_type_id: row.work_type_id || '',
      daily_rate_type_id: row.daily_rate_type_id || '',
      quantity: String(row.quantity),
      note: row.note || '',
      amount_override: row.amount_override ?? '',
      amount_override_reason: row.amount_override_reason || '',
      expected_lock_version: row.lock_version,
    });
    if (row.entry_kind === 'daily') {
      const { data, error: subError } = await supabase
        .from('payroll_daily_subentries')
        .select('*')
        .eq('journal_entry_id', row.id)
        .order('created_at');
      if (subError) {
        setError(payrollErrorMessage(subError));
        return;
      }
      setSubentries(
        (data || []).map((item) => ({
          key: item.id,
          work_type_id: item.work_type_id || '',
          manual_name: item.manual_name || '',
          quantity: String(item.quantity),
          unit_id: units.find((unit) => unit.code === item.unit_snapshot)?.id || '',
          add_to_common_list: false,
        })),
      );
    } else {
      setSubentries([emptySubentry()]);
    }
    setModalOpen(true);
  };

  const updateForm = (field, value) => {
    setForm((current) => ({
      ...current,
      [field]: value,
      ...(field === 'entry_kind'
        ? {
            work_type_id: '',
            daily_rate_type_id: '',
            quantity: value === 'daily' ? '1' : current.quantity,
          }
        : {}),
    }));
  };

  const updateSubentry = (key, field, value) => {
    setSubentries((current) => current.map((item) => (item.key === key ? { ...item, [field]: value } : item)));
  };

  const saveEntry = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');
    const payload = {
      ...form,
      order_id: form.order_id || null,
      amount_override: form.amount_override === '' ? null : Number(form.amount_override),
      quantity: Number(form.quantity),
    };
    const result =
      form.entry_kind === 'daily'
        ? await supabase.rpc('upsert_payroll_daily_entry', {
            payload,
            subentries: subentries.map((item) => ({
              work_type_id: item.work_type_id || null,
              manual_name: item.work_type_id ? null : item.manual_name,
              unit_id: item.unit_id || workTypes.find((work) => work.id === item.work_type_id)?.unit_id || null,
              quantity: Number(item.quantity),
            })),
          })
        : await supabase.rpc('upsert_payroll_journal_entry', { payload });

    if (result.error) {
      setError(payrollErrorMessage(result.error));
    } else {
      setMessage(form.id ? 'ჟურნალის ჩანაწერი განახლდა.' : 'ჟურნალის ჩანაწერი დაემატა.');
      setModalOpen(false);
      setForm(emptyForm);
      await loadRows(page);
    }
    setSaving(false);
  };

  const deleteEntry = async (row) => {
    const reason = window.prompt('მიუთითე წაშლის მიზეზი:')?.trim() || '';
    if (!reason) return;
    const { error: deleteError } = await supabase.rpc('delete_payroll_journal_entry', {
      entry_id_input: row.id,
      reason_input: reason,
      expected_lock_version_input: row.lock_version,
    });
    if (deleteError) setError(payrollErrorMessage(deleteError));
    else {
      setMessage('ჩანაწერი წაიშალა და audit ისტორიაში დარჩა.');
      await loadRows(page);
    }
  };

  return (
    <div className="page-shell animate-fade-in payroll-page">
      <div className="page-heading">
        <div>
          <h2>სამუშაოების ჟურნალი</h2>
          <p>ყოველდღიური სამუშაოები, დღიური ტარიფები და შესრულების ქვე-ჩანაწერები.</p>
        </div>
        <div className="action-row">
          <button className="btn btn-primary" type="button" onClick={openCreate}>
            <Plus size={16} />
            ჩანაწერის დამატება
          </button>
          <button className="btn btn-outline" type="button" onClick={() => loadRows(page)}>
            <RefreshCw size={16} />
            განახლება
          </button>
        </div>
      </div>

      {error && !modalOpen ? <div className="form-error">{error}</div> : null}
      {message ? <div className="form-success">{message}</div> : null}

      <section className="panel payroll-filter-panel">
        <div className="payroll-inline-form">
          <label className="input-group">
            <span className="input-label">თარიღიდან</span>
            <input className="input-field" type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} />
          </label>
          <label className="input-group">
            <span className="input-label">თარიღამდე</span>
            <input className="input-field" type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} />
          </label>
          <label className="input-group payroll-grow-field">
            <span className="input-label">თანამშრომელი</span>
            <select className="input-field" value={employeeFilter} onChange={(event) => setEmployeeFilter(event.target.value)}>
              <option value="">ყველა თანამშრომელი</option>
              {profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.full_name}</option>)}
            </select>
          </label>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h3>ჟურნალის ჩანაწერები</h3>
          <span className="muted">{total} ჩანაწერი</span>
        </div>
        <div className="table-responsive">
          {loading ? (
            <EmptyState title="იტვირთება" />
          ) : rows.length === 0 ? (
            <EmptyState title="ჩანაწერი ვერ მოიძებნა" />
          ) : (
            <table className="modern-table compact-table payroll-journal-table">
              <thead>
                <tr>
                  <th>თარიღი</th><th>თანამშრომელი</th><th>დაკვეთა</th><th>სამუშაო</th><th>რაოდენობა</th>
                  <th>ტარიფი</th><th>ინდ. დანამატი</th><th>თანხა</th><th>სტატუსი</th><th>შენიშვნა</th><th />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.work_date}</td>
                    <td className="font-semibold">{row.employee_name}</td>
                    <td>{row.order_number || '-'}</td>
                    <td>{row.entry_kind === 'daily' ? row.daily_rate_name : row.work_name}</td>
                    <td>{formatQuantity(row.quantity, row.unit_snapshot)} {row.unit_snapshot}</td>
                    <td>{formatMoney(row.tariff_rate_snapshot)}</td>
                    <td>{formatMoney(row.individual_rate_snapshot)}</td>
                    <td className="font-semibold">{formatMoney(row.amount)}</td>
                    <td><PayrollStatusBadge status={row.month_status} /></td>
                    <td>{row.note || '-'}</td>
                    <td>
                      <div className="table-actions">
                        <button className="icon-button" type="button" onClick={() => openEdit(row)} title="რედაქტირება">
                          <Pencil size={16} />
                        </button>
                        <button className="icon-button danger-icon" type="button" onClick={() => deleteEntry(row)} title="წაშლა">
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="pagination-footer">
          <button className="btn btn-outline" type="button" disabled={page === 0} onClick={() => loadRows(page - 1)}>წინა</button>
          <span>{page + 1} / {Math.max(1, Math.ceil(total / pageSize))}</span>
          <button className="btn btn-outline" type="button" disabled={(page + 1) * pageSize >= total} onClick={() => loadRows(page + 1)}>შემდეგი</button>
        </div>
      </section>

      {modalOpen ? createPortal(
        <div className="modal-backdrop payroll-journal-backdrop" role="presentation" onMouseDown={() => !saving && setModalOpen(false)}>
          <section className="modal-panel payroll-journal-modal" role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <h3>{form.id ? 'ჟურნალის ჩანაწერის რედაქტირება' : 'ჟურნალის ჩანაწერის დამატება'}</h3>
              <button className="icon-button" type="button" aria-label="დახურვა" disabled={saving} onClick={() => setModalOpen(false)}><X size={18} /></button>
            </div>
            <div className="modal-body">
              {error ? <div className="form-error">{error}</div> : null}
              <form className="form-grid" onSubmit={saveEntry}>
                <label className="input-group">
                  <span className="input-label">თარიღი</span>
                  <input className="input-field" type="date" max={today} value={form.work_date} onChange={(event) => updateForm('work_date', event.target.value)} required />
                </label>
                <label className="input-group span-2">
                  <span className="input-label">თანამშრომელი</span>
                  <select className="input-field" value={form.employee_id} onChange={(event) => updateForm('employee_id', event.target.value)} required>
                    <option value="">აირჩიე თანამშრომელი</option>
                    {activeEmployees.map((profile) => <option key={profile.id} value={profile.id}>{profile.full_name}</option>)}
                  </select>
                </label>
                <label className="input-group span-2">
                  <span className="input-label">დაკვეთა / პროექტი</span>
                  <select className="input-field" value={form.order_id} onChange={(event) => updateForm('order_id', event.target.value)}>
                    <option value="">დაკვეთის გარეშე</option>
                    {orders.map((order) => <option key={order.id} value={order.id}>{order.order_number} {order.project_name || ''}</option>)}
                  </select>
                </label>
                <label className="input-group">
                  <span className="input-label">ჩანაწერის ტიპი</span>
                  <select className="input-field" value={form.entry_kind} onChange={(event) => updateForm('entry_kind', event.target.value)} disabled={Boolean(form.id)}>
                    <option value="work">ჩვეულებრივი სამუშაო</option>
                    <option value="daily">დღიური ტარიფი</option>
                  </select>
                </label>

                {form.entry_kind === 'work' ? (
                  <>
                    <label className="input-group span-2">
                      <span className="input-label">სამუშაო</span>
                      <select className="input-field" value={form.work_type_id} onChange={(event) => updateForm('work_type_id', event.target.value)} required>
                        <option value="">აირჩიე სამუშაო</option>
                        {workTypes.map((work) => <option key={work.id} value={work.id}>{work.name} · {work.unit?.name}</option>)}
                      </select>
                    </label>
                    <label className="input-group">
                      <span className="input-label">რაოდენობა</span>
                      <input className="input-field" type="number" min="0.0001" step="0.0001" value={form.quantity} onChange={(event) => updateForm('quantity', event.target.value)} required />
                    </label>
                  </>
                ) : (
                  <>
                    <label className="input-group span-3">
                      <span className="input-label">დღიური ტარიფის ტიპი</span>
                      <select className="input-field" value={form.daily_rate_type_id} onChange={(event) => updateForm('daily_rate_type_id', event.target.value)} required>
                        <option value="">აირჩიე დღიური ტიპი</option>
                        {dailyTypes.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}
                      </select>
                    </label>
                    <div className="input-group span-3 payroll-subentries">
                      <div className="payroll-subentries-header">
                        <span className="input-label">შესრულებული სამუშაოები</span>
                        <button className="btn btn-outline" type="button" onClick={() => setSubentries((current) => [...current, emptySubentry()])}>
                          <Plus size={15} /> დამატება
                        </button>
                      </div>
                      {subentries.map((subentry) => (
                        <div className="payroll-subentry-row" key={subentry.key}>
                          <select className="input-field" value={subentry.work_type_id} onChange={(event) => updateSubentry(subentry.key, 'work_type_id', event.target.value)}>
                            <option value="">ხელით ჩაწერა</option>
                            {workTypes.map((work) => <option key={work.id} value={work.id}>{work.name}</option>)}
                          </select>
                          {!subentry.work_type_id ? (
                            <>
                              <input className="input-field" value={subentry.manual_name} onChange={(event) => updateSubentry(subentry.key, 'manual_name', event.target.value)} placeholder="სამუშაოს დასახელება" required />
                              <select className="input-field" value={subentry.unit_id} onChange={(event) => updateSubentry(subentry.key, 'unit_id', event.target.value)} required>
                                <option value="">ერთეული</option>
                                {units.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
                              </select>
                            </>
                          ) : null}
                          <input className="input-field payroll-quantity-input" type="number" min="0.0001" step="0.0001" value={subentry.quantity} onChange={(event) => updateSubentry(subentry.key, 'quantity', event.target.value)} required />
                          {!subentry.work_type_id ? (
                            <label className="payroll-small-check">
                              <input type="checkbox" checked={subentry.add_to_common_list} onChange={(event) => updateSubentry(subentry.key, 'add_to_common_list', event.target.checked)} />
                              საერთო სიაში
                            </label>
                          ) : null}
                          <button className="icon-button danger-icon" type="button" disabled={subentries.length === 1} onClick={() => setSubentries((current) => current.filter((item) => item.key !== subentry.key))}>
                            <Trash2 size={15} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                <label className="input-group">
                  <span className="input-label">თანხის override</span>
                  <input className="input-field" type="number" min="0" step="0.01" value={form.amount_override} onChange={(event) => updateForm('amount_override', event.target.value)} />
                </label>
                <label className="input-group span-2">
                  <span className="input-label">Override მიზეზი</span>
                  <input className="input-field" value={form.amount_override_reason} onChange={(event) => updateForm('amount_override_reason', event.target.value)} required={form.amount_override !== ''} />
                </label>
                <label className="input-group span-3">
                  <span className="input-label">შენიშვნა</span>
                  <textarea className="input-field" rows="2" maxLength="1000" value={form.note} onChange={(event) => updateForm('note', event.target.value)} />
                </label>
                <div className="modal-actions span-3">
                  <button className="btn btn-outline" type="button" disabled={saving} onClick={() => setModalOpen(false)}>გაუქმება</button>
                  <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'ინახება...' : 'შენახვა'}</button>
                </div>
              </form>
            </div>
          </section>
        </div>,
        document.body,
      ) : null}
    </div>
  );
};

export default PayrollJournal;
