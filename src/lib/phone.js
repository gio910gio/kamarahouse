export const phoneCountries = [
  { code: '+995', label: 'საქართველო', localLength: 9 },
  { code: '+1', label: 'აშშ / კანადა', localLength: 10 },
  { code: '+44', label: 'დიდი ბრიტანეთი', localLength: 10 },
  { code: '+49', label: 'გერმანია', localLength: 11 },
  { code: '+90', label: 'თურქეთი', localLength: 10 },
  { code: '+7', label: 'ყაზახეთი / რუსეთი', localLength: 10 },
  { code: '+374', label: 'სომხეთი', localLength: 8 },
  { code: '+994', label: 'აზერბაიჯანი', localLength: 9 },
];

export const defaultPhoneCountry = phoneCountries[0].code;

const digitsOnly = (value) => String(value || '').replace(/\D/g, '');

export const getPhoneCountry = (code = defaultPhoneCountry) =>
  phoneCountries.find((country) => country.code === code) || phoneCountries[0];

export const formatPhoneLocal = (digits = '') => {
  const cleanDigits = digitsOnly(digits);

  if (cleanDigits.length <= 3) return cleanDigits;
  if (cleanDigits.length <= 6) return `${cleanDigits.slice(0, 3)}-${cleanDigits.slice(3)}`;

  return [cleanDigits.slice(0, 3), cleanDigits.slice(3, 6), cleanDigits.slice(6)]
    .filter(Boolean)
    .join('-');
};

export const parsePhoneValue = (value) => {
  const text = String(value || '');
  const digits = digitsOnly(text);
  const explicitCountry = phoneCountries.find((country) => text.includes(country.code));
  const detectedCountry =
    explicitCountry ||
    phoneCountries
      .filter((country) => digits.startsWith(digitsOnly(country.code)))
      .sort((a, b) => b.code.length - a.code.length)[0] ||
    phoneCountries[0];
  const countryDigits = digitsOnly(detectedCountry.code);
  const localDigits = digits.startsWith(countryDigits) ? digits.slice(countryDigits.length) : digits;

  return {
    countryCode: detectedCountry.code,
    localDigits: localDigits.slice(0, getPhoneCountry(detectedCountry.code).localLength),
  };
};

export const formatPhoneValue = (countryCode = defaultPhoneCountry, localDigits = '') => {
  const country = getPhoneCountry(countryCode);
  const cleanLocalDigits = digitsOnly(localDigits).slice(0, country.localLength);

  if (!cleanLocalDigits) return '';

  return `(${country.code}) ${formatPhoneLocal(cleanLocalDigits)}`;
};

export const formatPhoneDisplay = (value) => {
  const { countryCode, localDigits } = parsePhoneValue(value);

  return formatPhoneValue(countryCode, localDigits);
};
