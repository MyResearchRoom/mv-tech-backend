const { body, param, query } = require("express-validator");

const optionalFalsy = { values: "falsy" };

exports.itemIdParamRule = [
  param("itemId").isInt({ min: 1 }).withMessage("Invalid item ID.").toInt(),
];

exports.idParamRule = [
  param("id").isInt({ min: 1 }).withMessage("Invalid ID.").toInt(),
];

exports.stockListRules = [
  query("warehouseId").optional(optionalFalsy).isInt({ min: 1 }).withMessage("Invalid warehouseId.").toInt(),
  query("category").optional(optionalFalsy).trim().isLength({ max: 150 }),
  query("stockStatus")
    .optional(optionalFalsy)
    .isIn(["all", "inStock", "lowStock", "outOfStock", "quarantined"])
    .withMessage("Invalid stockStatus filter."),
];

exports.ledgerListRules = [
  query("itemId").optional(optionalFalsy).isInt({ min: 1 }).withMessage("Invalid itemId.").toInt(),
  query("warehouseId").optional(optionalFalsy).isInt({ min: 1 }).withMessage("Invalid warehouseId.").toInt(),
  query("voucherType")
    .optional(optionalFalsy)
    .isIn(["all", "GRN", "PURCHASE_RETURN", "MATERIAL_ISSUE", "OPENING", "ADJUSTMENT"])
    .withMessage("Invalid voucherType."),
  query("fromDate").optional(optionalFalsy).isISO8601({ strict: true }).withMessage("fromDate must be YYYY-MM-DD."),
  query("toDate").optional(optionalFalsy).isISO8601({ strict: true }).withMessage("toDate must be YYYY-MM-DD."),
];

exports.warehouseListRules = [
  query("type").optional(optionalFalsy).isIn(["all", "MAIN", "REJECTED", "SITE"]).withMessage("Invalid warehouse type."),
  query("status").optional(optionalFalsy).isIn(["all", "ACTIVE", "INACTIVE"]).withMessage("Invalid status."),
];

exports.createWarehouseRules = [
  body("name").trim().notEmpty().withMessage("Warehouse name is required.").isLength({ max: 150 }),
  body("code").trim().notEmpty().withMessage("Warehouse code is required.").isLength({ max: 30 }),
  body("type").optional().isIn(["MAIN", "REJECTED", "SITE"]).withMessage("Type must be MAIN, REJECTED, or SITE."),
  body("projectId").optional({ values: "null" }).isInt({ min: 1 }).withMessage("Invalid projectId.").toInt(),
  body("address").optional({ values: "null" }).trim(),
  body("isDefault").optional().isBoolean().toBoolean(),
  body("status").optional().isIn(["ACTIVE", "INACTIVE"]).withMessage("Invalid status."),
];

exports.updateWarehouseRules = [
  ...exports.idParamRule,
  body("name").optional().trim().notEmpty().withMessage("Warehouse name cannot be empty.").isLength({ max: 150 }),
  body("code").optional().trim().notEmpty().withMessage("Warehouse code cannot be empty.").isLength({ max: 30 }),
  body("type").optional().isIn(["MAIN", "REJECTED", "SITE"]).withMessage("Type must be MAIN, REJECTED, or SITE."),
  body("projectId").optional({ values: "null" }).isInt({ min: 1 }).withMessage("Invalid projectId.").toInt(),
  body("address").optional({ values: "null" }).trim(),
  body("isDefault").optional().isBoolean().toBoolean(),
  body("status").optional().isIn(["ACTIVE", "INACTIVE"]).withMessage("Invalid status."),
];

exports.updateSettingsRules = [
  body("overReceiptPercent")
    .optional()
    .isFloat({ min: 0, max: 100 })
    .withMessage("Over-receipt tolerance must be between 0 and 100.")
    .toFloat(),
  body("qtyTolerancePercent")
    .optional()
    .isFloat({ min: 0, max: 100 })
    .withMessage("Quantity tolerance must be between 0 and 100.")
    .toFloat(),
  body("priceTolerancePercent")
    .optional()
    .isFloat({ min: 0, max: 100 })
    .withMessage("Price tolerance must be between 0 and 100.")
    .toFloat(),
  body("allowNegativeStock").optional().isBoolean().withMessage("allowNegativeStock must be boolean.").toBoolean(),
  body("autoReserveProjectStock").optional().isBoolean().withMessage("autoReserveProjectStock must be boolean.").toBoolean(),
];

const parseJsonArrayField = (val) => {
  if (Array.isArray(val)) return val;
  if (typeof val === "string") {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : val;
    } catch {
      return val;
    }
  }
  return val;
};

exports.poIdParamRule = [
  param("poId").isInt({ min: 1 }).withMessage("Invalid PO ID.").toInt(),
];

exports.grnListRules = [
  query("status").optional(optionalFalsy).isIn(["all", "DRAFT", "SUBMITTED", "CANCELLED"]).withMessage("Invalid GRN status."),
  query("poId").optional(optionalFalsy).isInt({ min: 1 }).toInt(),
  query("fromDate").optional(optionalFalsy).isISO8601({ strict: true }),
  query("toDate").optional(optionalFalsy).isISO8601({ strict: true }),
];

exports.createGrnRules = [
  body("poId").isInt({ min: 1 }).withMessage("Purchase Order ID is required.").toInt(),
  body("postingDate").optional(optionalFalsy).isISO8601({ strict: true }).withMessage("Posting date must be YYYY-MM-DD."),
  body("supplierChallanNo").trim().notEmpty().withMessage("Supplier challan number is required.").isLength({ max: 80 }),
  body("challanDate").optional(optionalFalsy).isISO8601({ strict: true }).withMessage("Challan date must be YYYY-MM-DD."),
  body("vehicleNo").optional({ values: "null" }).trim().isLength({ max: 40 }),
  body("acceptedWarehouseId").isInt({ min: 1 }).withMessage("Accepted warehouse is required.").toInt(),
  body("rejectedWarehouseId").optional(optionalFalsy).isInt({ min: 1 }).withMessage("Invalid rejected warehouse ID.").toInt(),
  body("remarks").optional({ values: "null" }).trim(),
  body("items")
    .customSanitizer(parseJsonArrayField)
    .isArray({ min: 1 })
    .withMessage("At least one GRN item line is required."),
  body("items.*.poItemId").isInt({ min: 1 }).withMessage("poItemId is required.").toInt(),
  body("items.*.receivedQty").isFloat({ min: 0 }).withMessage("receivedQty must be >= 0.").toFloat(),
  body("items.*.acceptedQty").isFloat({ min: 0 }).withMessage("acceptedQty must be >= 0.").toFloat(),
  body("items.*.rejectedQty").optional().isFloat({ min: 0 }).withMessage("rejectedQty must be >= 0.").toFloat(),
  body("items.*.rejectReasonId").optional({ values: "null" }).isInt({ min: 1 }).toInt(),
  body("items.*.rejectRemarks").optional({ values: "null" }).trim().isLength({ max: 255 }),
  body("items.*.acceptedWarehouseId").optional({ values: "null" }).isInt({ min: 1 }).toInt(),
  body("items.*.rejectedWarehouseId").optional({ values: "null" }).isInt({ min: 1 }).toInt(),
];

exports.updateGrnRules = [
  ...exports.idParamRule,
  body("postingDate").optional(optionalFalsy).isISO8601({ strict: true }),
  body("supplierChallanNo").optional().trim().notEmpty().withMessage("Challan number cannot be empty.").isLength({ max: 80 }),
  body("challanDate").optional(optionalFalsy).isISO8601({ strict: true }),
  body("vehicleNo").optional({ values: "null" }).trim().isLength({ max: 40 }),
  body("acceptedWarehouseId").optional().isInt({ min: 1 }).toInt(),
  body("rejectedWarehouseId").optional(optionalFalsy).isInt({ min: 1 }).toInt(),
  body("remarks").optional({ values: "null" }).trim(),
  body("items")
    .optional()
    .customSanitizer(parseJsonArrayField)
    .isArray({ min: 1 })
    .withMessage("At least one GRN item line is required."),
  body("items.*.poItemId").if(body("items").exists()).isInt({ min: 1 }).toInt(),
  body("items.*.receivedQty").if(body("items").exists()).isFloat({ min: 0 }).toFloat(),
  body("items.*.acceptedQty").if(body("items").exists()).isFloat({ min: 0 }).toFloat(),
  body("items.*.rejectedQty").optional().isFloat({ min: 0 }).toFloat(),
  body("items.*.rejectReasonId").optional({ values: "null" }).isInt({ min: 1 }).toInt(),
  body("items.*.rejectRemarks").optional({ values: "null" }).trim().isLength({ max: 255 }),
];

exports.cancelReasonRule = [
  body("reason").trim().notEmpty().withMessage("Cancellation reason is required.").isLength({ max: 500 }),
];

// Purchase Returns
exports.purchaseReturnListRules = [
  query("status").optional(optionalFalsy).isIn(["all", "DRAFT", "SUBMITTED", "CANCELLED"]).withMessage("Invalid return status."),
  query("grnId").optional(optionalFalsy).isInt({ min: 1 }).toInt(),
];

exports.createPurchaseReturnRules = [
  body("grnId").isInt({ min: 1 }).withMessage("GRN ID is required.").toInt(),
  body("returnDate").optional(optionalFalsy).isISO8601({ strict: true }).withMessage("returnDate must be YYYY-MM-DD."),
  body("warehouseId").optional({ values: "null" }).isInt({ min: 1 }).toInt(),
  body("reason").trim().notEmpty().withMessage("Return reason is required.").isLength({ max: 500 }),
  body("transporterVehicle").optional({ values: "null" }).trim().isLength({ max: 80 }),
  body("items").isArray({ min: 1 }).withMessage("At least one return item line is required."),
  body("items.*.grnItemId").isInt({ min: 1 }).withMessage("grnItemId is required.").toInt(),
  body("items.*.qty").isFloat({ gt: 0 }).withMessage("Return qty must be > 0.").toFloat(),
  body("items.*.sourceBucket")
    .optional()
    .isIn(["ACCEPTED", "REJECTED"])
    .withMessage("sourceBucket must be ACCEPTED or REJECTED."),
  body("items.*.replacementExpected").optional().isBoolean().toBoolean(),
];

// Stock Reservations
exports.reservationListRules = [
  query("status").optional(optionalFalsy).isIn(["all", "ACTIVE", "RELEASED", "FULFILLED"]).withMessage("Invalid reservation status."),
  query("projectId").optional(optionalFalsy).isInt({ min: 1 }).toInt(),
  query("itemId").optional(optionalFalsy).isInt({ min: 1 }).toInt(),
  query("warehouseId").optional(optionalFalsy).isInt({ min: 1 }).toInt(),
];

exports.createReservationRules = [
  body("projectId").isInt({ min: 1 }).withMessage("Project is required.").toInt(),
  body("itemId").isInt({ min: 1 }).withMessage("Item is required.").toInt(),
  body("warehouseId").isInt({ min: 1 }).withMessage("Warehouse is required.").toInt(),
  body("qty").isFloat({ gt: 0 }).withMessage("Reservation qty must be > 0.").toFloat(),
  body("remarks").optional({ values: "null" }).trim(),
];

// Material Issues
exports.materialIssueListRules = [
  query("status").optional(optionalFalsy).isIn(["all", "DRAFT", "SUBMITTED", "CANCELLED"]).withMessage("Invalid issue status."),
  query("projectId").optional(optionalFalsy).isInt({ min: 1 }).toInt(),
  query("warehouseId").optional(optionalFalsy).isInt({ min: 1 }).toInt(),
];

exports.createMaterialIssueRules = [
  body("projectId").isInt({ min: 1 }).withMessage("Project is required.").toInt(),
  body("warehouseId").isInt({ min: 1 }).withMessage("Warehouse is required.").toInt(),
  body("issueDate").optional(optionalFalsy).isISO8601({ strict: true }).withMessage("issueDate must be YYYY-MM-DD."),
  body("issuedTo").optional({ values: "null" }).trim().isLength({ max: 150 }),
  body("remarks").optional({ values: "null" }).trim(),
  body("items").isArray({ min: 1 }).withMessage("At least one issue item is required."),
  body("items.*.itemId").isInt({ min: 1 }).withMessage("Valid itemId is required.").toInt(),
  body("items.*.reservationId").optional({ values: "null" }).isInt({ min: 1 }).toInt(),
  body("items.*.qty").isFloat({ gt: 0 }).withMessage("Issue qty must be > 0.").toFloat(),
];
