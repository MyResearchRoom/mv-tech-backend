const { CompanyGstRegistration } = require("../models");

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const round3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;
const round4 = (n) => Math.round((Number(n) || 0) * 10000) / 10000;

const STATE_NAME_TO_CODE = {
  "jammu and kashmir": "01",
  "himachal pradesh": "02",
  "punjab": "03",
  "chandigarh": "04",
  "uttarakhand": "05",
  "haryana": "06",
  "delhi": "07",
  "rajasthan": "08",
  "uttar pradesh": "09",
  "bihar": "10",
  "sikkim": "11",
  "arunachal pradesh": "12",
  "nagaland": "13",
  "manipur": "14",
  "mizoram": "15",
  "tripura": "16",
  "meghalaya": "17",
  "assam": "18",
  "west bengal": "19",
  "jharkhand": "20",
  "odisha": "21",
  "chhattisgarh": "22",
  "madhya pradesh": "23",
  "gujarat": "24",
  "dadra and nagar haveli and daman and diu": "26",
  "maharashtra": "27",
  "andhra pradesh": "37",
  "karnataka": "29",
  "goa": "30",
  "lakshadweep": "31",
  "kerala": "32",
  "tamil nadu": "33",
  "puducherry": "34",
  "andaman and nicobar islands": "35",
  "telangana": "36",
  "ladakh": "38",
};

const extractStateCodeFromGstin = (gstin) => {
  if (typeof gstin !== "string") return null;
  const trimmed = gstin.trim();
  return /^\d{2}/.test(trimmed) ? trimmed.slice(0, 2) : null;
};

const stateCodeFromName = (stateName) => {
  if (typeof stateName !== "string") return null;
  return STATE_NAME_TO_CODE[stateName.trim().toLowerCase()] || null;
};

const resolveCompanyStateCode = async (company, { transaction } = {}) => {
  if (!company) return null;
  const gstReg = await CompanyGstRegistration.findOne({
    where: { companyId: company.id },
    attributes: ["gstin", "state"],
    order: [["id", "ASC"]],
    transaction,
  });
  return (
    extractStateCodeFromGstin(gstReg?.gstin) ||
    stateCodeFromName(gstReg?.state) ||
    stateCodeFromName(company.state)
  );
};

const resolveSupplierStateCode = (supplier) => {
  if (!supplier) return null;
  if (supplier.stateCode && /^\d{2}$/.test(String(supplier.stateCode).trim())) {
    return String(supplier.stateCode).trim();
  }
  return extractStateCodeFromGstin(supplier.gstin) || stateCodeFromName(supplier.state);
};

/**
 * Determines intra-state vs inter-state GST treatment.
 * Defaults to intra-state if either side lacks state metadata.
 */
const isIntraStateSupply = (companyStateCode, supplierStateCode) => {
  if (!companyStateCode || !supplierStateCode) return true;
  return String(companyStateCode) === String(supplierStateCode);
};

/**
 * Computes line and document GST totals server-side.
 * Each line expects { qty, rate, discountPercent = 0, gstRate = 0 }.
 */
const calculateDocumentTotals = (lines = [], { isIntraState = true } = {}) => {
  let subtotal = 0;
  let discountTotal = 0;
  let taxableTotal = 0;
  let cgstTotal = 0;
  let sgstTotal = 0;
  let igstTotal = 0;

  const calculatedLines = lines.map((line) => {
    const qty = Number(line.qty) || 0;
    const rate = Number(line.rate) || 0;
    const discountPercent = Number(line.discountPercent) || 0;
    const gstRate = Number(line.gstRate) || 0;

    const gross = round2(qty * rate);
    const discountAmount = round2((gross * discountPercent) / 100);
    const taxableAmount = round2(gross - discountAmount);

    let cgstAmount = 0;
    let sgstAmount = 0;
    let igstAmount = 0;

    if (gstRate > 0) {
      if (isIntraState) {
        const halfRate = gstRate / 2;
        cgstAmount = round2((taxableAmount * halfRate) / 100);
        sgstAmount = round2((taxableAmount * halfRate) / 100);
      } else {
        igstAmount = round2((taxableAmount * gstRate) / 100);
      }
    }

    const lineTotal = round2(taxableAmount + cgstAmount + sgstAmount + igstAmount);

    subtotal = round2(subtotal + gross);
    discountTotal = round2(discountTotal + discountAmount);
    taxableTotal = round2(taxableTotal + taxableAmount);
    cgstTotal = round2(cgstTotal + cgstAmount);
    sgstTotal = round2(sgstTotal + sgstAmount);
    igstTotal = round2(igstTotal + igstAmount);

    return {
      ...line,
      gross,
      discountAmount,
      taxableAmount,
      cgstAmount,
      sgstAmount,
      igstAmount,
      lineTotal,
    };
  });

  const rawGrand = round2(taxableTotal + cgstTotal + sgstTotal + igstTotal);
  const grandTotal = Math.round(rawGrand);
  const roundOff = round2(grandTotal - rawGrand);

  return {
    lines: calculatedLines,
    subtotal,
    discountTotal,
    taxableTotal,
    cgstTotal,
    sgstTotal,
    igstTotal,
    roundOff,
    grandTotal,
    isIntraState,
  };
};

module.exports = {
  round2,
  round3,
  round4,
  extractStateCodeFromGstin,
  stateCodeFromName,
  resolveCompanyStateCode,
  resolveSupplierStateCode,
  isIntraStateSupply,
  calculateDocumentTotals,
};
