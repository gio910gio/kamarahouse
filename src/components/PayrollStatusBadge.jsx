import { payrollStatusClasses, payrollStatusLabels } from '../lib/constants';

const PayrollStatusBadge = ({ status }) => (
  <span className={`badge ${payrollStatusClasses[status] || 'badge-draft'}`}>
    {payrollStatusLabels[status] || status || '-'}
  </span>
);

export default PayrollStatusBadge;
