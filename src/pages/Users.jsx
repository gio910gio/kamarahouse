import { useCallback, useEffect, useMemo, useState } from 'react';
import { KeyRound, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import EmptyState from '../components/EmptyState';
import PhoneInput from '../components/PhoneInput';
import { useAuth } from '../context/AuthContext';
import { roleLabels } from '../lib/constants';
import { formatDate } from '../lib/format';
import { formatPhoneDisplay } from '../lib/phone';
import { getNameParts, matchesSelectFilter, matchesTextFilter } from '../lib/tableFilters';
import { supabase } from '../lib/supabaseClient';
import './DataPages.css';

const userInitial = {
  first_name: '',
  last_name: '',
  personal_number: '',
  phone: '',
  email: '',
  role: 'employee',
  is_active: true,
  pension_enrolled: false,
  password: '',
};

const passwordInitial = {
  password: '',
  confirm: '',
};

const initialUserFilters = {
  personal_number: '',
  first_name: '',
  last_name: '',
  phone: '',
  email: '',
  role: '',
  pension_enrolled: '',
  employment_periods: '',
  is_active: '',
  created_at: '',
};

const roleOptions = Object.entries(roleLabels).map(([value, label]) => ({ value, label }));

const createEmptyPeriod = () => ({
  key: `${Date.now()}-${Math.random()}`,
  start_date: '',
  end_date: '',
});

const getProfileEmail = (profile) => profile.email || '';

const formatPeriodDate = (value) => {
  if (!value) return '';

  const [year, month, day] = value.split('-');
  return year && month && day ? `${day}.${month}.${year}` : value;
};

const formatEmploymentPeriod = (period) =>
  `${formatPeriodDate(period.start_date)} - ${period.end_date ? formatPeriodDate(period.end_date) : 'დღემდე'}`;

const getFunctionErrorMessage = async (invokeError, fallback) => {
  if (!invokeError) return fallback;

  if (invokeError.context) {
    try {
      const body = await invokeError.context.json();
      return body.error || invokeError.message || fallback;
    } catch {
      return invokeError.message || fallback;
    }
  }

  return invokeError.message || fallback;
};

const splitRegistryName = (fullName) => {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);

  return {
    firstName: parts[0] || '',
    lastName: parts.length > 1 ? parts[parts.length - 1] : '',
  };
};

const Users = () => {
  const { profile, user } = useAuth();
  const [profiles, setProfiles] = useState([]);
  const [employmentPeriods, setEmploymentPeriods] = useState([]);
  const [filters, setFilters] = useState(initialUserFilters);
  const [form, setForm] = useState(userInitial);
  const [periodForm, setPeriodForm] = useState([]);
  const [modalMode, setModalMode] = useState(null);
  const [selectedProfileId, setSelectedProfileId] = useState(null);
  const [passwordTarget, setPasswordTarget] = useState(null);
  const [passwordForm, setPasswordForm] = useState(passwordInitial);
  const [registryResolvedPersonalNumber, setRegistryResolvedPersonalNumber] = useState('');
  const [registryAttemptedPersonalNumber, setRegistryAttemptedPersonalNumber] = useState('');
  const [registryLoading, setRegistryLoading] = useState(false);
  const [registryMessage, setRegistryMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingProfileId, setDeletingProfileId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const isAdmin = profile?.role === 'admin';

  const periodsByEmployee = useMemo(() => {
    const grouped = new Map();

    employmentPeriods.forEach((period) => {
      const periods = grouped.get(period.employee_id) || [];
      periods.push(period);
      grouped.set(period.employee_id, periods);
    });

    return grouped;
  }, [employmentPeriods]);

  const filteredProfiles = useMemo(
    () =>
      profiles.filter((item) => {
        const { firstName, lastName } = getNameParts(item);
        const email = getProfileEmail(item);
        const phone = formatPhoneDisplay(item.phone) || item.phone;
        const periodsText = (periodsByEmployee.get(item.id) || []).map(formatEmploymentPeriod).join(' ');

        return (
          matchesTextFilter(item.personal_number, filters.personal_number) &&
          matchesTextFilter(firstName, filters.first_name) &&
          matchesTextFilter(lastName, filters.last_name) &&
          matchesTextFilter(phone, filters.phone) &&
          matchesTextFilter(email, filters.email) &&
          matchesSelectFilter(item.role, filters.role) &&
          matchesSelectFilter(item.pension_enrolled ? 'yes' : 'no', filters.pension_enrolled) &&
          matchesTextFilter(periodsText, filters.employment_periods) &&
          matchesSelectFilter(item.is_active ? 'active' : 'inactive', filters.is_active) &&
          matchesTextFilter(formatDate(item.created_at), filters.created_at)
        );
      }),
    [filters, periodsByEmployee, profiles],
  );

  const loadProfiles = async () => {
    setLoading(true);
    setError('');

    const [profilesResult, periodsResult] = await Promise.all([
      supabase.from('profiles').select('*').order('created_at', { ascending: false }),
      supabase
        .from('employee_employment_periods')
        .select('*')
        .order('start_date', { ascending: false }),
    ]);

    const loadError = profilesResult.error || periodsResult.error;

    if (loadError) {
      setError(loadError.message);
      setProfiles([]);
      setEmploymentPeriods([]);
    } else {
      setProfiles(profilesResult.data || []);
      setEmploymentPeriods(periodsResult.data || []);
    }

    setLoading(false);
  };

  useEffect(() => {
    loadProfiles();
  }, []);

  const updateFilter = (field, value) => {
    setFilters((current) => ({ ...current, [field]: value }));
  };

  const updateForm = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const lookupRegistryPerson = useCallback(async (personalNumber) => {
    if (personalNumber.length !== 11) return;

    setRegistryAttemptedPersonalNumber(personalNumber);
    setRegistryLoading(true);
    setRegistryMessage('სამოქალაქო რეესტრში იძებნება...');
    setError('');

    const { data, error: invokeError } = await supabase.functions.invoke('rs-org-info', {
      body: { tin: personalNumber },
    });

    if (invokeError || data?.error || !data?.data?.name) {
      setRegistryResolvedPersonalNumber('');
      setRegistryMessage('');
      setError(
        data?.error ||
          (await getFunctionErrorMessage(invokeError, 'პირადი ნომრით პიროვნება სამოქალაქო რეესტრში ვერ მოიძებნა.')),
      );
      setRegistryLoading(false);
      return;
    }

    const { firstName, lastName } = splitRegistryName(data.data.name);

    if (!firstName || !lastName) {
      setRegistryResolvedPersonalNumber('');
      setRegistryMessage('');
      setError('სამოქალაქო რეესტრიდან სახელი და გვარი სრულად ვერ წამოვიდა.');
      setRegistryLoading(false);
      return;
    }

    setForm((current) => ({
      ...current,
      first_name: firstName,
      last_name: lastName,
    }));
    setRegistryResolvedPersonalNumber(personalNumber);
    setRegistryMessage('სახელი და გვარი შევსებულია სამოქალაქო რეესტრიდან.');
    setRegistryLoading(false);
  }, []);

  useEffect(() => {
    const personalNumber = form.personal_number.trim();

    if (
      !modalMode ||
      personalNumber.length !== 11 ||
      personalNumber === registryResolvedPersonalNumber ||
      personalNumber === registryAttemptedPersonalNumber ||
      registryLoading
    ) {
      return undefined;
    }

    const timeout = window.setTimeout(() => {
      lookupRegistryPerson(personalNumber);
    }, 350);

    return () => window.clearTimeout(timeout);
  }, [
    form.personal_number,
    lookupRegistryPerson,
    modalMode,
    registryLoading,
    registryAttemptedPersonalNumber,
    registryResolvedPersonalNumber,
  ]);

  const updatePersonalNumber = (value) => {
    const personalNumber = value.replace(/\D/g, '').slice(0, 11);

    setForm((current) => ({
      ...current,
      personal_number: personalNumber,
      first_name: personalNumber === registryResolvedPersonalNumber ? current.first_name : '',
      last_name: personalNumber === registryResolvedPersonalNumber ? current.last_name : '',
    }));

    if (personalNumber !== registryResolvedPersonalNumber) {
      setRegistryResolvedPersonalNumber('');
      setRegistryAttemptedPersonalNumber('');
      setRegistryMessage('');
    }
  };

  const openCreateModal = () => {
    if (!isAdmin) return;

    setForm(userInitial);
    setPeriodForm([]);
    setRegistryResolvedPersonalNumber('');
    setRegistryAttemptedPersonalNumber('');
    setRegistryMessage('');
    setSelectedProfileId(null);
    setModalMode('create');
    setError('');
    setMessage('');
  };

  const openEditModal = (item) => {
    if (!isAdmin) return;

    const { firstName, lastName } = getNameParts(item);
    const itemPeriods = periodsByEmployee.get(item.id) || [];

    setForm({
      first_name: firstName,
      last_name: lastName,
      personal_number: item.personal_number || '',
      phone: formatPhoneDisplay(item.phone) || item.phone || '',
      email: getProfileEmail(item),
      role: item.role || 'employee',
      is_active: item.is_active !== false,
      pension_enrolled: item.pension_enrolled === true,
      password: '',
    });
    setPeriodForm(
      itemPeriods.map((period) => ({
        key: period.id,
        start_date: period.start_date || '',
        end_date: period.end_date || '',
      })),
    );
    setRegistryResolvedPersonalNumber(item.personal_number || '');
    setRegistryAttemptedPersonalNumber(item.personal_number || '');
    setRegistryMessage(item.personal_number ? 'სახელი და გვარი მიღებულია სამოქალაქო რეესტრიდან.' : '');
    setSelectedProfileId(item.id);
    setModalMode('edit');
    setError('');
    setMessage('');
  };

  const closeProfileModal = () => {
    if (saving) return;

    setModalMode(null);
    setSelectedProfileId(null);
    setForm(userInitial);
    setPeriodForm([]);
    setRegistryResolvedPersonalNumber('');
    setRegistryAttemptedPersonalNumber('');
    setRegistryMessage('');
    setError('');
  };

  const openPasswordModal = (item) => {
    const canChangePassword = isAdmin || item.id === user?.id;

    if (!canChangePassword) return;

    setPasswordTarget(item);
    setPasswordForm(passwordInitial);
    setError('');
    setMessage('');
  };

  const closePasswordModal = () => {
    if (saving) return;

    setPasswordTarget(null);
    setPasswordForm(passwordInitial);
    setError('');
  };

  const addEmploymentPeriod = () => {
    setPeriodForm((current) => [...current, createEmptyPeriod()]);
  };

  const updateEmploymentPeriod = (key, field, value) => {
    setPeriodForm((current) =>
      current.map((period) => (period.key === key ? { ...period, [field]: value } : period)),
    );
  };

  const removeEmploymentPeriod = (key) => {
    setPeriodForm((current) => current.filter((period) => period.key !== key));
  };

  const validateProfileForm = (requirePassword = false) => {
    const firstName = form.first_name.trim();
    const lastName = form.last_name.trim();
    const personalNumber = form.personal_number.trim();

    if (!personalNumber || personalNumber.length !== 11) {
      return 'პირადი ნომერი 11 ციფრი უნდა იყოს.';
    }

    if (
      !firstName ||
      !lastName ||
      registryResolvedPersonalNumber !== personalNumber
    ) {
      return 'სახელი და გვარი ჯერ სამოქალაქო რეესტრიდან უნდა წამოვიდეს.';
    }

    if (requirePassword && form.password.length < 6) {
      return 'პაროლი მინიმუმ 6 სიმბოლო უნდა იყოს.';
    }

    if (periodForm.some((period) => !period.start_date)) {
      return 'ყველა სამუშაო პერიოდს მოსვლის თარიღი უნდა ჰქონდეს.';
    }

    if (
      periodForm.some(
        (period) => period.end_date && period.start_date && period.end_date < period.start_date,
      )
    ) {
      return 'წასვლის თარიღი მოსვლის თარიღზე ადრე ვერ იქნება.';
    }

    if (periodForm.filter((period) => !period.end_date).length > 1) {
      return 'ერთ თანამშრომელს მხოლოდ ერთი მიმდინარე სამუშაო პერიოდი შეიძლება ჰქონდეს.';
    }

    return '';
  };

  const saveEmploymentPeriods = async (employeeId) =>
    supabase.rpc('replace_employee_employment_periods', {
      employee_id_input: employeeId,
      periods_input: periodForm.map(({ start_date, end_date }) => ({
        start_date,
        end_date: end_date || null,
      })),
    });

  const saveProfile = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');

    const validationError = validateProfileForm(modalMode === 'create');

    if (validationError) {
      setError(validationError);
      setSaving(false);
      return;
    }

    const firstName = form.first_name.trim();
    const lastName = form.last_name.trim();
    const personalNumber = form.personal_number.trim();
    const payload = {
      first_name: firstName,
      last_name: lastName,
      full_name: [firstName, lastName].join(' '),
      personal_number: personalNumber,
      phone: form.phone.trim() || null,
      email: form.email.trim() || null,
      role: form.role,
      is_active: form.is_active,
      pension_enrolled: form.pension_enrolled,
    };

    if (modalMode === 'create') {
      const { data, error: invokeError } = await supabase.functions.invoke('user-admin', {
        body: {
          action: 'createUser',
          user: {
            ...payload,
            password: form.password,
          },
        },
      });

      if (invokeError || data?.error || !data?.userId) {
        setError(data?.error || (await getFunctionErrorMessage(invokeError, 'თანამშრომელი ვერ შეიქმნა.')));
        setSaving(false);
        return;
      }

      const { error: periodsError } = await saveEmploymentPeriods(data.userId);

      if (periodsError) {
        setError(`თანამშრომელი დაემატა, მაგრამ სამუშაო პერიოდები ვერ შეინახა: ${periodsError.message}`);
        setModalMode(null);
        await loadProfiles();
        setSaving(false);
        return;
      }

      setMessage('თანამშრომელი დაემატა.');
      setModalMode(null);
      setForm(userInitial);
      setPeriodForm([]);
      await loadProfiles();
      setSaving(false);
      return;
    }

    const { error: saveError } = await supabase
      .from('profiles')
      .update(payload)
      .eq('id', selectedProfileId);

    if (saveError) {
      setError(saveError.message);
      setSaving(false);
      return;
    }

    const { error: periodsError } = await saveEmploymentPeriods(selectedProfileId);

    if (periodsError) {
      setError(periodsError.message);
      setSaving(false);
      return;
    }

    setMessage('თანამშრომელი განახლდა.');
    setModalMode(null);
    setSelectedProfileId(null);
    setForm(userInitial);
    setPeriodForm([]);
    await loadProfiles();
    setSaving(false);
  };

  const savePassword = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');

    if (!passwordTarget) {
      setError('თანამშრომელი არჩეული არ არის.');
      setSaving(false);
      return;
    }

    if (passwordForm.password.length < 6) {
      setError('პაროლი მინიმუმ 6 სიმბოლო უნდა იყოს.');
      setSaving(false);
      return;
    }

    if (passwordForm.password !== passwordForm.confirm) {
      setError('პაროლი და გამეორება არ ემთხვევა.');
      setSaving(false);
      return;
    }

    if (!isAdmin && passwordTarget.id === user?.id) {
      const { error: passwordError } = await supabase.auth.updateUser({ password: passwordForm.password });

      if (passwordError) {
        setError(passwordError.message);
      } else {
        setMessage('პაროლი შეიცვალა.');
        setPasswordTarget(null);
        setPasswordForm(passwordInitial);
      }

      setSaving(false);
      return;
    }

    const { data, error: invokeError } = await supabase.functions.invoke('user-admin', {
      body: {
        action: 'setPassword',
        userId: passwordTarget.id,
        password: passwordForm.password,
      },
    });

    if (invokeError || data?.error) {
      setError(data?.error || (await getFunctionErrorMessage(invokeError, 'პაროლი ვერ შეიცვალა.')));
    } else {
      setMessage('პაროლი შეიცვალა.');
      setPasswordTarget(null);
      setPasswordForm(passwordInitial);
    }

    setSaving(false);
  };

  const deleteProfile = async (item) => {
    if (!isAdmin) return;

    setError('');
    setMessage('');

    if (item.id === user?.id) {
      setError('საკუთარ პროფილს ვერ გათიშავ.');
      return;
    }

    const confirmed = window.confirm(`გაითიშოს თანამშრომელი "${item.full_name}"?`);

    if (!confirmed) return;

    setDeletingProfileId(item.id);

    const { error: deleteError } = await supabase
      .from('profiles')
      .update({ is_active: false })
      .eq('id', item.id);

    if (deleteError) {
      setError(deleteError.message);
    } else {
      setMessage('თანამშრომელი გაითიშა.');
      await loadProfiles();
    }

    setDeletingProfileId(null);
  };

  return (
    <>
      <div className="page-shell animate-fade-in">
        <div className="page-heading users-page-actions">
          <div className="action-row">
            {isAdmin ? (
              <button className="btn btn-primary" type="button" onClick={openCreateModal}>
                <Plus size={16} />
                ახალი თანამშრომელი
              </button>
            ) : null}
            <button className="btn btn-outline" type="button" onClick={loadProfiles}>
              <RefreshCw size={16} />
              განახლება
            </button>
          </div>
        </div>

        {!modalMode && !passwordTarget && error ? <div className="form-error">{error}</div> : null}
        {message ? <div className="form-success">{message}</div> : null}

        <section className="panel">
          <div className="panel-header">
            <h3>თანამშრომლები</h3>
            <span className="muted">{filteredProfiles.length} ჩანაწერი</span>
          </div>
          <div className="table-responsive">
            {loading ? (
              <EmptyState title="იტვირთება" description="თანამშრომლების სია იტვირთება." />
            ) : profiles.length === 0 ? (
              <EmptyState title="თანამშრომლები არ ჩანს" description="თანამშრომლის პროფილი ვერ მოიძებნა." />
            ) : (
              <table className="modern-table compact-table users-table">
                <colgroup>
                  <col className="users-col-personal" />
                  <col className="users-col-first-name" />
                  <col className="users-col-last-name" />
                  <col className="users-col-phone" />
                  <col className="users-col-email" />
                  <col className="users-col-role" />
                  <col className="users-col-pension" />
                  <col className="users-col-periods" />
                  <col className="users-col-status" />
                  <col className="users-col-created" />
                  <col className="users-col-actions" />
                </colgroup>
                <thead>
                  <tr>
                    <th>პირადი ნომერი</th>
                    <th>სახელი</th>
                    <th>გვარი</th>
                    <th>ტელეფონი</th>
                    <th>მეილი</th>
                    <th>როლი</th>
                    <th>საპენსიო</th>
                    <th>მუშაობის პერიოდები</th>
                    <th>სტატუსი</th>
                    <th>შექმნა</th>
                    <th></th>
                  </tr>
                  <tr className="table-filter-row">
                    <th>
                      <input
                        className="table-filter-input"
                        value={filters.personal_number}
                        onChange={(event) => updateFilter('personal_number', event.target.value)}
                        placeholder="ფილტრი"
                      />
                    </th>
                    <th>
                      <input
                        className="table-filter-input"
                        value={filters.first_name}
                        onChange={(event) => updateFilter('first_name', event.target.value)}
                        placeholder="ფილტრი"
                      />
                    </th>
                    <th>
                      <input
                        className="table-filter-input"
                        value={filters.last_name}
                        onChange={(event) => updateFilter('last_name', event.target.value)}
                        placeholder="ფილტრი"
                      />
                    </th>
                    <th>
                      <input
                        className="table-filter-input"
                        value={filters.phone}
                        onChange={(event) => updateFilter('phone', event.target.value)}
                        placeholder="ფილტრი"
                      />
                    </th>
                    <th>
                      <input
                        className="table-filter-input"
                        value={filters.email}
                        onChange={(event) => updateFilter('email', event.target.value)}
                        placeholder="ფილტრი"
                      />
                    </th>
                    <th>
                      <select
                        className="table-filter-input"
                        value={filters.role}
                        onChange={(event) => updateFilter('role', event.target.value)}
                      >
                        <option value="">ყველა</option>
                        {roleOptions.map((role) => (
                          <option key={role.value} value={role.value}>
                            {role.label}
                          </option>
                        ))}
                      </select>
                    </th>
                    <th>
                      <select
                        className="table-filter-input"
                        value={filters.pension_enrolled}
                        onChange={(event) => updateFilter('pension_enrolled', event.target.value)}
                      >
                        <option value="">ყველა</option>
                        <option value="yes">დიახ</option>
                        <option value="no">არა</option>
                      </select>
                    </th>
                    <th>
                      <input
                        className="table-filter-input"
                        value={filters.employment_periods}
                        onChange={(event) => updateFilter('employment_periods', event.target.value)}
                        placeholder="ფილტრი"
                      />
                    </th>
                    <th>
                      <select
                        className="table-filter-input"
                        value={filters.is_active}
                        onChange={(event) => updateFilter('is_active', event.target.value)}
                      >
                        <option value="">ყველა</option>
                        <option value="active">აქტიური</option>
                        <option value="inactive">გათიშული</option>
                      </select>
                    </th>
                    <th>
                      <input
                        className="table-filter-input"
                        value={filters.created_at}
                        onChange={(event) => updateFilter('created_at', event.target.value)}
                        placeholder="ფილტრი"
                      />
                    </th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {filteredProfiles.length === 0 ? (
                    <tr>
                      <td colSpan="11" className="table-empty-cell">
                        ჩანაწერი ვერ მოიძებნა
                      </td>
                    </tr>
                  ) : (
                    filteredProfiles.map((item) => {
                      const { firstName, lastName } = getNameParts(item);
                      const canChangePassword = isAdmin || item.id === user?.id;
                      const itemPeriods = periodsByEmployee.get(item.id) || [];

                      return (
                        <tr key={item.id}>
                          <td>{item.personal_number || '-'}</td>
                          <td>{firstName || '-'}</td>
                          <td>{lastName || '-'}</td>
                          <td>{formatPhoneDisplay(item.phone) || item.phone || '-'}</td>
                          <td className="truncate-cell" title={getProfileEmail(item) || ''}>
                            {getProfileEmail(item) || '-'}
                          </td>
                          <td>{roleLabels[item.role] || item.role}</td>
                          <td>{item.pension_enrolled ? 'დიახ' : 'არა'}</td>
                          <td>
                            {itemPeriods.length > 0 ? (
                              <div className="employee-period-list">
                                {itemPeriods.map((period) => (
                                  <span key={period.id}>{formatEmploymentPeriod(period)}</span>
                                ))}
                              </div>
                            ) : (
                              '-'
                            )}
                          </td>
                          <td>{item.is_active ? 'აქტიური' : 'გათიშული'}</td>
                          <td>{formatDate(item.created_at)}</td>
                          <td>
                            <div className="table-actions">
                              {canChangePassword ? (
                                <button
                                  className="icon-button"
                                  type="button"
                                  onClick={() => openPasswordModal(item)}
                                  aria-label="პაროლის შეცვლა"
                                  title="პაროლის შეცვლა"
                                >
                                  <KeyRound size={16} />
                                </button>
                              ) : null}
                              {isAdmin ? (
                                <>
                                  <button
                                    className="icon-button"
                                    type="button"
                                    onClick={() => openEditModal(item)}
                                    aria-label="რედაქტირება"
                                    title="რედაქტირება"
                                  >
                                    <Pencil size={16} />
                                  </button>
                                  <button
                                    className="icon-button danger-icon"
                                    type="button"
                                    onClick={() => deleteProfile(item)}
                                    disabled={deletingProfileId === item.id || item.is_active === false}
                                    aria-label="გათიშვა"
                                    title="გათიშვა"
                                  >
                                    <Trash2 size={16} />
                                  </button>
                                </>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </div>

      {modalMode ? (
        <div className="modal-backdrop" role="presentation" onMouseDown={closeProfileModal}>
          <section
            className="modal-panel employee-modal-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-user-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <h3 id="edit-user-title">
                {modalMode === 'create' ? 'ახალი თანამშრომელი' : 'თანამშრომლის რედაქტირება'}
              </h3>
              <button className="icon-button" type="button" onClick={closeProfileModal} aria-label="დახურვა">
                <X size={18} />
              </button>
            </div>

            <div className="modal-body">
              {error ? <div className="form-error">{error}</div> : null}

              <form className="form-grid" onSubmit={saveProfile}>
                <label className="input-group">
                  <span className="input-label">პირადი ნომერი</span>
                  <div className="employee-registry-input">
                    <input
                      className="input-field"
                      value={form.personal_number}
                      onChange={(event) => updatePersonalNumber(event.target.value)}
                      inputMode="numeric"
                      required
                    />
                    <button
                      className="icon-button"
                      type="button"
                      onClick={() => lookupRegistryPerson(form.personal_number.trim())}
                      disabled={form.personal_number.trim().length !== 11 || registryLoading}
                      aria-label="სამოქალაქო რეესტრში ძებნა"
                      title="სამოქალაქო რეესტრში ძებნა"
                    >
                      <RefreshCw size={16} className={registryLoading ? 'spin' : ''} />
                    </button>
                  </div>
                  {registryMessage ? <small className="field-hint">{registryMessage}</small> : null}
                </label>

                <label className="input-group">
                  <span className="input-label">სახელი</span>
                  <div className="readonly-field">{form.first_name || 'რეესტრიდან შეივსება'}</div>
                </label>

                <label className="input-group">
                  <span className="input-label">გვარი</span>
                  <div className="readonly-field">{form.last_name || 'რეესტრიდან შეივსება'}</div>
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
                  <span className="input-label">როლი</span>
                  <select
                    className="input-field"
                    value={form.role}
                    onChange={(event) => updateForm('role', event.target.value)}
                  >
                    {roleOptions.map((role) => (
                      <option key={role.value} value={role.value}>
                        {role.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="input-group">
                  <span className="input-label">საპენსიო</span>
                  <select
                    className="input-field"
                    value={form.pension_enrolled ? 'yes' : 'no'}
                    onChange={(event) => updateForm('pension_enrolled', event.target.value === 'yes')}
                  >
                    <option value="no">არა</option>
                    <option value="yes">დიახ</option>
                  </select>
                </label>

                <label className="input-group">
                  <span className="input-label">სტატუსი</span>
                  <select
                    className="input-field"
                    value={form.is_active ? 'active' : 'inactive'}
                    onChange={(event) => updateForm('is_active', event.target.value === 'active')}
                  >
                    <option value="active">აქტიური</option>
                    <option value="inactive">გათიშული</option>
                  </select>
                </label>

                {modalMode === 'create' ? (
                  <label className="input-group">
                    <span className="input-label">პაროლი</span>
                    <input
                      className="input-field"
                      type="password"
                      value={form.password}
                      onChange={(event) => updateForm('password', event.target.value)}
                      required
                    />
                  </label>
                ) : null}

                <div className="employee-periods-editor span-3">
                  <div className="employee-periods-header">
                    <div>
                      <strong>ჩემთან მუშაობის პერიოდები</strong>
                      <span>სტაჟი არ ითვლება; ინახება მხოლოდ მოსვლისა და წასვლის თარიღები.</span>
                    </div>
                    <button className="btn btn-outline" type="button" onClick={addEmploymentPeriod}>
                      <Plus size={16} />
                      პერიოდის დამატება
                    </button>
                  </div>

                  {periodForm.length === 0 ? (
                    <div className="employee-period-empty">სამუშაო პერიოდი ჯერ დამატებული არ არის.</div>
                  ) : (
                    <div className="employee-period-rows">
                      {periodForm.map((period, index) => (
                        <div className="employee-period-row" key={period.key}>
                          <span className="employee-period-number">{index + 1}</span>
                          <label className="input-group">
                            <span className="input-label">მოსვლის თარიღი</span>
                            <input
                              className="input-field"
                              type="date"
                              value={period.start_date}
                              onChange={(event) =>
                                updateEmploymentPeriod(period.key, 'start_date', event.target.value)
                              }
                              required
                            />
                          </label>
                          <label className="input-group">
                            <span className="input-label">წასვლის თარიღი</span>
                            <input
                              className="input-field"
                              type="date"
                              value={period.end_date}
                              min={period.start_date || undefined}
                              onChange={(event) =>
                                updateEmploymentPeriod(period.key, 'end_date', event.target.value)
                              }
                            />
                            <small className="field-hint">ცარიელი ნიშნავს: დღემდე</small>
                          </label>
                          <button
                            className="icon-button danger-icon"
                            type="button"
                            onClick={() => removeEmploymentPeriod(period.key)}
                            aria-label="პერიოდის წაშლა"
                            title="პერიოდის წაშლა"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="modal-actions span-3">
                  <button className="btn btn-outline" type="button" onClick={closeProfileModal} disabled={saving}>
                    გაუქმება
                  </button>
                  <button className="btn btn-primary" type="submit" disabled={saving || registryLoading}>
                    {saving ? 'ინახება...' : 'შენახვა'}
                  </button>
                </div>
              </form>
            </div>
          </section>
        </div>
      ) : null}

      {passwordTarget ? (
        <div className="modal-backdrop" role="presentation" onMouseDown={closePasswordModal}>
          <section
            className="modal-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="password-user-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <h3 id="password-user-title">პაროლის შეცვლა</h3>
              <button className="icon-button" type="button" onClick={closePasswordModal} aria-label="დახურვა">
                <X size={18} />
              </button>
            </div>

            <div className="modal-body">
              {error ? <div className="form-error">{error}</div> : null}

              <form className="form-grid" onSubmit={savePassword}>
                <label className="input-group span-3">
                  <span className="input-label">თანამშრომელი</span>
                  <div className="readonly-field">{passwordTarget.full_name}</div>
                </label>

                <label className="input-group">
                  <span className="input-label">ახალი პაროლი</span>
                  <input
                    className="input-field"
                    type="password"
                    value={passwordForm.password}
                    onChange={(event) =>
                      setPasswordForm((current) => ({ ...current, password: event.target.value }))
                    }
                    required
                  />
                </label>

                <label className="input-group">
                  <span className="input-label">გამეორება</span>
                  <input
                    className="input-field"
                    type="password"
                    value={passwordForm.confirm}
                    onChange={(event) =>
                      setPasswordForm((current) => ({ ...current, confirm: event.target.value }))
                    }
                    required
                  />
                </label>

                <div className="modal-actions span-3">
                  <button className="btn btn-outline" type="button" onClick={closePasswordModal} disabled={saving}>
                    გაუქმება
                  </button>
                  <button className="btn btn-primary" type="submit" disabled={saving}>
                    {saving ? 'ინახება...' : 'შეცვლა'}
                  </button>
                </div>
              </form>
            </div>
          </section>
        </div>
      ) : null}
    </>
  );
};

export default Users;
