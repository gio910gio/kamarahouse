export const roleLabels = {
  admin: 'ადმინი',
  director: 'დირექტორი',
  manager: 'მენეჯერი',
  accountant: 'ბუღალტერი',
  employee: 'თანამშრომელი',
  warehouse_manager: 'საწყობის მენეჯერი',
  specialist: 'სპეციალისტი',
};

export const payrollStatusLabels = {
  draft: 'შავი',
  closed: 'დახურული',
  reopen_requested: 'გახსნის მოთხოვნა',
  reopened: 'ხელახლა გახსნილი',
};

export const payrollStatusClasses = {
  draft: 'badge-draft',
  closed: 'badge-closed',
  reopen_requested: 'badge-pending',
  reopened: 'badge-production',
};

export const statusLabels = {
  draft: 'შავი',
  pending_approval: 'დასამტკიცებელი',
  in_production: 'წარმოებაში',
  ready_for_delivery: 'მისაწოდებელი / მზად არის',
  delivered: 'მიწოდებული',
  closed: 'დახურული',
  cancelled: 'გაუქმებული',
};

export const statusBadgeClasses = {
  draft: 'badge-draft',
  pending_approval: 'badge-pending',
  in_production: 'badge-production',
  ready_for_delivery: 'badge-ready',
  delivered: 'badge-delivered',
  closed: 'badge-closed',
  cancelled: 'badge-cancelled',
};

export const unitLabels = {
  sqm: 'კვ.მ',
  cbm: 'კუბ.მ',
  piece: 'ცალი',
  linear_m: 'გრძ.მ',
  ton: 'ტონა',
};

export const unitOptions = [
  { value: 'sqm', label: 'კვ.მ' },
  { value: 'cbm', label: 'კუბ.მ' },
  { value: 'piece', label: 'ცალი' },
  { value: 'linear_m', label: 'გრძ.მ' },
  { value: 'ton', label: 'ტონა' },
];

export const dictionaryGroups = [
  { value: 'unit', label: 'ფორმატი' },
  { value: 'stone', label: 'ქვის დასახელება' },
  { value: 'thickness', label: 'სისქე' },
  { value: 'color', label: 'ფერი' },
  { value: 'surface', label: 'დამუშავების ტიპი' },
  { value: 'quality', label: 'ხარისხი' },
  { value: 'country', label: 'ქვეყანა' },
];

export const qualityOptions = ['11', '22', '33', '44', '55', '66', '77'];
