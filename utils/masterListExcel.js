const ExcelJS = require("exceljs");
const JSZip = require("jszip");
const {
  MASTER_LIST_REQUIRED_TEXT_FIELDS,
  MASTER_LIST_OPTIONAL_TEXT_FIELDS,
  MASTER_LIST_MAX_AMOUNT,
} = require("../middlewares/masterListValidation");

const MAX_BULK_ROWS = 1000;


const COLUMNS = [
  { field: "productName", header: "Product Name*", aliases: ["productname", "product", "name"] },
  { field: "brand", header: "Brand*", aliases: ["brand", "company", "make"] },
  { field: "hsnCode", header: "HSN Code", aliases: ["hsncode", "hsn"] },
  { field: "productCategory", header: "Product Category", aliases: ["productcategory", "category"] },
  { field: "gstRate", header: "GST Rate (%)", aliases: ["gstrate", "gst", "gstrate()"] },
  { field: "unit", header: "Unit", aliases: ["unit", "uom"] },
  { field: "itemGroup", header: "Item Group", aliases: ["itemgroup", "group"] },
  { field: "itemType", header: "Item Type", aliases: ["itemtype", "type"] },
  { field: "modelNumber", header: "Model Number", aliases: ["modelnumber", "modelno", "model"] },
  { field: "isStockItem", header: "Stock Item (Yes/No)", aliases: ["isstockitem", "stockitem"] },
  { field: "reorderLevel", header: "Reorder Level", aliases: ["reorderlevel"] },
  { field: "reorderQty", header: "Reorder Qty", aliases: ["reorderqty", "reorderquantity"] },
  { field: "defaultPurchaseRate", header: "Default Purchase Rate", aliases: ["defaultpurchaserate", "purchaserate", "rate"] },
  {
    field: "labourAndInstallationCharges",
    header: "Labour & Installation Charges",
    aliases: ["labourandinstallationcharges", "labour&installationcharges", "labourcharges", "labour", "installationcharges"],
  },
  {
    field: "gstForLabourAndInstallationCharges",
    header: "GST for Labour & Installation (%)",
    aliases: ["gstforlabourandinstallationcharges", "gstforlabour&installation", "labourgst", "gstonlabour"],
  },
];

const normalizeHeader = (text) => String(text || "").toLowerCase().replace(/[\s_\-*%().]/g, "");

const HEADER_LOOKUP = COLUMNS.reduce((map, col) => {
  [col.field, col.header, ...col.aliases].forEach((name) => {
    map[normalizeHeader(name)] = col.field;
  });
  return map;
}, {});


const cellText = (cell) => {
  let value = cell.value;
  if (value === null || value === undefined) return "";
  if (typeof value === "object") {
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    if (Array.isArray(value.richText)) return value.richText.map((part) => part.text).join("").trim();
    if (value.result !== undefined) value = value.result; // formula
    else if (value.text !== undefined) value = value.text; // hyperlink
    else if (value.error) return "";
    if (value && typeof value === "object") {
      if (Array.isArray(value.richText)) return value.richText.map((part) => part.text).join("").trim();
      return "";
    }
  }
  return String(value).trim();
};

// Labour & installation charge: 0 or more, up to 2 decimals; empty -> 0
const parseAmount = (cell) => {
  const raw = cell.value && typeof cell.value === "object" && cell.value.result !== undefined
    ? cell.value.result
    : cell.value;
  if (raw === null || raw === undefined || raw === "") return { value: 0, empty: true };

  const message = "Labour & installation charges must be 0 or more with at most 2 decimal places.";
  let number;
  if (typeof raw === "number") {
    number = Math.round(raw * 100) / 100;
  } else {
    const text = cellText(cell).replace(/[₹,\s]/g, "");
    if (text === "") return { value: 0, empty: true };
    if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return { error: message };
    number = Number(text);
  }
  if (!Number.isFinite(number) || number < 0 || number > MASTER_LIST_MAX_AMOUNT) return { error: message };
  return { value: number };
};

// "18", "18%", 18, or 0.18 in a cell formatted as percent -> 18
const parseGstRate = (cell) => {
  const raw = cell.value && typeof cell.value === "object" && cell.value.result !== undefined
    ? cell.value.result
    : cell.value;
  if (raw === null || raw === undefined || raw === "") return { value: null };

  let number;
  if (typeof raw === "number") {
    number = /%/.test(cell.numFmt || "") ? raw * 100 : raw;
    number = Math.round(number * 100) / 100;
  } else {
    const text = cellText(cell).replace(/%$/, "").trim();
    if (text === "") return { value: null };
    if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(text)) return { error: "GST rate must be a number between 0 and 100 with at most 2 decimal places." };
    number = Number(text);
  }

  if (!Number.isFinite(number) || number < 0 || number > 100) {
    return { error: "GST rate must be a number between 0 and 100 with at most 2 decimal places." };
  }
  return { value: number };
};


// ExcelJS 4.x crashes on comment/note relationships written with absolute paths
// (e.g. files made with openpyxl). Comments are not needed for the import, so
// remove those relationships and the sheet's legacyDrawing link, then retry.
const stripCellComments = async (buffer) => {
  const zip = await JSZip.loadAsync(buffer);
  const tasks = [];

  zip.forEach((path, entry) => {
    if (/^xl\/worksheets\/_rels\/[^/]+\.rels$/.test(path)) {
      tasks.push(
        entry.async("string").then((xml) =>
          zip.file(
            path,
            xml.replace(/<Relationship\b[^>]*\/relationships\/(?:comments|vmlDrawing)"[^>]*\/>/g, "")
          )
        )
      );
    } else if (/^xl\/worksheets\/[^/]+\.xml$/.test(path)) {
      tasks.push(
        entry.async("string").then((xml) =>
          zip.file(path, xml.replace(/<legacyDrawing\b[^>]*\/>/g, ""))
        )
      );
    }
  });

  await Promise.all(tasks);
  return zip.generateAsync({ type: "nodebuffer" });
};

const loadWorkbook = async (buffer) => {
  try {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);
    return workbook;
  } catch (firstError) {
    console.error("Excel load failed, retrying without cell comments:", firstError);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await stripCellComments(buffer));
    return workbook;
  }
};

const parseMasterListWorkbook = async (buffer) => {
  const badFile = (message) => {
    const error = new Error(message);
    error.statusCode = 400;
    return error;
  };

  let workbook;
  try {
    workbook = await loadWorkbook(buffer);
  } catch (error) {
    console.error("Excel file could not be read:", error);
    throw badFile("The file could not be read. Upload a valid .xlsx Excel file.");
  }

  const sheet = workbook.worksheets[0];
  if (!sheet) throw badFile("The Excel file has no worksheet.");

  // map column index -> field
  const columnFields = {};
  sheet.getRow(1).eachCell((cell, colNumber) => {
    const field = HEADER_LOOKUP[normalizeHeader(cellText(cell))];
    if (field && !Object.values(columnFields).includes(field)) columnFields[colNumber] = field;
  });

  const foundFields = Object.values(columnFields);
  const missing = MASTER_LIST_REQUIRED_TEXT_FIELDS
    .filter(([field]) => !foundFields.includes(field))
    .map(([, , label]) => label);
  if (missing.length) {
    throw badFile(`Missing required column(s): ${missing.join(", ")}. Download the template to see the expected columns.`);
  }

  const limits = [...MASTER_LIST_REQUIRED_TEXT_FIELDS, ...MASTER_LIST_OPTIONAL_TEXT_FIELDS];
  const rows = [];
  const errors = [];

  for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber += 1) {
    const row = sheet.getRow(rowNumber);
    const data = {};
    const rowErrors = [];
    let hasAnyValue = false;

    Object.entries(columnFields).forEach(([colNumber, field]) => {
      const cell = row.getCell(Number(colNumber));
      if (field === "gstRate") {
        const { value, error } = parseGstRate(cell);
        if (error) rowErrors.push(error);
        if (value !== null && value !== undefined) hasAnyValue = true;
        data.gstRate = value ?? null;
        return;
      }
      if (field === "labourAndInstallationCharges") {
        const { value, error, empty } = parseAmount(cell);
        if (error) rowErrors.push(error);
        if (!empty && !error) hasAnyValue = true;
        data[field] = value ?? 0;
        return;
      }
      if (field === "gstForLabourAndInstallationCharges") {
        const { value, error } = parseGstRate(cell);
        if (error) rowErrors.push(error.replace("GST rate", "GST for labour & installation"));
        if (value !== null && value !== undefined) hasAnyValue = true;
        data[field] = value ?? 0;
        return;
      }
      if (field === "isStockItem") {
        const text = cellText(cell).toLowerCase();
        if (text === "") {
          data.isStockItem = true;
        } else if (["yes", "true", "1", "y"].includes(text)) {
          hasAnyValue = true;
          data.isStockItem = true;
        } else if (["no", "false", "0", "n"].includes(text)) {
          hasAnyValue = true;
          data.isStockItem = false;
        } else {
          hasAnyValue = true;
          rowErrors.push("Stock Item must be Yes or No.");
        }
        return;
      }
      if (["reorderLevel", "reorderQty", "defaultPurchaseRate"].includes(field)) {
        const text = cellText(cell);
        if (text === "") {
          data[field] = field === "reorderLevel" ? 0 : null;
        } else {
          hasAnyValue = true;
          const num = Number(text);
          if (!Number.isFinite(num) || num < 0) {
            rowErrors.push(`${field} must be a non-negative number.`);
          } else {
            data[field] = num;
          }
        }
        return;
      }
      const text = cellText(cell);
      if (text) hasAnyValue = true;
      data[field] = text || null;
    });

    if (!hasAnyValue && rowErrors.length === 0) continue; // skip blank rows

    limits.forEach(([field, max, label]) => {
      const value = data[field];
      const required = MASTER_LIST_REQUIRED_TEXT_FIELDS.some(([f]) => f === field);
      if (required && !value) rowErrors.push(`${label} is required.`);
      else if (value && value.length > max) rowErrors.push(`${label} must be ${max} characters or fewer.`);
    });

    if (rowErrors.length) errors.push({ row: rowNumber, errors: rowErrors });
    else rows.push({ rowNumber, data });

    if (rows.length + errors.length > MAX_BULK_ROWS) {
      throw badFile(`The file has more than ${MAX_BULK_ROWS} rows. Split it into smaller files.`);
    }
  }

  return { rows, errors };
};

const buildMasterListTemplate = async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Master List");
  sheet.columns = COLUMNS.map((col) => ({ header: col.header, key: col.field, width: Math.max(col.header.length + 4, 16) }));
  sheet.getRow(1).font = { bold: true };
  sheet.addRow({
    productName: "LED Panel Light 18W",
    brand: "Philips",
    hsnCode: "9405",
    productCategory: "Lighting",
    gstRate: 18,
    unit: "Nos",
    itemGroup: "Electrical",
    itemType: "Finished Goods",
    modelNumber: "PL-18W-01",
    isStockItem: "Yes",
    reorderLevel: 10,
    reorderQty: 50,
    defaultPurchaseRate: 450,
    labourAndInstallationCharges: 150,
    gstForLabourAndInstallationCharges: 18,
  });
  return workbook.xlsx.writeBuffer();
};

module.exports = {
  MAX_BULK_ROWS,
  parseMasterListWorkbook,
  buildMasterListTemplate,
};
