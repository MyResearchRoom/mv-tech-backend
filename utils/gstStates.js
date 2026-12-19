const GST_STATES = [
  { code: '01', name: 'Jammu and Kashmir' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '26', name: 'Dadra and Nagar Haveli and Daman and Diu' },
  { code: '27', name: 'Maharashtra' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep' },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' },
  { code: '35', name: 'Andaman and Nicobar Islands' },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh' },
  { code: '97', name: 'Other Territory' },
];

const CODE_TO_STATE = Object.fromEntries(GST_STATES.map((s) => [s.code, s.name]));

const NAME_ALIASES = {
  'jammu & kashmir': '01',
  'nct of delhi': '07',
  'new delhi': '07',
  'orissa': '21',
  'daman and diu': '26',
  'dadra and nagar haveli': '26',
  'dadra & nagar haveli and daman & diu': '26',
  'pondicherry': '34',
  'andaman & nicobar islands': '35',
};

const NAME_TO_CODE = {
  ...Object.fromEntries(GST_STATES.map((s) => [s.name.toLowerCase(), s.code])),
  ...NAME_ALIASES,
};

const stateCodeFromGstin = (gstin) => {
  if (typeof gstin !== 'string') return '';
  const trimmed = gstin.trim().toUpperCase();
  return /^\d{2}/.test(trimmed) ? trimmed.slice(0, 2) : '';
};

const stateCodeFromName = (name) => {
  if (typeof name !== 'string') return '';
  return NAME_TO_CODE[name.trim().toLowerCase()] || '';
};

const stateNameFromCode = (code) => {
  if (!code) return '';
  return CODE_TO_STATE[String(code).padStart(2, '0')] || '';
};

module.exports = {
  GST_STATES,
  stateCodeFromGstin,
  stateCodeFromName,
  stateNameFromCode,
};
