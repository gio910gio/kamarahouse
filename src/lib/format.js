export function formatDate(value) {
  if (!value) return '-';

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return '-';

  const months = [
    'იანვარი',
    'თებერვალი',
    'მარტი',
    'აპრილი',
    'მაისი',
    'ივნისი',
    'ივლისი',
    'აგვისტო',
    'სექტემბერი',
    'ოქტომბერი',
    'ნოემბერი',
    'დეკემბერი',
  ];

  return `${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()} წ.`;
}

export function formatDateTime(value) {
  if (!value) return '-';

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return '-';

  const time = new Intl.DateTimeFormat('ka-GE', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date);

  return `${formatDate(value)} ${time}`;
}

export function formatMoney(value) {
  const amount = Number(value || 0);

  return new Intl.NumberFormat('ka-GE', {
    style: 'currency',
    currency: 'GEL',
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatQuantity(value, unit) {
  const quantity = Number(value || 0);

  if (unit === 'piece' || unit === 'day') {
    return quantity.toFixed(0);
  }

  if (unit === 'sqm' || unit === 'cbm') {
    return quantity.toFixed(4);
  }

  if (unit === 'linear_m') {
    return quantity.toFixed(2);
  }

  return quantity.toFixed(3);
}

export function initials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);

  if (parts.length === 0) return 'KA';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();

  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}
