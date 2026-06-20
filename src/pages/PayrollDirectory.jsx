import { useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { payrollErrorMessage } from '../lib/payroll';
import { supabase } from '../lib/supabaseClient';
import './DataPages.css';
import './Payroll.css';

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Tbilisi' });
const formatRate = (value) =>
  `${Number(value || 0).toLocaleString('ka-GE', {
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  })} ₾`;

const PayrollDirectory = () => {
  const { profile } = useAuth();
  const [tab, setTab] = useState('works');
  const [units, setUnits] = useState([]);
  const [works, setWorks] = useState([]);
  const [workTariffs, setWorkTariffs] = useState([]);
  const [dailyTypes, setDailyTypes] = useState([]);
  const [dailyTariffs, setDailyTariffs] = useState([]);
  const [individualTariffs, setIndividualTariffs] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [policies, setPolicies] = useState([]);
  const [form, setForm] = useState({});
  const [editing, setEditing] = useState(null);
  const [deletingKey, setDeletingKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const canManagePolicies = ['admin', 'director'].includes(profile?.role);

  const loadAll = async () => {
    setLoading(true);
    setError('');
    const [unitsResult, worksResult, workTariffsResult, dailyResult, dailyTariffsResult, individualResult, profilesResult, policiesResult] =
      await Promise.all([
        supabase.from('measurement_units').select('*').order('name'),
        supabase.from('work_types').select('*, unit:measurement_units(*)').order('name'),
        supabase.from('work_tariffs').select('*').order('effective_from', { ascending: false }),
        supabase.from('daily_rate_types').select('*').order('name'),
        supabase.from('daily_rate_tariffs').select('*').order('effective_from', { ascending: false }),
        supabase.from('employee_individual_tariffs').select('*').order('effective_from', { ascending: false }),
        supabase.from('profiles').select('id,full_name,personal_number').order('full_name'),
        supabase.from('payroll_policy_versions').select('*').order('effective_month', { ascending: false }),
      ]);
    const loadError =
      unitsResult.error ||
      worksResult.error ||
      workTariffsResult.error ||
      dailyResult.error ||
      dailyTariffsResult.error ||
      individualResult.error ||
      profilesResult.error ||
      policiesResult.error;
    if (loadError) setError(payrollErrorMessage(loadError));
    else {
      setUnits(unitsResult.data || []);
      setWorks(worksResult.data || []);
      setWorkTariffs(workTariffsResult.data || []);
      setDailyTypes(dailyResult.data || []);
      setDailyTariffs(dailyTariffsResult.data || []);
      setIndividualTariffs(individualResult.data || []);
      setProfiles(profilesResult.data || []);
      setPolicies(policiesResult.data || []);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    setForm({});
    setEditing(null);
    setError('');
    setMessage('');
  }, [tab]);

  const currentWorkTariff = useMemo(
    () =>
      Object.fromEntries(
        works.map((work) => [
          work.id,
          workTariffs.find((tariff) => tariff.work_type_id === work.id && !tariff.effective_to) ||
            workTariffs.find((tariff) => tariff.work_type_id === work.id),
        ]),
      ),
    [workTariffs, works],
  );

  const currentDailyTariff = useMemo(
    () =>
      Object.fromEntries(
        dailyTypes.map((type) => [
          type.id,
          dailyTariffs.find((tariff) => tariff.daily_rate_type_id === type.id && !tariff.effective_to) ||
            dailyTariffs.find((tariff) => tariff.daily_rate_type_id === type.id),
        ]),
      ),
    [dailyTariffs, dailyTypes],
  );

  const updateForm = (field, value) => setForm((current) => ({ ...current, [field]: value }));

  const cancelEditing = () => {
    setEditing(null);
    setForm({});
    setError('');
  };

  const startEditing = (kind, item) => {
    setError('');
    setMessage('');
    setEditing({ kind, id: item.id });

    if (kind === 'unit') {
      setForm({
        code: item.code,
        name: item.name,
        decimal_places: item.decimal_places,
      });
    }

    if (kind === 'work') {
      setForm({
        name: item.name,
        unit_id: item.unit_id,
      });
    }

    if (kind === 'daily') {
      setForm({ name: item.name });
    }

    if (kind === 'individual') {
      const targetIsDaily = Boolean(item.daily_rate_type_id);
      setForm({
        employee_id: item.employee_id,
        target_kind: targetIsDaily ? 'daily' : 'work',
        target_id: targetIsDaily ? item.daily_rate_type_id : item.work_type_id,
        rate_delta: item.rate_delta,
        effective_from: item.effective_from,
        effective_to: item.effective_to || '',
        reason: item.reason || '',
      });
    }

    if (kind === 'policy') {
      setForm({
        income_tax_rate: Number(item.income_tax_rate) * 100,
        pension_rate: Number(item.pension_rate) * 100,
        effective_month: item.effective_month.slice(0, 7),
        reason: item.reason,
      });
    }
  };

  const updateDirectoryItem = (kind, payload) =>
    supabase.rpc('update_payroll_directory_item', {
      item_kind_input: kind,
      item_id_input: editing.id,
      payload_input: payload,
    });

  const deleteDirectoryItem = async (kind, item, label) => {
    const confirmed = window.confirm(`წავშალოთ „${label}“? წაშლა შესრულდება მხოლოდ მაშინ, თუ ჩანაწერი არსად გამოიყენება.`);
    if (!confirmed) return;

    const key = `${kind}:${item.id}`;
    setDeletingKey(key);
    setError('');
    setMessage('');

    const { error: deleteError } = await supabase.rpc('delete_payroll_directory_item', {
      item_kind_input: kind,
      item_id_input: item.id,
    });

    if (deleteError) {
      setError(payrollErrorMessage(deleteError));
    } else {
      if (editing?.kind === kind && editing.id === item.id) cancelEditing();
      setMessage('ჩანაწერი წაიშალა.');
      await loadAll();
    }

    setDeletingKey('');
  };

  const renderEditDeleteActions = (kind, item, label) => {
    const key = `${kind}:${item.id}`;

    return (
      <>
        <button
          className="icon-button"
          type="button"
          onClick={() => startEditing(kind, item)}
          aria-label="რედაქტირება"
          title="რედაქტირება"
        >
          <Pencil size={16} />
        </button>
        <button
          className="icon-button danger-icon"
          type="button"
          disabled={deletingKey === key}
          onClick={() => deleteDirectoryItem(kind, item, label)}
          aria-label="წაშლა"
          title="წაშლა"
        >
          <Trash2 size={16} />
        </button>
      </>
    );
  };

  const renderFormActions = (kind) => (
    <div className="modal-actions span-3">
      {editing?.kind === kind ? (
        <button className="btn btn-outline" type="button" disabled={saving} onClick={cancelEditing}>
          გაუქმება
        </button>
      ) : null}
      <button className="btn btn-primary" type="submit" disabled={saving}>
        {editing?.kind === kind ? <Pencil size={16} /> : <Plus size={16} />}
        {editing?.kind === kind ? 'შენახვა' : 'დამატება'}
      </button>
    </div>
  );

  const saveUnit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');
    const payload = {
      code: String(form.code || '').trim(),
      name: String(form.name || '').trim(),
      decimal_places: Number(form.decimal_places),
    };
    const { error: saveError } =
      editing?.kind === 'unit'
        ? await updateDirectoryItem('unit', payload)
        : await supabase.from('measurement_units').insert(payload);
    if (saveError) setError(payrollErrorMessage(saveError));
    else {
      setMessage(editing?.kind === 'unit' ? 'საზომი ერთეული განახლდა.' : 'საზომი ერთეული დაემატა.');
      setForm({});
      setEditing(null);
      await loadAll();
    }
    setSaving(false);
  };

  const saveWork = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');
    const { error: tariffError } =
      editing?.kind === 'work'
        ? await updateDirectoryItem('work', {
            name: String(form.name || '').trim(),
            unit_id: form.unit_id,
          })
        : await supabase.rpc('create_work_with_tariff', {
            name_input: String(form.name || '').trim(),
            unit_id_input: form.unit_id,
            rate_input: Number(form.rate),
            effective_from_input: form.effective_from || today,
            reason_input: form.reason || null,
          });
    if (tariffError) setError(payrollErrorMessage(tariffError));
    else {
      setMessage(editing?.kind === 'work' ? 'სამუშაო განახლდა.' : 'სამუშაო და მოქმედი ტარიფი დაემატა.');
      setForm({});
      setEditing(null);
      await loadAll();
    }
    setSaving(false);
  };

  const addWorkVersion = async (work) => {
    const rate = window.prompt(`${work.name} - ახალი ტარიფი:`)?.trim();
    if (rate === undefined || rate === null || rate === '') return;
    const effectiveFrom = window.prompt('ამოქმედების თარიღი (YYYY-MM-DD):', today)?.trim();
    if (!effectiveFrom) return;
    const reason = window.prompt('ცვლილების მიზეზი (არასავალდებულო):')?.trim() || null;
    const { error: versionError } = await supabase.rpc('create_work_tariff_version', {
      work_type_id_input: work.id,
      rate_input: Number(rate),
      effective_from_input: effectiveFrom,
      reason_input: reason,
    });
    if (versionError) setError(payrollErrorMessage(versionError));
    else {
      setMessage('ტარიფის ახალი ვერსია დაემატა.');
      await loadAll();
    }
  };

  const saveDaily = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');
    const { error: tariffError } =
      editing?.kind === 'daily'
        ? await updateDirectoryItem('daily', {
            name: String(form.name || '').trim(),
          })
        : await supabase.rpc('create_daily_rate_with_tariff', {
            name_input: String(form.name || '').trim(),
            rate_input: Number(form.rate),
            effective_from_input: form.effective_from || today,
            reason_input: form.reason || null,
          });
    if (tariffError) setError(payrollErrorMessage(tariffError));
    else {
      setMessage(editing?.kind === 'daily' ? 'დღიური ტარიფის ტიპი განახლდა.' : 'დღიური ტარიფის ტიპი დაემატა.');
      setForm({});
      setEditing(null);
      await loadAll();
    }
    setSaving(false);
  };

  const addDailyVersion = async (type) => {
    const rate = window.prompt(`${type.name} - ახალი დღიური ტარიფი:`)?.trim();
    if (!rate) return;
    const effectiveFrom = window.prompt('ამოქმედების თარიღი (YYYY-MM-DD):', today)?.trim();
    if (!effectiveFrom) return;
    const reason = window.prompt('ცვლილების მიზეზი (არასავალდებულო):')?.trim() || null;
    const { error: versionError } = await supabase.rpc('create_daily_tariff_version', {
      daily_rate_type_id_input: type.id,
      rate_input: Number(rate),
      effective_from_input: effectiveFrom,
      reason_input: reason,
    });
    if (versionError) setError(payrollErrorMessage(versionError));
    else {
      setMessage('დღიური ტარიფის ახალი ვერსია დაემატა.');
      await loadAll();
    }
  };

  const saveIndividual = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');
    const targetIsWork = form.target_kind !== 'daily';
    const { error: saveError } =
      editing?.kind === 'individual'
        ? await updateDirectoryItem('individual', {
            employee_id: form.employee_id,
            work_type_id: targetIsWork ? form.target_id : null,
            daily_rate_type_id: targetIsWork ? null : form.target_id,
            rate_delta: Number(form.rate_delta),
            effective_from: form.effective_from || today,
            effective_to: form.effective_to || null,
            reason: form.reason || '',
          })
        : await supabase.rpc('create_individual_tariff_version', {
            employee_id_input: form.employee_id,
            work_type_id_input: targetIsWork ? form.target_id : null,
            daily_rate_type_id_input: targetIsWork ? null : form.target_id,
            rate_delta_input: Number(form.rate_delta),
            effective_from_input: form.effective_from || today,
            reason_input: form.reason || '',
          });
    if (saveError) setError(payrollErrorMessage(saveError));
    else {
      setMessage(
        editing?.kind === 'individual'
          ? 'ინდივიდუალური ტარიფი განახლდა.'
          : 'ინდივიდუალური ტარიფის ვერსია დაემატა.',
      );
      setForm({});
      setEditing(null);
      await loadAll();
    }
    setSaving(false);
  };

  const savePolicy = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');
    const payload = {
      income_tax_rate: Number(form.income_tax_rate ?? 20) / 100,
      pension_rate: Number(form.pension_rate ?? 2) / 100,
      effective_month: `${form.effective_month || today.slice(0, 7)}-01`,
      reason: String(form.reason || '').trim(),
    };
    const { error: saveError } =
      editing?.kind === 'policy'
        ? await updateDirectoryItem('policy', payload)
        : await supabase.from('payroll_policy_versions').insert(payload);
    if (saveError) setError(payrollErrorMessage(saveError));
    else {
      setMessage(
        editing?.kind === 'policy'
          ? 'საგადასახადო პოლიტიკის ვერსია განახლდა.'
          : 'საგადასახადო პოლიტიკის ვერსია დაემატა.',
      );
      setForm({});
      setEditing(null);
      await loadAll();
    }
    setSaving(false);
  };

  const toggleActive = async (table, item) => {
    const { error: toggleError } = await supabase.from(table).update({ is_active: !item.is_active }).eq('id', item.id);
    if (toggleError) setError(payrollErrorMessage(toggleError));
    else await loadAll();
  };

  const workName = (id) => works.find((item) => item.id === id)?.name;
  const dailyName = (id) => dailyTypes.find((item) => item.id === id)?.name;
  const employeeName = (id) => profiles.find((item) => item.id === id)?.full_name;

  return (
    <div className="page-shell animate-fade-in payroll-page">
      <div className="page-heading">
        <div><h2>სახელფასო ცნობარი</h2><p>სამუშაოები, საერთო/ინდივიდუალური/დღიური ტარიფები, ერთეულები და პოლიტიკა.</p></div>
        <button className="btn btn-outline" type="button" onClick={loadAll}><RefreshCw size={16} />განახლება</button>
      </div>
      <div className="tabs">
        {[
          ['works', 'სამუშაოები'],
          ['daily', 'დღიური ტარიფები'],
          ['individual', 'ინდივიდუალური'],
          ['units', 'ერთეულები'],
          ...(canManagePolicies ? [['policies', 'პარამეტრები']] : []),
        ].map(([id, label]) => (
          <button className={`tab-button ${tab === id ? 'active' : ''}`} key={id} type="button" onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {error ? <div className="form-error">{error}</div> : null}
      {message ? <div className="form-success">{message}</div> : null}

      {loading ? <section className="panel"><div className="empty-state">იტვირთება...</div></section> : null}

      {!loading && tab === 'units' ? (
        <div className="two-column">
          <section className="panel">
            <div className="panel-header"><h3>{editing?.kind === 'unit' ? 'საზომი ერთეულის რედაქტირება' : 'ახალი ერთეული'}</h3></div>
            <form className="form-grid" onSubmit={saveUnit}>
              <label className="input-group"><span className="input-label">კოდი</span><input className="input-field" value={form.code || ''} onChange={(e) => updateForm('code', e.target.value)} required /></label>
              <label className="input-group"><span className="input-label">დასახელება</span><input className="input-field" value={form.name || ''} onChange={(e) => updateForm('name', e.target.value)} required /></label>
              <label className="input-group"><span className="input-label">ათწილადები</span><input className="input-field" type="number" min="0" max="4" value={form.decimal_places ?? ''} onChange={(e) => updateForm('decimal_places', e.target.value)} required /></label>
              {renderFormActions('unit')}
            </form>
          </section>
          <DirectoryTable headers={['კოდი', 'დასახელება', 'სიზუსტე', 'სტატუსი', 'მოქმედება']} rows={units.map((unit) => [
            unit.code,
            unit.name,
            unit.decimal_places,
            <button className="btn btn-outline" type="button" onClick={() => toggleActive('measurement_units', unit)}>{unit.is_active ? 'აქტიური' : 'გათიშული'}</button>,
            <div className="table-actions payroll-directory-actions">{renderEditDeleteActions('unit', unit, unit.name)}</div>,
          ])} />
        </div>
      ) : null}

      {!loading && tab === 'works' ? (
        <div className="two-column payroll-directory-wide">
          <section className="panel">
            <div className="panel-header"><h3>{editing?.kind === 'work' ? 'სამუშაოს რედაქტირება' : 'ახალი სამუშაო'}</h3></div>
            <form className="form-grid" onSubmit={saveWork}>
              <label className="input-group span-2"><span className="input-label">დასახელება</span><input className="input-field" value={form.name || ''} onChange={(e) => updateForm('name', e.target.value)} required /></label>
              <label className="input-group"><span className="input-label">ერთეული</span><select className="input-field" value={form.unit_id || ''} onChange={(e) => updateForm('unit_id', e.target.value)} required><option value="">აირჩიე</option>{units.filter((u) => u.is_active || u.id === form.unit_id).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
              {editing?.kind !== 'work' ? (
                <>
                  <label className="input-group"><span className="input-label">ტარიფი</span><input className="input-field" type="number" min="0" step="0.0001" value={form.rate ?? ''} onChange={(e) => updateForm('rate', e.target.value)} required /></label>
                  <label className="input-group"><span className="input-label">ამოქმედება</span><input className="input-field" type="date" value={form.effective_from || today} onChange={(e) => updateForm('effective_from', e.target.value)} required /></label>
                  <label className="input-group"><span className="input-label">მიზეზი</span><input className="input-field" value={form.reason || ''} onChange={(e) => updateForm('reason', e.target.value)} /></label>
                </>
              ) : null}
              {renderFormActions('work')}
            </form>
          </section>
          <DirectoryTable headers={['სამუშაო', 'ერთეული', 'მოქმედი ტარიფი', 'ამოქმედება', 'მოქმედება']} rows={works.map((work) => [
            work.name,
            work.unit?.name,
            formatRate(currentWorkTariff[work.id]?.rate),
            currentWorkTariff[work.id]?.effective_from || '-',
            <div className="table-actions payroll-directory-actions">
              <button className="btn btn-outline" type="button" onClick={() => addWorkVersion(work)}>ახალი ვერსია</button>
              <button className="btn btn-outline" type="button" onClick={() => toggleActive('work_types', work)}>{work.is_active ? 'გათიშვა' : 'ჩართვა'}</button>
              {renderEditDeleteActions('work', work, work.name)}
            </div>,
          ])} />
        </div>
      ) : null}

      {!loading && tab === 'daily' ? (
        <div className="two-column">
          <section className="panel">
            <div className="panel-header"><h3>{editing?.kind === 'daily' ? 'დღიური ტიპის რედაქტირება' : 'ახალი დღიური ტიპი'}</h3></div>
            <form className="form-grid" onSubmit={saveDaily}>
              <label className="input-group span-3"><span className="input-label">დასახელება</span><input className="input-field" value={form.name || ''} onChange={(e) => updateForm('name', e.target.value)} required /></label>
              {editing?.kind !== 'daily' ? (
                <>
                  <label className="input-group"><span className="input-label">ტარიფი</span><input className="input-field" type="number" min="0" step="0.0001" value={form.rate ?? ''} onChange={(e) => updateForm('rate', e.target.value)} required /></label>
                  <label className="input-group"><span className="input-label">ამოქმედება</span><input className="input-field" type="date" value={form.effective_from || today} onChange={(e) => updateForm('effective_from', e.target.value)} required /></label>
                  <label className="input-group"><span className="input-label">მიზეზი</span><input className="input-field" value={form.reason || ''} onChange={(e) => updateForm('reason', e.target.value)} /></label>
                </>
              ) : null}
              {renderFormActions('daily')}
            </form>
          </section>
          <DirectoryTable headers={['ტიპი', 'მოქმედი ტარიფი', 'ამოქმედება', 'მოქმედება']} rows={dailyTypes.map((type) => [
            type.name,
            formatRate(currentDailyTariff[type.id]?.rate),
            currentDailyTariff[type.id]?.effective_from || '-',
            <div className="table-actions payroll-directory-actions">
              <button className="btn btn-outline" type="button" onClick={() => addDailyVersion(type)}>ახალი ვერსია</button>
              <button className="btn btn-outline" type="button" onClick={() => toggleActive('daily_rate_types', type)}>{type.is_active ? 'გათიშვა' : 'ჩართვა'}</button>
              {renderEditDeleteActions('daily', type, type.name)}
            </div>,
          ])} />
        </div>
      ) : null}

      {!loading && tab === 'individual' ? (
        <>
          <section className="panel">
            <div className="panel-header"><h3>{editing?.kind === 'individual' ? 'ინდივიდუალური ტარიფის რედაქტირება' : 'ინდივიდუალური ტარიფის ახალი ვერსია'}</h3></div>
            <form className="form-grid" onSubmit={saveIndividual}>
              <label className="input-group"><span className="input-label">თანამშრომელი</span><select className="input-field" value={form.employee_id || ''} onChange={(e) => updateForm('employee_id', e.target.value)} required><option value="">აირჩიე</option>{profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></label>
              <label className="input-group"><span className="input-label">ტიპი</span><select className="input-field" value={form.target_kind || 'work'} onChange={(e) => setForm((current) => ({ ...current, target_kind: e.target.value, target_id: '' }))}><option value="work">სამუშაო</option><option value="daily">დღიური</option></select></label>
              <label className="input-group"><span className="input-label">სამუშაო / დღიური</span><select className="input-field" value={form.target_id || ''} onChange={(e) => updateForm('target_id', e.target.value)} required><option value="">აირჩიე</option>{(form.target_kind === 'daily' ? dailyTypes : works).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
              <label className="input-group"><span className="input-label">+ ტარიფი</span><input className="input-field" type="number" step="0.0001" value={form.rate_delta ?? ''} onChange={(e) => updateForm('rate_delta', e.target.value)} required /></label>
              <label className="input-group"><span className="input-label">ამოქმედება</span><input className="input-field" type="date" value={form.effective_from || today} onChange={(e) => updateForm('effective_from', e.target.value)} required /></label>
              {editing?.kind === 'individual' ? (
                <label className="input-group"><span className="input-label">დასრულება</span><input className="input-field" type="date" min={form.effective_from || undefined} value={form.effective_to || ''} onChange={(e) => updateForm('effective_to', e.target.value)} /></label>
              ) : null}
              <label className="input-group"><span className="input-label">მიზეზი</span><input className="input-field" value={form.reason || ''} onChange={(e) => updateForm('reason', e.target.value)} required={Number(form.rate_delta) < 0} /></label>
              {renderFormActions('individual')}
            </form>
          </section>
          <DirectoryTable headers={['თანამშრომელი', 'სამუშაო / დღიური', 'დანამატი', 'ამოქმედება', 'დასრულება', 'მიზეზი', 'მოქმედება']} rows={individualTariffs.map((item) => [
            employeeName(item.employee_id),
            workName(item.work_type_id) || dailyName(item.daily_rate_type_id),
            item.rate_delta,
            item.effective_from,
            item.effective_to || 'მოქმედი',
            item.reason || '-',
            <div className="table-actions payroll-directory-actions">
              {renderEditDeleteActions('individual', item, `${employeeName(item.employee_id)} — ${workName(item.work_type_id) || dailyName(item.daily_rate_type_id)}`)}
            </div>,
          ])} />
        </>
      ) : null}

      {!loading && tab === 'policies' && canManagePolicies ? (
        <div className="two-column">
          <section className="panel">
            <div className="panel-header"><h3>{editing?.kind === 'policy' ? 'პოლიტიკის რედაქტირება' : 'ახალი პოლიტიკა'}</h3></div>
            <form className="form-grid" onSubmit={savePolicy}>
              <label className="input-group"><span className="input-label">საშემოსავლო %</span><input className="input-field" type="number" min="0" max="99.9999" step="0.0001" value={form.income_tax_rate ?? '20'} onChange={(e) => updateForm('income_tax_rate', e.target.value)} required /></label>
              <label className="input-group"><span className="input-label">საპენსიო %</span><input className="input-field" type="number" min="0" max="99.9999" step="0.0001" value={form.pension_rate ?? '2'} onChange={(e) => updateForm('pension_rate', e.target.value)} required /></label>
              <label className="input-group"><span className="input-label">ამოქმედების თვე</span><input className="input-field" type="month" value={form.effective_month || today.slice(0, 7)} onChange={(e) => updateForm('effective_month', e.target.value)} required /></label>
              <label className="input-group span-3"><span className="input-label">მიზეზი</span><input className="input-field" value={form.reason || ''} onChange={(e) => updateForm('reason', e.target.value)} required /></label>
              {renderFormActions('policy')}
            </form>
          </section>
          <DirectoryTable headers={['ამოქმედება', 'საშემოსავლო', 'საპენსიო', 'მიზეზი', 'მოქმედება']} rows={policies.map((policy) => [
            policy.effective_month,
            `${Number(policy.income_tax_rate) * 100}%`,
            `${Number(policy.pension_rate) * 100}%`,
            policy.reason,
            <div className="table-actions payroll-directory-actions">{renderEditDeleteActions('policy', policy, policy.effective_month)}</div>,
          ])} />
        </div>
      ) : null}
    </div>
  );
};

const DirectoryTable = ({ headers, rows }) => (
  <section className="panel">
    <div className="table-responsive">
      <table className="modern-table compact-table">
        <thead><tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr></thead>
        <tbody>{rows.length ? rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell ?? '-'}</td>)}</tr>) : <tr><td className="table-empty-cell" colSpan={headers.length}>ჩანაწერი არ არის</td></tr>}</tbody>
      </table>
    </div>
  </section>
);

export default PayrollDirectory;
