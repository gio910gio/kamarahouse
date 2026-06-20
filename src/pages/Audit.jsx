import { useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import EmptyState from '../components/EmptyState';
import { formatDateTime } from '../lib/format';
import { auditDiff } from '../lib/payroll';
import { matchesTextFilter } from '../lib/tableFilters';
import { supabase } from '../lib/supabaseClient';
import './DataPages.css';

const initialAuditFilters = {
  action: '',
  entity_type: '',
  entity_code: '',
  employee: '',
  user: '',
  comment: '',
  date_from: '',
  date_to: '',
};

const Audit = () => {
  const [logs, setLogs] = useState([]);
  const [filters, setFilters] = useState(initialAuditFilters);
  const [profiles, setProfiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const profileNameById = useMemo(
    () => new Map(profiles.map((profile) => [profile.id, profile.full_name])),
    [profiles],
  );

  const indexedLogs = useMemo(
    () =>
      logs.map((log) => ({
        log,
        valuesSearch: JSON.stringify([log.old_values, log.new_values]),
        userName: profileNameById.get(log.user_id) || '',
      })),
    [logs, profileNameById],
  );

  const filteredLogs = useMemo(
    () =>
      indexedLogs
        .filter(
          ({ log, valuesSearch, userName }) =>
            matchesTextFilter(log.action, filters.action) &&
            matchesTextFilter(log.entity_type, filters.entity_type) &&
            matchesTextFilter(log.entity_code || log.entity_id, filters.entity_code) &&
            matchesTextFilter(valuesSearch, filters.employee) &&
            matchesTextFilter(userName, filters.user) &&
            matchesTextFilter(log.comment, filters.comment) &&
            (!filters.date_from || log.created_at >= `${filters.date_from}T00:00:00`) &&
            (!filters.date_to || log.created_at <= `${filters.date_to}T23:59:59`),
        )
        .map((entry) => entry.log),
    [filters, indexedLogs],
  );

  const loadLogs = async () => {
    setLoading(true);
    setError('');

    const [logsResult, profilesResult] = await Promise.all([
      supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(500),
      supabase.from('profiles').select('id,full_name'),
    ]);
    const loadError = logsResult.error || profilesResult.error;

    if (loadError) {
      setError(loadError.message);
      setLogs([]);
    } else {
      setLogs(logsResult.data || []);
      setProfiles(profilesResult.data || []);
    }

    setLoading(false);
  };

  useEffect(() => {
    loadLogs();
  }, []);

  const updateFilter = (field, value) => {
    setFilters((current) => ({ ...current, [field]: value }));
  };

  return (
    <div className="page-shell animate-fade-in">
      <div className="page-heading">
        <div>
          <h2>ცვლილებების ისტორია</h2>
          <p>მნიშვნელოვანი მოქმედებების audit log.</p>
        </div>
        <button className="btn btn-outline" type="button" onClick={loadLogs}>
          <RefreshCw size={16} />
          განახლება
        </button>
      </div>

      {error ? <div className="form-error">{error}</div> : null}

      <section className="panel">
        <div className="panel-header">
          <h3>ბოლო ჩანაწერები</h3>
          <span className="muted">{filteredLogs.length} ჩანაწერი</span>
        </div>
        <div className="table-responsive">
          {loading ? (
            <EmptyState title="იტვირთება" description="ისტორია იტვირთება." />
          ) : logs.length === 0 ? (
            <EmptyState title="ისტორია ცარიელია" description="მოქმედებები აქ გამოჩნდება, როცა ჩანაწერები დაემატება." />
          ) : (
            <table className="modern-table compact-table">
              <thead>
                <tr>
                  <th>მოქმედება</th>
                  <th>ობიექტი</th>
                  <th>კოდი</th>
                  <th>თანამშრომელი / მონაცემი</th>
                  <th>მომხმარებელი</th>
                  <th>ძველი → ახალი</th>
                  <th>კომენტარი</th>
                  <th>დრო</th>
                </tr>
                <tr className="table-filter-row">
                  <th>
                    <input
                      className="table-filter-input"
                      value={filters.action}
                      onChange={(event) => updateFilter('action', event.target.value)}
                      placeholder="ფილტრი"
                    />
                  </th>
                  <th>
                    <input
                      className="table-filter-input"
                      value={filters.entity_type}
                      onChange={(event) => updateFilter('entity_type', event.target.value)}
                      placeholder="ფილტრი"
                    />
                  </th>
                  <th>
                    <input
                      className="table-filter-input"
                      value={filters.entity_code}
                      onChange={(event) => updateFilter('entity_code', event.target.value)}
                      placeholder="ფილტრი"
                    />
                  </th>
                  <th>
                    <input
                      className="table-filter-input"
                      value={filters.employee}
                      onChange={(event) => updateFilter('employee', event.target.value)}
                      placeholder="თანამშრომელი"
                    />
                  </th>
                  <th>
                    <input
                      className="table-filter-input"
                      value={filters.user}
                      onChange={(event) => updateFilter('user', event.target.value)}
                      placeholder="მომხმარებელი"
                    />
                  </th>
                  <th />
                  <th>
                    <input
                      className="table-filter-input"
                      value={filters.comment}
                      onChange={(event) => updateFilter('comment', event.target.value)}
                      placeholder="ფილტრი"
                    />
                  </th>
                  <th>
                    <div className="audit-date-filter">
                      <input className="table-filter-input" type="date" value={filters.date_from} onChange={(event) => updateFilter('date_from', event.target.value)} />
                      <input className="table-filter-input" type="date" value={filters.date_to} onChange={(event) => updateFilter('date_to', event.target.value)} />
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan="8" className="table-empty-cell">
                      ჩანაწერი ვერ მოიძებნა
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((log) => (
                    <tr key={log.id}>
                      <td>{log.action}</td>
                      <td>{log.entity_type}</td>
                      <td>{log.entity_code || log.entity_id || '-'}</td>
                      <td>{log.new_values?.employee_name || log.new_values?.employee_id || log.old_values?.employee_id || '-'}</td>
                      <td>{profiles.find((profile) => profile.id === log.user_id)?.full_name || '-'}</td>
                      <td>
                        <AuditDiffCell oldValues={log.old_values} newValues={log.new_values} />
                      </td>
                      <td>{log.comment || '-'}</td>
                      <td>{formatDateTime(log.created_at)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
};

const formatAuditValue = (value) => {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'დიახ' : 'არა';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
};

const AuditDiffCell = ({ oldValues, newValues }) => {
  const diff = auditDiff(oldValues, newValues);
  if (diff.length === 0) {
    return <span className="muted">ცვლილება არ ფიქსირდება</span>;
  }
  return (
    <div className="audit-diff-list">
      {diff.map((change) => (
        <div className="audit-diff-row" key={change.key}>
          <span className="audit-diff-label">{change.label}</span>
          <span className="audit-diff-old">{formatAuditValue(change.a)}</span>
          <span className="audit-diff-arrow">→</span>
          <span className="audit-diff-new">{formatAuditValue(change.b)}</span>
        </div>
      ))}
    </div>
  );
};

export default Audit;
