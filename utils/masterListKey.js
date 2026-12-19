const crypto = require("crypto");

// One master list item = product name + brand + model number.
// Capital letters, spaces, "-" and "_" don't matter ("CF-ABC-4KG" = "cf abc 4kg").
// HSN, GST, unit, category, group, type and charges only describe the item, so a different
// value there doesn't make it another item.
const NO_MODEL = new Set(["", "na", "n/a", "nil", "none"]);

const normalize = (value) =>
  String(value ?? "").normalize("NFKC").toLowerCase().replace(/[\s\-_]+/g, "");

const masterListKey = ({ productName, brand, modelNumber }) => {
  const model = normalize(modelNumber);
  const parts = [normalize(productName), normalize(brand), NO_MODEL.has(model) ? "" : model];
  return crypto.createHash("sha256").update(JSON.stringify(parts)).digest("hex");
};

module.exports = { masterListKey };
