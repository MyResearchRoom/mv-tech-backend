// GST state codes (first two digits of a GSTIN). Used for the place of supply:
// same state as the company -> CGST + SGST, another state -> IGST.

const GST_STATE_CODES = Object.freeze({
  "01": "Jammu and Kashmir",
  "02": "Himachal Pradesh",
  "03": "Punjab",
  "04": "Chandigarh",
  "05": "Uttarakhand",
  "06": "Haryana",
  "07": "Delhi",
  "08": "Rajasthan",
  "09": "Uttar Pradesh",
  "10": "Bihar",
  "11": "Sikkim",
  "12": "Arunachal Pradesh",
  "13": "Nagaland",
  "14": "Manipur",
  "15": "Mizoram",
  "16": "Tripura",
  "17": "Meghalaya",
  "18": "Assam",
  "19": "West Bengal",
  "20": "Jharkhand",
  "21": "Odisha",
  "22": "Chhattisgarh",
  "23": "Madhya Pradesh",
  "24": "Gujarat",
  "25": "Daman and Diu",
  "26": "Dadra and Nagar Haveli and Daman and Diu",
  "27": "Maharashtra",
  "28": "Andhra Pradesh (Old)",
  "29": "Karnataka",
  "30": "Goa",
  "31": "Lakshadweep",
  "32": "Kerala",
  "33": "Tamil Nadu",
  "34": "Puducherry",
  "35": "Andaman and Nicobar Islands",
  "36": "Telangana",
  "37": "Andhra Pradesh",
  "38": "Ladakh",
  "97": "Other Territory",
  "99": "Centre Jurisdiction",
});

// used when the company has no GSTIN / state on record (same default as the quotation form)
const DEFAULT_COMPANY_STATE_CODE = "27";

const normalize = (text) => String(text || "").toLowerCase().replace(/&/g, "and").replace(/[^a-z]/g, "");

const CODE_BY_NAME = new Map(
  Object.entries(GST_STATE_CODES)
    .filter(([code]) => !["25", "28"].includes(code)) // old codes: the current ones win
    .map(([code, name]) => [normalize(name), code])
);

const isStateCode = (code) => Object.prototype.hasOwnProperty.call(GST_STATE_CODES, String(code || ""));

const stateCodeFromGstin = (gstin) => {
  const code = String(gstin || "").trim().slice(0, 2);
  return isStateCode(code) ? code : null;
};

const stateCodeFromName = (state) => CODE_BY_NAME.get(normalize(state)) || null;

const stateName = (code) => GST_STATE_CODES[code] || null;

module.exports = {
  GST_STATE_CODES,
  DEFAULT_COMPANY_STATE_CODE,
  isStateCode,
  stateCodeFromGstin,
  stateCodeFromName,
  stateName,
};
