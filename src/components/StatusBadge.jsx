import { statusBadgeClasses, statusLabels } from '../lib/constants';

const StatusBadge = ({ status }) => (
  <span className={`badge ${statusBadgeClasses[status] || 'badge-draft'}`}>
    {statusLabels[status] || status || '-'}
  </span>
);

export default StatusBadge;
