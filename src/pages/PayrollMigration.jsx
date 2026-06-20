import { useEffect, useMemo, useState } from 'react';
import { Check, FileSpreadsheet, RefreshCw, Upload } from 'lucide-react';
import EmptyState from '../components/EmptyState';
import { useAuth } from '../context/AuthContext';
import { formatDateTime, formatMoney } from '../lib/format';
import { payrollErrorMessage } from '../lib/payroll';
import { parseHistoricalWorkbook } from '../lib/payrollMigration';
import { supabase } from '../lib/supabaseClient';
import './DataPages.css';
import './Payroll.css';

const stepDefinitions = [
  { id: 1, label: '1. ფაილის ატვირთვა' },
  { id: 2, label: '2. თანამშრომლების mapping' },
  { id: 3, label: '3. სამუშაოების mapping' },
  { id: 4, label: '4. რეკონსილიაცია' },
  { id: 5, label: '5. დადასტურება და commit' },
];

const migrationStatusLabels = {
  staged: 'ჩატვირთულია',
  mapped: 'mapping-ი მზადაა',
  reconciled: 'reconciled',
  committing: 'მუშავდება...',
  committed: 'commit-ი დასრულდა',
  failed: 'ჩავარდა',
};

const PayrollMigration = () => {
  const { profile } = useAuth();
  const [imports, setImports] = useState([]);
  const [importId, setImportId] = useState('');
  const [importInfo, setImportInfo] = useState(null);
  const [employees, setEmployees] = useState([]);
  const [workTypes, setWorkTypes] = useState([]);
  const [exceptions, setExceptions] = useState([]);
  const [reconciliation, setReconciliation] = useState([]);
  const [profilesList, setProfilesList] = useState([]);
  const [systemWorkTypes, setSystemWorkTypes] = useState([]);
  const [systemUnits, setSystemUnits] = useState([]);
  const [parsing, setParsing] = useState(false);
  const [staging, setStaging] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const isAdmin = profile?.role === 'admin';

  const loadImports = async () => {
    const { data, error: loadError } = await supabase
      .from('payroll_historical_imports')
      .select('*')
      .order('created_at', { ascending: false });
    if (loadError) setError(payrollErrorMessage(loadError));
    else setImports(data || []);
  };

  const loadReferences = async () => {
    const [profilesResult, worksResult, unitsResult] = await Promise.all([
      supabase.from('profiles').select('id, full_name, personal_number').order('full_name'),
      supabase.from('work_types').select('id, name, unit_id, is_active').order('name'),
      supabase.from('measurement_units').select('id, code, name, is_active').order('name'),
    ]);
    if (profilesResult.error || worksResult.error || unitsResult.error) {
      setError(payrollErrorMessage(profilesResult.error || worksResult.error || unitsResult.error));
      return;
    }
    setProfilesList(profilesResult.data || []);
    setSystemWorkTypes(worksResult.data || []);
    setSystemUnits(unitsResult.data || []);
  };

  const loadImportDetail = async (id) => {
    if (!id) {
      setImportInfo(null);
      setEmployees([]);
      setWorkTypes([]);
      setExceptions([]);
      setReconciliation([]);
      return;
    }
    const [infoResult, employeesResult, worksResult, exceptionsResult, reconResult] = await Promise.all([
      supabase.from('payroll_historical_imports').select('*').eq('id', id).single(),
      supabase.from('payroll_historical_employees').select('*').eq('import_id', id).order('excel_full_name'),
      supabase.from('payroll_historical_work_types').select('*').eq('import_id', id).order('excel_description'),
      supabase.from('payroll_historical_exceptions').select('*').eq('import_id', id).order('created_at'),
      supabase.from('payroll_historical_reconciliation').select('*').eq('import_id', id).order('year').order('month'),
    ]);
    const loadError =
      infoResult.error || employeesResult.error || worksResult.error || exceptionsResult.error || reconResult.error;
    if (loadError) {
      setError(payrollErrorMessage(loadError));
      return;
    }
    setImportInfo(infoResult.data);
    setEmployees(employeesResult.data || []);
    setWorkTypes(worksResult.data || []);
    setExceptions(exceptionsResult.data || []);
    setReconciliation(reconResult.data || []);
  };

  useEffect(() => {
    if (isAdmin) {
      loadImports();
      loadReferences();
    }
  }, [isAdmin]);

  useEffect(() => {
    loadImportDetail(importId);
  }, [importId]);

  const handleFile = async (file) => {
    if (!file) return;
    setParsing(true);
    setError('');
    setMessage('');
    try {
      const payload = await parseHistoricalWorkbook(file);
      setStaging(true);
      const { data, error: stageError } = await supabase.rpc('stage_payroll_historical_import', { payload });
      if (stageError) throw stageError;
      setMessage(`Excel ფაილი ჩაიტვირთა. ${data.totals.journal_rows} ჟურნალის რიგი.`);
      await loadImports();
      setImportId(data.import_id);
    } catch (parseError) {
      setError(payrollErrorMessage(parseError, parseError.message));
    } finally {
      setParsing(false);
      setStaging(false);
    }
  };

  const mapEmployee = async (historicalId, profileId) => {
    const { error: mapError } = await supabase.rpc('map_payroll_historical_employee', {
      historical_employee_id_input: historicalId,
      profile_id_input: profileId || null,
    });
    if (mapError) setError(payrollErrorMessage(mapError));
    else await loadImportDetail(importId);
  };

  const mapWorkType = async (historicalId, workTypeId, unitId, createAsNew) => {
    const { error: mapError } = await supabase.rpc('map_payroll_historical_work_type', {
      historical_work_type_id_input: historicalId,
      work_type_id_input: workTypeId || null,
      unit_id_input: unitId || null,
      create_as_new_input: createAsNew,
    });
    if (mapError) setError(payrollErrorMessage(mapError));
    else await loadImportDetail(importId);
  };

  const recompute = async () => {
    setReconciling(true);
    setError('');
    const { error: reconError } = await supabase.rpc('recompute_payroll_historical_reconciliation', {
      import_id_input: importId,
    });
    if (reconError) setError(payrollErrorMessage(reconError));
    else {
      setMessage('რეკონსილიაცია გადათვალდა.');
      await loadImportDetail(importId);
      await loadImports();
    }
    setReconciling(false);
  };

  const signOff = async () => {
    const { error: signError } = await supabase.rpc('signoff_payroll_historical_import', {
      import_id_input: importId,
    });
    if (signError) setError(payrollErrorMessage(signError));
    else {
      setMessage('Sign-off დაფიქსირდა. შეგიძლია commit.');
      await loadImportDetail(importId);
      await loadImports();
    }
  };

  const commit = async () => {
    if (!window.confirm('გაგრძელდეს? Commit ერთ ტრანზაქციაში დაამატებს ყველა ჟურნალის რიგსა და დახურულ თვეებს.')) return;
    setCommitting(true);
    setError('');
    const { error: commitError } = await supabase.rpc('commit_payroll_historical_import', {
      import_id_input: importId,
    });
    if (commitError) setError(payrollErrorMessage(commitError));
    else {
      setMessage('Commit-ი წარმატებით დასრულდა.');
      await loadImportDetail(importId);
      await loadImports();
    }
    setCommitting(false);
  };

  const status = importInfo?.status;
  const currentStep = useMemo(() => {
    if (!importInfo) return 1;
    if (status === 'committed') return 5;
    if (status === 'reconciled' && importInfo.signed_off) return 5;
    if (status === 'reconciled') return 4;
    if (employees.some((row) => row.status !== 'mapped')) return 2;
    if (workTypes.some((row) => row.resolved_unit_id === null)) return 3;
    return 4;
  }, [importInfo, status, employees, workTypes]);

  if (!isAdmin) {
    return (
      <section className="panel">
        <EmptyState title="წვდომა შეზღუდულია" description="ისტორიული მიგრაცია მხოლოდ ადმინისთვისაა." />
      </section>
    );
  }

  return (
    <div className="page-shell animate-fade-in payroll-page">
      <div className="page-heading">
        <div>
          <h2>ისტორიული Excel მიგრაცია</h2>
          <p>დოკ. v1.2 თავი 31. ჟურნალის, ტარიფების, თვის snapshot-ების ერთჯერადი იმპორტი.</p>
        </div>
        <button className="btn btn-outline" type="button" onClick={loadImports}>
          <RefreshCw size={16} />
          განახლება
        </button>
      </div>

      {error ? <div className="form-error">{error}</div> : null}
      {message ? <div className="form-success">{message}</div> : null}

      <section className="panel">
        <div className="panel-header">
          <h3>ბაჩები</h3>
          <span className="muted">{imports.length} ჩანაწერი</span>
        </div>
        <div className="table-responsive">
          <table className="modern-table compact-table">
            <thead>
              <tr>
                <th>ფაილი</th>
                <th>სტატუსი</th>
                <th>ჩამოტვირთული რიგები</th>
                <th>გამონაკლისები</th>
                <th>Sign-off</th>
                <th>შექმნა</th>
                <th>Commit</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {imports.length === 0 ? (
                <tr><td className="table-empty-cell" colSpan="8">ბაჩი ჯერ არ არის</td></tr>
              ) : (
                imports.map((item) => (
                  <tr key={item.id} className={item.id === importId ? 'selected-row' : ''}>
                    <td>{item.file_name}</td>
                    <td><span className="status-pill status-info">{migrationStatusLabels[item.status] || item.status}</span></td>
                    <td>{item.totals?.journal_rows || 0}</td>
                    <td>{item.exceptions_count}</td>
                    <td>{item.signed_off ? 'დიახ' : 'არა'}</td>
                    <td>{formatDateTime(item.created_at)}</td>
                    <td>{formatDateTime(item.committed_at)}</td>
                    <td>
                      <button className="btn btn-outline" type="button" onClick={() => setImportId(item.id)}>
                        არჩევა
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h3>{stepDefinitions[currentStep - 1]?.label || 'ნაბიჯი'}</h3>
          <div className="payroll-migration-steps">
            {stepDefinitions.map((step) => (
              <span
                key={step.id}
                className={`status-pill ${step.id < currentStep ? 'status-success' : step.id === currentStep ? 'status-info' : 'status-muted'}`}
              >
                {step.id < currentStep ? <Check size={12} /> : null}
                {step.label}
              </span>
            ))}
          </div>
        </div>

        <div className="panel-body">
          {currentStep === 1 ? (
            <div className="excel-import-layout">
              <label className="excel-drop-zone">
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  disabled={parsing || staging}
                  onChange={(event) => handleFile(event.target.files?.[0])}
                />
                <span className="excel-drop-icon">
                  <Upload size={22} />
                </span>
                <span className="excel-drop-title">
                  {parsing ? 'მუშავდება Excel...' : staging ? 'staging...' : 'აირჩიე Excel ფაილი'}
                </span>
                <span className="field-hint">
                  მოსალოდნელი ფურცლები: „ტაბელის ჟურნალი.", „ტარიფი 2", „ტარიფები", „ჯამური ხელფასი".
                </span>
              </label>
            </div>
          ) : null}

          {currentStep === 2 && importInfo ? (
            <div className="payroll-migration-mapping">
              <div className="payroll-migration-summary">
                <div className="payroll-preview-card">
                  <span>თანამშრომელი</span>
                  <strong>{employees.length}</strong>
                </div>
                <div className="payroll-preview-card success">
                  <span>Mapped</span>
                  <strong>{employees.filter((row) => row.status === 'mapped').length}</strong>
                </div>
                <div className="payroll-preview-card warning">
                  <span>დასაკავშირებელი</span>
                  <strong>{employees.filter((row) => row.status !== 'mapped').length}</strong>
                </div>
              </div>
              <div className="table-responsive">
                <table className="modern-table compact-table">
                  <thead>
                    <tr>
                      <th>Excel: სახელი</th>
                      <th>Excel: პნ</th>
                      <th>სტატუსი</th>
                      <th>სისტემური თანამშრომელი</th>
                    </tr>
                  </thead>
                  <tbody>
                    {employees.map((row) => (
                      <tr key={row.id}>
                        <td>{row.excel_full_name}</td>
                        <td>{row.excel_personal_number || '-'}</td>
                        <td>
                          <span className={`status-pill ${row.status === 'mapped' ? 'status-success' : 'status-info'}`}>
                            {row.status === 'mapped' ? 'mapped' : 'pending'}
                          </span>
                        </td>
                        <td>
                          <select
                            className="input-field"
                            value={row.resolved_profile_id || ''}
                            onChange={(event) => mapEmployee(row.id, event.target.value)}
                          >
                            <option value="">— ვერ ხდება mapping —</option>
                            {profilesList.map((profileItem) => (
                              <option key={profileItem.id} value={profileItem.id}>
                                {profileItem.full_name}
                                {profileItem.personal_number ? ` (${profileItem.personal_number})` : ''}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {currentStep === 3 && importInfo ? (
            <div className="payroll-migration-mapping">
              <div className="payroll-migration-summary">
                <div className="payroll-preview-card">
                  <span>სამუშაო ტიპი</span>
                  <strong>{workTypes.length}</strong>
                </div>
                <div className="payroll-preview-card success">
                  <span>Mapped/Create</span>
                  <strong>{workTypes.filter((row) => row.resolved_unit_id).length}</strong>
                </div>
                <div className="payroll-preview-card warning">
                  <span>ერთეული საჭიროა</span>
                  <strong>{workTypes.filter((row) => !row.resolved_unit_id).length}</strong>
                </div>
              </div>
              <div className="table-responsive">
                <table className="modern-table compact-table">
                  <thead>
                    <tr>
                      <th>Excel: სამუშაო</th>
                      <th>Excel: ერთეული</th>
                      <th>სტატუსი</th>
                      <th>სისტემური სამუშაო</th>
                      <th>ერთეული</th>
                      <th>ახლის შექმნა</th>
                    </tr>
                  </thead>
                  <tbody>
                    {workTypes.map((row) => (
                      <tr key={row.id}>
                        <td>{row.excel_description}</td>
                        <td>{row.excel_unit || '-'}</td>
                        <td>
                          <span className={`status-pill ${
                            row.status === 'mapped' ? 'status-success'
                              : row.status === 'will_create' ? 'status-info'
                              : 'status-muted'
                          }`}>
                            {row.status}
                          </span>
                        </td>
                        <td>
                          <select
                            className="input-field"
                            value={row.resolved_work_type_id || ''}
                            onChange={(event) => mapWorkType(
                              row.id,
                              event.target.value || null,
                              row.resolved_unit_id || null,
                              !event.target.value,
                            )}
                          >
                            <option value="">— ახალი work_type —</option>
                            {systemWorkTypes.map((work) => (
                              <option key={work.id} value={work.id}>{work.name}</option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <select
                            className="input-field"
                            value={row.resolved_unit_id || ''}
                            onChange={(event) => mapWorkType(
                              row.id,
                              row.resolved_work_type_id || null,
                              event.target.value || null,
                              row.create_as_new,
                            )}
                          >
                            <option value="">— აირჩიე —</option>
                            {systemUnits.filter((unit) => unit.is_active).map((unit) => (
                              <option key={unit.id} value={unit.id}>{unit.name}</option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input
                            type="checkbox"
                            checked={row.create_as_new}
                            onChange={(event) => mapWorkType(
                              row.id,
                              row.resolved_work_type_id || null,
                              row.resolved_unit_id || null,
                              event.target.checked,
                            )}
                            disabled={Boolean(row.resolved_work_type_id)}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {currentStep === 4 && importInfo ? (
            <div className="payroll-migration-mapping">
              <div className="action-row">
                <button className="btn btn-primary" type="button" disabled={reconciling} onClick={recompute}>
                  <RefreshCw size={16} />
                  {reconciling ? 'მუშავდება...' : 'რეკონსილიაციის გადათვლა'}
                </button>
              </div>
              <div className="payroll-migration-summary">
                <div className="payroll-preview-card">
                  <span>ჯამში თვე</span>
                  <strong>{reconciliation.length}</strong>
                </div>
                <div className="payroll-preview-card success">
                  <span>0.01₾ ფარგლებში</span>
                  <strong>{reconciliation.filter((row) => row.within_tolerance).length}</strong>
                </div>
                <div className="payroll-preview-card danger">
                  <span>გადახრა</span>
                  <strong>{reconciliation.filter((row) => !row.within_tolerance).length}</strong>
                </div>
                <div className="payroll-preview-card warning">
                  <span>გამონაკლისები</span>
                  <strong>{exceptions.length}</strong>
                </div>
              </div>
              <div className="table-responsive">
                <table className="modern-table compact-table">
                  <thead>
                    <tr>
                      <th>თვე</th>
                      <th>Excel ჯამი</th>
                      <th>სისტემის ჯამი</th>
                      <th>სხვაობა</th>
                      <th>ფარგლები</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reconciliation.length === 0 ? (
                      <tr><td colSpan="5" className="table-empty-cell">სანამ რეკონსილიაცია არ გადათვალდება, აქ ცარიელია</td></tr>
                    ) : (
                      reconciliation.map((row) => (
                        <tr key={row.id}>
                          <td>{row.year}-{String(row.month).padStart(2, '0')}</td>
                          <td>{formatMoney(row.excel_earned)}</td>
                          <td>{formatMoney(row.system_earned)}</td>
                          <td className={row.within_tolerance ? '' : 'payroll-diff-delta negative'}>{formatMoney(row.difference)}</td>
                          <td>
                            <span className={`status-pill ${row.within_tolerance ? 'status-success' : 'status-danger'}`}>
                              {row.within_tolerance ? 'OK' : 'OUT'}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {exceptions.length > 0 ? (
                <details>
                  <summary>გამონაკლისების ჩამონათვალი ({exceptions.length})</summary>
                  <ul className="payroll-preview-list">
                    {exceptions.map((ex) => (
                      <li key={ex.id}>
                        <span><strong>{ex.row_type}</strong> · {ex.category}</span>
                        <span className="muted">{ex.message}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </div>
          ) : null}

          {currentStep === 5 && importInfo ? (
            <div className="payroll-migration-final">
              <div className="payroll-migration-summary">
                <div className="payroll-preview-card">
                  <span>სტატუსი</span>
                  <strong>{migrationStatusLabels[importInfo.status] || importInfo.status}</strong>
                </div>
                <div className="payroll-preview-card">
                  <span>Sign-off</span>
                  <strong>{importInfo.signed_off ? 'დიახ' : 'არა'}</strong>
                </div>
                <div className="payroll-preview-card">
                  <span>Commit</span>
                  <strong>{importInfo.committed_at ? formatDateTime(importInfo.committed_at) : '—'}</strong>
                </div>
              </div>

              {importInfo.status === 'committed' ? (
                <div className="form-success">
                  <Check size={16} /> Commit დასრულდა. იხილე payroll dashboard.
                </div>
              ) : (
                <div className="action-row">
                  {!importInfo.signed_off ? (
                    <button className="btn btn-outline" type="button" onClick={signOff}>
                      <FileSpreadsheet size={16} />
                      Sign-off
                    </button>
                  ) : null}
                  <button
                    className="btn btn-primary"
                    type="button"
                    disabled={!importInfo.signed_off || committing}
                    onClick={commit}
                  >
                    {committing ? 'მუშავდება...' : 'Commit (ატომური)'}
                  </button>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
};

export default PayrollMigration;
