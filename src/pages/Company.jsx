import { useEffect, useState } from 'react';
import { Building2, RefreshCw, Save } from 'lucide-react';
import EmptyState from '../components/EmptyState';
import PhoneInput from '../components/PhoneInput';
import { useAuth } from '../context/AuthContext';
import { formatDateTime } from '../lib/format';
import { formatPhoneDisplay } from '../lib/phone';
import { supabase } from '../lib/supabaseClient';
import './DataPages.css';

const companyInitial = {
  name: '',
  identification_number: '',
  vat_status: '',
  legal_address: '',
  actual_address: '',
  phone: '',
  email: '',
  website: '',
  director_name: '',
  bank_name: '',
  bank_account: '',
  comment: '',
};

const vatOptions = [
  { value: 'vat', label: 'დღგ' },
  { value: 'exempt', label: 'განთავისუფლებული' },
  { value: 'zero', label: 'ნულოვანი' },
];

const Company = () => {
  const { profile, user } = useAuth();
  const [form, setForm] = useState(companyInitial);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const isAdmin = profile?.role === 'admin';

  const loadCompany = async () => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');

    const { data, error: loadError } = await supabase
      .from('company_profile')
      .select('*')
      .eq('id', 1)
      .maybeSingle();

    if (loadError) {
      setError(loadError.message);
    } else {
      setForm({
        name: data?.name || '',
        identification_number: data?.identification_number || '',
        vat_status: data?.vat_status || '',
        legal_address: data?.legal_address || '',
        actual_address: data?.actual_address || '',
        phone: formatPhoneDisplay(data?.phone) || data?.phone || '',
        email: data?.email || '',
        website: data?.website || '',
        director_name: data?.director_name || '',
        bank_name: data?.bank_name || '',
        bank_account: data?.bank_account || '',
        comment: data?.comment || '',
      });
      setLastUpdatedAt(data?.updated_at || null);
    }

    setLoading(false);
  };

  useEffect(() => {
    loadCompany();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  const updateForm = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const saveCompany = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');

    if (!form.name.trim()) {
      setError('კომპანიის დასახელება სავალდებულოა.');
      setSaving(false);
      return;
    }

    const payload = {
      id: 1,
      name: form.name.trim(),
      identification_number: form.identification_number.trim() || null,
      vat_status: form.vat_status || null,
      legal_address: form.legal_address.trim() || null,
      actual_address: form.actual_address.trim() || null,
      phone: form.phone.trim() || null,
      email: form.email.trim() || null,
      website: form.website.trim() || null,
      director_name: form.director_name.trim() || null,
      bank_name: form.bank_name.trim() || null,
      bank_account: form.bank_account.trim() || null,
      comment: form.comment.trim() || null,
      updated_by: user?.id || null,
    };

    const { data, error: saveError } = await supabase
      .from('company_profile')
      .upsert(payload, { onConflict: 'id' })
      .select('updated_at')
      .single();

    if (saveError) {
      setError(saveError.message);
    } else {
      setMessage('კომპანიის ინფორმაცია შეინახა.');
      setLastUpdatedAt(data?.updated_at || new Date().toISOString());
    }

    setSaving(false);
  };

  if (!isAdmin) {
    return (
      <div className="page-shell animate-fade-in">
        <section className="panel">
          <EmptyState
            title="უფლება არ გაქვს"
            description="კომპანიის ინფორმაციის შევსება მხოლოდ მთავარ ადმინს შეუძლია."
          />
        </section>
      </div>
    );
  }

  return (
    <div className="page-shell animate-fade-in">
      <div className="page-heading">
        <div>
          <h2>კომპანიის ინფორმაცია</h2>
          <p>ჩვენი კომპანიის რეკვიზიტები და საკონტაქტო ინფორმაცია.</p>
        </div>
        <button className="btn btn-outline" type="button" onClick={loadCompany}>
          <RefreshCw size={16} />
          განახლება
        </button>
      </div>

      {error ? <div className="form-error">{error}</div> : null}
      {message ? <div className="form-success">{message}</div> : null}

      <section className="panel">
        <div className="panel-header">
          <div>
            <h3>რეკვიზიტები</h3>
            {lastUpdatedAt ? <span className="muted">ბოლო განახლება: {formatDateTime(lastUpdatedAt)}</span> : null}
          </div>
          <Building2 size={20} />
        </div>
        <div className="panel-body">
          {loading ? (
            <EmptyState title="იტვირთება" description="კომპანიის ინფორმაცია იტვირთება." />
          ) : (
            <form className="form-grid" onSubmit={saveCompany}>
              <label className="input-group">
                <span className="input-label">ს/ნ</span>
                <input
                  className="input-field"
                  value={form.identification_number}
                  onChange={(event) => updateForm('identification_number', event.target.value.replace(/\D/g, '').slice(0, 11))}
                  placeholder="9 ან 11 ციფრი"
                />
              </label>

              <label className="input-group span-2">
                <span className="input-label">დასახელება</span>
                <input
                  className="input-field"
                  value={form.name}
                  onChange={(event) => updateForm('name', event.target.value)}
                  required
                />
              </label>

              <label className="input-group">
                <span className="input-label">დღგ სტატუსი</span>
                <select className="input-field" value={form.vat_status} onChange={(event) => updateForm('vat_status', event.target.value)}>
                  <option value="">აირჩიე სტატუსი</option>
                  {vatOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="input-group">
                <span className="input-label">ტელეფონი</span>
                <PhoneInput value={form.phone} onChange={(value) => updateForm('phone', value)} />
              </label>

              <label className="input-group">
                <span className="input-label">მეილი</span>
                <input
                  className="input-field"
                  type="email"
                  value={form.email}
                  onChange={(event) => updateForm('email', event.target.value)}
                />
              </label>

              <label className="input-group">
                <span className="input-label">დირექტორი</span>
                <input
                  className="input-field"
                  value={form.director_name}
                  onChange={(event) => updateForm('director_name', event.target.value)}
                />
              </label>

              <label className="input-group span-2">
                <span className="input-label">იურიდიული მისამართი</span>
                <input
                  className="input-field"
                  value={form.legal_address}
                  onChange={(event) => updateForm('legal_address', event.target.value)}
                />
              </label>

              <label className="input-group span-3">
                <span className="input-label">ფაქტობრივი მისამართი</span>
                <input
                  className="input-field"
                  value={form.actual_address}
                  onChange={(event) => updateForm('actual_address', event.target.value)}
                />
              </label>

              <label className="input-group">
                <span className="input-label">ბანკი</span>
                <input
                  className="input-field"
                  value={form.bank_name}
                  onChange={(event) => updateForm('bank_name', event.target.value)}
                />
              </label>

              <label className="input-group span-2">
                <span className="input-label">ანგარიშის ნომერი</span>
                <input
                  className="input-field"
                  value={form.bank_account}
                  onChange={(event) => updateForm('bank_account', event.target.value)}
                />
              </label>

              <label className="input-group span-3">
                <span className="input-label">ვებგვერდი</span>
                <input
                  className="input-field"
                  value={form.website}
                  onChange={(event) => updateForm('website', event.target.value)}
                />
              </label>

              <label className="input-group span-3">
                <span className="input-label">კომენტარი</span>
                <textarea
                  className="input-field"
                  rows="3"
                  value={form.comment}
                  onChange={(event) => updateForm('comment', event.target.value)}
                />
              </label>

              <div className="modal-actions span-3">
                <button className="btn btn-primary" type="submit" disabled={saving}>
                  <Save size={16} />
                  {saving ? 'ინახება...' : 'შენახვა'}
                </button>
              </div>
            </form>
          )}
        </div>
      </section>
    </div>
  );
};

export default Company;
