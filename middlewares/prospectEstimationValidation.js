const { body, param, query } = require("express-validator");

const MAX_QUANTITY = 99999999.99;
const MAX_PRICE = 999999999999.99;
const QUANTITY = /^\d{1,8}(?:\.\d{1,2})?$/;
const PRICE = /^\d{1,12}(?:\.\d{1,2})?$/;
const GST = /^\d{1,3}(?:\.\d{1,2})?$/;

const positiveId = (chain, label) =>
  chain.isInt({ min: 1 }).withMessage(`${label} must be a positive integer.`).toInt();

// min: 0 allows zero (SET mode removes an item), min > 0 requires a positive quantity
const quantityRule = (chain, { allowZero = false } = {}) =>
  chain
    .custom((value) => {
      const text = String(value ?? "").trim();
      const number = Number(text);
      if (!QUANTITY.test(text) || number > MAX_QUANTITY || (!allowZero && number <= 0)) {
        throw new Error(
          `Quantity must be ${allowZero ? "0 or more" : "greater than 0"} with at most 2 decimal places.`
        );
      }
      return true;
    })
    .toFloat();

const priceRule = (chain, label = "Unit price") =>
  chain
    .custom((value) => {
      const text = String(value ?? "").trim();
      if (!PRICE.test(text) || Number(text) > MAX_PRICE) {
        throw new Error(`${label} must be 0 or more with at most 2 decimal places.`);
      }
      return true;
    })
    .toFloat();

const gstRule = (chain) =>
  chain
    .custom((value) => {
      const text = String(value ?? "").trim();
      if (!GST.test(text) || Number(text) > 100) {
        throw new Error("GST rate must be between 0 and 100 with at most 2 decimal places.");
      }
      return true;
    })
    .toFloat();

const idList = (field, label) => [
  body(field).optional().isArray({ min: 1, max: 1000 }).withMessage(`${field} must be a non-empty array of IDs.`),
  positiveId(body(`${field}.*`), label),
];

exports.estimationIdRule = [positiveId(param("id"), "Estimation ID")];

exports.estimationTowerIdRule = [positiveId(param("towerId"), "Tower ID")];

exports.estimationProjectIdRule = [positiveId(param("prospectProjectId"), "Prospect project ID")];

// GET /estimation/list?latest=&prospectId=&prospectProjectId=&towerId=&status=&searchTerm=&page=&limit=
// status: one value or comma separated (DRAFT,SENT). page / limit / searchTerm are read by validateQueryParams.
exports.listEstimationsRules = [
  query("latest").optional().isBoolean().withMessage("latest must be true or false.").toBoolean(),
  positiveId(query("prospectId").optional(), "prospectId"),
  positiveId(query("prospectProjectId").optional(), "prospectProjectId"),
  positiveId(query("towerId").optional(), "towerId"),
  query("status").optional()
    .customSanitizer((value) => String(value).split(",").map((s) => s.trim().toUpperCase()).filter(Boolean))
    .custom((list) => {
      const allowed = ["DRAFT", "SENT", "APPROVED", "REJECTED", "SUPERSEDED"];
      const wrong = list.filter((s) => !allowed.includes(s));
      if (wrong.length) throw new Error(`Unknown status: ${wrong.join(", ")}. Use ${allowed.join(", ")}.`);
      return true;
    }),
];

// one charge: { name, unitPrice, quantity?, gstRate?, unit?, remarks? }
const chargeFieldRules = (prefix, { isCreate }) => {
  const maybe = (chain) => (isCreate ? chain : chain.optional());
  return [
    maybe(body(`${prefix}name`))
      .trim()
      .notEmpty().withMessage("Charge name is required.").bail()
      .isLength({ max: 255 }).withMessage("Charge name must be 255 characters or fewer."),
    body(`${prefix}unit`).optional({ values: "null" }).trim().isLength({ max: 50 })
      .withMessage("Unit must be 50 characters or fewer."),
    quantityRule(body(`${prefix}quantity`).optional()),
    priceRule(maybe(body(`${prefix}unitPrice`))),
    gstRule(body(`${prefix}gstRate`).optional()),
    body(`${prefix}remarks`).optional({ values: "null" }).trim().isLength({ max: 255 })
      .withMessage("Remarks must be 255 characters or fewer."),
  ];
};

// Room / floor item lists.
//   save (create, /rooms, /floors): the list replaces the room's / floor's items; items: [] clears it.
//   edit (/edit/:id):               only the listed items change; quantity 0 removes an item.
// Optional lists may be empty: a tower with only lower floors sends rooms: [], one with only flats
// sends floors: []. atLeastOneOf() makes sure they are not all empty.
const itemListRules = (field, idField, label, { required, edit = false }) => [
  (required ? body(field) : body(field).optional())
    .isArray({ min: required ? 1 : 0, max: 1000 })
    .withMessage(`${field} must be an array of ${required ? "1 to 1000" : "at most 1000"} ${label}s.`),
  positiveId(body(`${field}.*.${idField}`), idField),
  body(`${field}.*.items`)
    .isArray({ min: edit ? 1 : 0, max: 200 })
    .withMessage(edit
      ? `Each ${label} needs at least one item to add or change.`
      : `Each ${label} needs an items array (empty to clear the ${label}).`),
  positiveId(body(`${field}.*.items.*.masterListId`), "masterListId"),
  quantityRule(body(`${field}.*.items.*.quantity`), { allowZero: edit }),
];

// rooms: [{ roomId, items: [{ masterListId, quantity }] }]
const roomsRules = (options) => itemListRules("rooms", "roomId", "room", options);

// floors: [{ floorId, items: [{ masterListId, quantity }] }]  floor-level items (basement, podium ...)
const floorsRules = (options) => itemListRules("floors", "floorId", "floor", options);

const atLeastOneOf = (fields) =>
  body().custom((value) => {
    if (!fields.some((field) => Array.isArray(value?.[field]) && value[field].length)) {
      throw new Error(`Send at least one of: ${fields.join(", ")}.`);
    }
    return true;
  });

// prices: [{ estimationItemId | masterListId, unitPrice?, gstRate?, labourInstallationCharge?, labourInstallationGstPercent? }]
// labourInstallationCharge is one charge (labour + installation) per unit of the item;
// labourInstallationGstPercent is the GST % on it.
const PRICE_FIELDS = ["unitPrice", "gstRate", "labourInstallationCharge", "labourInstallationGstPercent"];

const pricesRules = ({ required }) => [
  (required ? body("prices") : body("prices").optional())
    .isArray({ min: 1, max: 1000 }).withMessage("prices must be an array of 1 to 1000 rows."),
  body("prices.*").custom((row) => {
    if (!row || typeof row !== "object") throw new Error("Each price row must be an object.");
    const byItem = row.estimationItemId !== undefined;
    const byMaster = row.masterListId !== undefined;
    if (byItem === byMaster) throw new Error("Each price row needs either estimationItemId or masterListId (not both).");
    if (!PRICE_FIELDS.some((field) => row[field] !== undefined)) {
      throw new Error(`Each price row needs at least one of: ${PRICE_FIELDS.join(", ")}.`);
    }
    return true;
  }),
  positiveId(body("prices.*.estimationItemId").optional(), "estimationItemId"),
  positiveId(body("prices.*.masterListId").optional(), "masterListId"),
  priceRule(body("prices.*.unitPrice").optional()),
  gstRule(body("prices.*.gstRate").optional()),
  priceRule(body("prices.*.labourInstallationCharge").optional(), "Labour & installation charge"),
  gstRule(body("prices.*.labourInstallationGstPercent").optional()),
];

// One call: estimation + room items and/or floor items (+ optional charges). Prices are set later (default 0).
exports.createEstimationRules = [
  positiveId(body("prospectProjectId"), "prospectProjectId"),
  positiveId(body("towerId"), "towerId"),
  body("remarks").optional({ values: "null" }).trim().isLength({ max: 2000 })
    .withMessage("Remarks must be 2000 characters or fewer."),
  atLeastOneOf(["rooms", "floors"]),
  ...roomsRules({ required: false }),
  ...floorsRules({ required: false }),
  body("charges").optional().isArray({ max: 100 }).withMessage("charges must be an array of at most 100 charges."),
  ...chargeFieldRules("charges.*.", { isCreate: true }),
];

exports.saveRoomItemsRules = [
  ...exports.estimationIdRule,
  ...roomsRules({ required: true }),
];

exports.saveFloorItemsRules = [
  ...exports.estimationIdRule,
  ...floorsRules({ required: true }),
];

// One update call: { rooms?, floors?, prices?, charges? }
// rooms / floors: add a new item or change a quantity; quantity 0 removes the item.
exports.updateEstimationRules = [
  ...exports.estimationIdRule,
  atLeastOneOf(["rooms", "floors", "prices", "charges"]),
  ...roomsRules({ required: false, edit: true }),
  ...floorsRules({ required: false, edit: true }),
  ...pricesRules({ required: false }),
  body("charges").optional().isArray({ min: 1, max: 100 }).withMessage("charges must be an array of 1 to 100 charges."),
  ...chargeFieldRules("charges.*.", { isCreate: true }),
];

// { mode, floorIds?, unitIds?, unitTypeIds?, roomTypeIds?, items: [{ masterListId, quantity }] }
exports.bulkAssignRules = [
  ...exports.estimationIdRule,
  body("mode").optional().isIn(["ADD", "SET", "REPLACE"]).withMessage("mode must be ADD, SET or REPLACE."),
  ...idList("floorIds", "floorId"),
  ...idList("unitIds", "unitId"),
  ...idList("unitTypeIds", "unitTypeId"),
  ...idList("roomTypeIds", "roomTypeId"),
  body("items").isArray({ min: 1, max: 200 }).withMessage("items must be an array of 1 to 200 items."),
  positiveId(body("items.*.masterListId"), "masterListId"),
  quantityRule(body("items.*.quantity"), { allowZero: true }),
];

// { prices: [{ estimationItemId | masterListId, unitPrice?, gstRate? }] }
exports.updatePricesRules = [
  ...exports.estimationIdRule,
  ...pricesRules({ required: true }),
];

// { charges: [{ name, unitPrice, quantity?, gstRate?, unit?, remarks? }] }
exports.addChargesRules = [
  ...exports.estimationIdRule,
  body("charges").isArray({ min: 1, max: 100 }).withMessage("charges must be an array of 1 to 100 charges."),
  ...chargeFieldRules("charges.*.", { isCreate: true }),
];

exports.updateChargeRules = [
  ...exports.estimationIdRule,
  positiveId(param("chargeId"), "Charge ID"),
  body().custom((value) => {
    const fields = ["name", "unit", "quantity", "unitPrice", "gstRate", "remarks"];
    if (!fields.some((field) => Object.prototype.hasOwnProperty.call(value || {}, field))) {
      throw new Error(`Send at least one of: ${fields.join(", ")}.`);
    }
    return true;
  }),
  ...chargeFieldRules("", { isCreate: false }),
];

exports.deleteChargeRules = [
  ...exports.estimationIdRule,
  positiveId(param("chargeId"), "Charge ID"),
];

exports.rejectEstimationRules = [
  ...exports.estimationIdRule,
  body("reason").optional({ values: "null" }).trim().isLength({ max: 500 })
    .withMessage("Reason must be 500 characters or fewer."),
];
