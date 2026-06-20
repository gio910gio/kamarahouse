const processNameTranslations = [
  ['Chipped surface', 'ნატეხი ზედაპირი'],
  ['Bush hammered', 'ბუჩარდირებული'],
  ['Wire brushed', 'მავთულით დავარცხნილი'],
  ['Hard brushed', 'ღრმა დავარცხნილი'],
  ['Semi smooth', 'ნახევრად გლუვი'],
  ['Sandblasted', 'ქვიშით დამუშავებული'],
  ['Conditioned', 'კონდიცირებული'],
  ['Antiqued', 'დაძველებული'],
  ['Polished', 'პოლირებული'],
  ['Brushed', 'დავარცხნილი'],
  ['Tumbled', 'დაბარაბნებული'],
  ['Leather', 'ტყავის ფაქტურა'],
  ['Cornice', 'კარნიზი'],
  ['Striped', 'ზოლიანი'],
  ['Flamed', 'დაწვული'],
  ['Groove', 'ღარი'],
  ['Relief', 'რელიეფი'],
  ['Breccia', 'ბრეჩია'],
  ['Product', ''],
  ['Honed', 'ჰონირებული'],
  ['Cut', ''],
];

const escapeRegExp = (value) => String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const getProcessDisplayName = (name) => {
  const normalized = String(name || '').trim().replace(/\s+/g, ' ');
  const translated = processNameTranslations.find(
    ([source]) => source.toLowerCase() === normalized.toLowerCase(),
  );

  return translated ? translated[1] : normalized;
};

export const formatOrderLineName = (name) => {
  let result = String(name || '').replace(/\s*\+\s*/g, ' ');

  processNameTranslations.forEach(([source, target]) => {
    result = result.replace(new RegExp(`\\b${escapeRegExp(source)}\\b`, 'gi'), target);
  });

  return result.replace(/\s+/g, ' ').trim() || '-';
};
