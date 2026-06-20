export const normalizeFilterText = (value) =>
  String(value ?? '')
    .trim()
    .toLocaleLowerCase('ka-GE');

export const matchesTextFilter = (value, filter) => {
  const query = normalizeFilterText(filter);

  if (!query) return true;

  return normalizeFilterText(value).includes(query);
};

export const matchesSelectFilter = (value, filter) => {
  if (!filter) return true;

  return String(value ?? '') === filter;
};

export const getNameParts = (profile) => {
  const firstName = profile?.first_name?.trim() || '';
  const lastName = profile?.last_name?.trim() || '';

  if (firstName || lastName) {
    return { firstName, lastName };
  }

  const [fallbackFirst = '', ...rest] = String(profile?.full_name || '').trim().split(/\s+/).filter(Boolean);

  return {
    firstName: fallbackFirst,
    lastName: rest.join(' '),
  };
};

export const getFullName = (profile) => {
  const { firstName, lastName } = getNameParts(profile);

  return [firstName, lastName].filter(Boolean).join(' ') || profile?.full_name || '';
};

export const getDottedInitials = (name = '') => {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);

  if (parts.length === 0) return '-';

  return parts
    .slice(0, 2)
    .map((part) => `${Array.from(part)[0]}.`)
    .join('');
};
