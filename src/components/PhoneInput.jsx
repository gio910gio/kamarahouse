import { defaultPhoneCountry, formatPhoneLocal, formatPhoneValue, getPhoneCountry, parsePhoneValue, phoneCountries } from '../lib/phone';

const PhoneInput = ({ value, onChange, placeholder = '599-123-456' }) => {
  const parsed = parsePhoneValue(value);
  const country = getPhoneCountry(parsed.countryCode || defaultPhoneCountry);

  const handleCountryChange = (event) => {
    onChange(formatPhoneValue(event.target.value, parsed.localDigits));
  };

  const handlePhoneChange = (event) => {
    const localDigits = event.target.value.replace(/\D/g, '').slice(0, country.localLength);

    onChange(formatPhoneValue(country.code, localDigits));
  };

  return (
    <div className="phone-input">
      <select
        aria-label="ქვეყნის კოდი"
        className="phone-country-select"
        value={country.code}
        onChange={handleCountryChange}
      >
        {phoneCountries.map((option) => (
          <option key={option.code} value={option.code} title={option.label}>
            ({option.code})
          </option>
        ))}
      </select>
      <input
        className="phone-number-input"
        inputMode="numeric"
        placeholder={placeholder}
        type="tel"
        value={formatPhoneLocal(parsed.localDigits)}
        onChange={handlePhoneChange}
      />
    </div>
  );
};

export default PhoneInput;
