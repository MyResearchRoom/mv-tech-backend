const { body, param, query } = require("express-validator");

const optionalFalsy = { values: "falsy" };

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

exports.idParamRule = [
  param("id").isInt({ min: 1 }).withMessage("Invalid ID.").toInt(),
];

exports.supplierListRules = [
  query("status").optional(optionalFalsy).isIn(["all", "ACTIVE", "INACTIVE"]).withMessage("Invalid status."),
];

exports.createSupplierRules = [
  body("name").trim().notEmpty().withMessage("Supplier name is required.").isLength({ max: 200 }),
  body("contactPerson").optional({ values: "null" }).trim().isLength({ max: 150 }),
  body("phone").optional({ values: "null" }).trim().isLength({ max: 20 }),
  body("email").optional(optionalFalsy).trim().isEmail().withMessage("Invalid email format.").isLength({ max: 150 }),
  body("gstin")
    .optional(optionalFalsy)
    .trim()
    .isLength({ min: 15, max: 15 })
    .withMessage("GSTIN must be 15 characters."),
  body("stateCode").optional(optionalFalsy).trim().isLength({ min: 2, max: 5 }),
  body("pan").optional(optionalFalsy).trim().isLength({ min: 10, max: 10 }).withMessage("PAN must be 10 characters."),
  body("addressLine1").optional({ values: "null" }).trim().isLength({ max: 255 }),
  body("addressLine2").optional({ values: "null" }).trim().isLength({ max: 255 }),
  body("city").optional({ values: "null" }).trim().isLength({ max: 100 }),
  body("state").optional({ values: "null" }).trim().isLength({ max: 100 }),
  body("pincode").optional({ values: "null" }).trim().isLength({ max: 10 }),
  body("paymentTermsDays").optional().isInt({ min: 0, max: 365 }).withMessage("Payment terms must be 0-365 days.").toInt(),
  body("status").optional().isIn(["ACTIVE", "INACTIVE"]).withMessage("Invalid status."),
];

exports.updateSupplierRules = [
  ...exports.idParamRule,
  body("name").optional().trim().notEmpty().withMessage("Supplier name cannot be empty.").isLength({ max: 200 }),
  body("contactPerson").optional({ values: "null" }).trim().isLength({ max: 150 }),
  body("phone").optional({ values: "null" }).trim().isLength({ max: 20 }),
  body("email").optional(optionalFalsy).trim().isEmail().withMessage("Invalid email format.").isLength({ max: 150 }),
  body("gstin")
    .optional(optionalFalsy)
    .trim()
    .isLength({ min: 15, max: 15 })
    .withMessage("GSTIN must be 15 characters."),
  body("stateCode").optional(optionalFalsy).trim().isLength({ min: 2, max: 5 }),
  body("pan").optional(optionalFalsy).trim().isLength({ min: 10, max: 10 }).withMessage("PAN must be 10 characters."),
  body("addressLine1").optional({ values: "null" }).trim().isLength({ max: 255 }),
  body("addressLine2").optional({ values: "null" }).trim().isLength({ max: 255 }),
  body("city").optional({ values: "null" }).trim().isLength({ max: 100 }),
  body("state").optional({ values: "null" }).trim().isLength({ max: 100 }),
  body("pincode").optional({ values: "null" }).trim().isLength({ max: 10 }),
  body("paymentTermsDays").optional().isInt({ min: 0, max: 365 }).withMessage("Payment terms must be 0-365 days.").toInt(),
  body("status").optional().isIn(["ACTIVE", "INACTIVE"]).withMessage("Invalid status."),
];

// Purchase Requisitions
exports.prIdParamRule = [
  param("prId").isInt({ min: 1 }).withMessage("Invalid requisition ID.").toInt(),
];

exports.projectIdParamRule = [
  param("projectId").isInt({ min: 1 }).withMessage("Invalid project ID.").toInt(),
];

exports.salesOrderIdParamRule = [
  param("salesOrderId").isInt({ min: 1 }).withMessage("Invalid sales order ID.").toInt(),
];

exports.requisitionListRules = [
  query("status")
    .optional(optionalFalsy)
    .isIn(["all", "DRAFT", "PENDING_APPROVAL", "APPROVED", "REJECTED", "ORDERED", "CANCELLED"])
    .withMessage("Invalid requisition status."),
  query("projectId").optional(optionalFalsy).isInt({ min: 1 }).toInt(),
];

exports.createRequisitionRules = [
  body("projectId").optional({ values: "null" }).isInt({ min: 1 }).withMessage("Invalid projectId.").toInt(),
  body("requiredByDate").optional(optionalFalsy).isISO8601({ strict: true }).withMessage("requiredByDate must be YYYY-MM-DD."),
  body("remarks").optional({ values: "null" }).trim(),
  body("items").isArray({ min: 1 }).withMessage("At least one requisition item is required."),
  body("items.*.itemId").isInt({ min: 1 }).withMessage("Valid itemId is required.").toInt(),
  body("items.*.salesOrderId").optional({ values: "null" }).isInt({ min: 1 }).withMessage("Invalid salesOrderId.").toInt(),
  body("items.*.salesOrderItemId").optional({ values: "null" }).isInt({ min: 1 }).withMessage("Invalid salesOrderItemId.").toInt(),
  body("items.*.qty").isFloat({ gt: 0 }).withMessage("Quantity must be greater than zero.").toFloat(),
  body("items.*.unit").optional({ values: "null" }).trim().isLength({ max: 50 }),
  body("items.*.notes").optional({ values: "null" }).trim().isLength({ max: 255 }),
];

exports.updateRequisitionRules = [
  ...exports.idParamRule,
  body("projectId").optional({ values: "null" }).isInt({ min: 1 }).withMessage("Invalid projectId.").toInt(),
  body("requiredByDate").optional(optionalFalsy).isISO8601({ strict: true }).withMessage("requiredByDate must be YYYY-MM-DD."),
  body("remarks").optional({ values: "null" }).trim(),
  body("items").optional().isArray({ min: 1 }).withMessage("At least one requisition item is required."),
  body("items.*.itemId").if(body("items").exists()).isInt({ min: 1 }).withMessage("Valid itemId is required.").toInt(),
  body("items.*.salesOrderId").optional({ values: "null" }).isInt({ min: 1 }).withMessage("Invalid salesOrderId.").toInt(),
  body("items.*.salesOrderItemId").optional({ values: "null" }).isInt({ min: 1 }).withMessage("Invalid salesOrderItemId.").toInt(),
  body("items.*.qty").if(body("items").exists()).isFloat({ gt: 0 }).withMessage("Quantity must be greater than zero.").toFloat(),
  body("items.*.unit").optional({ values: "null" }).trim().isLength({ max: 50 }),
  body("items.*.notes").optional({ values: "null" }).trim().isLength({ max: 255 }),
];

exports.reasonRequiredRule = [
  body("reason").trim().notEmpty().withMessage("Reason is required.").isLength({ max: 500 }),
];

exports.reasonOptionalRule = [
  body("reason").optional({ values: "null" }).trim().isLength({ max: 500 }),
];

// Purchase Orders
exports.poListRules = [
  query("status")
    .optional(optionalFalsy)
    .isIn(["all", "DRAFT", "PENDING_APPROVAL", "APPROVED", "PARTIALLY_RECEIVED", "FULLY_RECEIVED", "CLOSED", "CANCELLED"])
    .withMessage("Invalid PO status."),
  query("supplierId").optional(optionalFalsy).isInt({ min: 1 }).toInt(),
  query("projectId").optional(optionalFalsy).isInt({ min: 1 }).toInt(),
];

exports.suggestedRateRules = [
  query("supplierId").optional(optionalFalsy).isInt({ min: 1 }).withMessage("Invalid supplierId.").toInt(),
  query("itemId").isInt({ min: 1 }).withMessage("Valid itemId is required.").toInt(),
];

exports.createPurchaseOrderRules = [
  body("supplierId").isInt({ min: 1 }).withMessage("Supplier is required.").toInt(),
  body("projectId").optional({ values: "null" }).isInt({ min: 1 }).withMessage("Invalid projectId.").toInt(),
  body("prId").optional({ values: "null" }).isInt({ min: 1 }).withMessage("Invalid prId.").toInt(),
  body("orderDate").optional(optionalFalsy).isISO8601({ strict: true }).withMessage("orderDate must be YYYY-MM-DD."),
  body("expectedDate").optional(optionalFalsy).isISO8601({ strict: true }).withMessage("expectedDate must be YYYY-MM-DD."),
  body("paymentTermsDays").optional().isInt({ min: 0, max: 365 }).toInt(),
  body("deliveryAddress").optional({ values: "null" }).trim(),
  body("termsText").optional({ values: "null" }).trim(),
  body("items")
    .customSanitizer(parseJsonArrayField)
    .isArray({ min: 1 })
    .withMessage("At least one PO line item is required."),
  body("items.*.itemId").isInt({ min: 1 }).withMessage("Valid itemId is required.").toInt(),
  body("items.*.prItemId").optional({ values: "null" }).isInt({ min: 1 }).withMessage("Invalid prItemId.").toInt(),
  body("items.*.orderedQty").isFloat({ gt: 0 }).withMessage("Ordered quantity must be greater than zero.").toFloat(),
  body("items.*.rate").isFloat({ min: 0 }).withMessage("Rate must be non-negative.").toFloat(),
  body("items.*.discountPercent").optional().isFloat({ min: 0, max: 100 }).toFloat(),
  body("items.*.gstRate").optional().isFloat({ min: 0, max: 100 }).toFloat(),
];

exports.updatePurchaseOrderRules = [
  ...exports.idParamRule,
  body("supplierId").optional().isInt({ min: 1 }).withMessage("Invalid supplierId.").toInt(),
  body("projectId").optional({ values: "null" }).isInt({ min: 1 }).withMessage("Invalid projectId.").toInt(),
  body("orderDate").optional(optionalFalsy).isISO8601({ strict: true }).withMessage("orderDate must be YYYY-MM-DD."),
  body("expectedDate").optional(optionalFalsy).isISO8601({ strict: true }).withMessage("expectedDate must be YYYY-MM-DD."),
  body("paymentTermsDays").optional().isInt({ min: 0, max: 365 }).toInt(),
  body("deliveryAddress").optional({ values: "null" }).trim(),
  body("termsText").optional({ values: "null" }).trim(),
  body("removeQuotationDocument").optional().isBoolean().toBoolean(),
  body("items")
    .optional()
    .customSanitizer(parseJsonArrayField)
    .isArray({ min: 1 })
    .withMessage("At least one PO line item is required."),
  body("items.*.itemId").if(body("items").exists()).isInt({ min: 1 }).toInt(),
  body("items.*.prItemId").optional({ values: "null" }).isInt({ min: 1 }).withMessage("Invalid prItemId.").toInt(),
  body("items.*.orderedQty").if(body("items").exists()).isFloat({ gt: 0 }).toFloat(),
  body("items.*.rate").if(body("items").exists()).isFloat({ min: 0 }).toFloat(),
  body("items.*.discountPercent").optional().isFloat({ min: 0, max: 100 }).toFloat(),
  body("items.*.gstRate").optional().isFloat({ min: 0, max: 100 }).toFloat(),
];

exports.createPoFromPrRules = [
  ...exports.prIdParamRule,
  body("supplierId").isInt({ min: 1 }).withMessage("Supplier is required.").toInt(),
  body("projectId").optional({ values: "null" }).isInt({ min: 1 }).toInt(),
  body("orderDate").optional(optionalFalsy).isISO8601({ strict: true }),
  body("expectedDate").optional(optionalFalsy).isISO8601({ strict: true }),
  body("paymentTermsDays").optional().isInt({ min: 0, max: 365 }).toInt(),
  body("deliveryAddress").optional({ values: "null" }).trim(),
  body("termsText").optional({ values: "null" }).trim(),
  body("items").optional().customSanitizer(parseJsonArrayField).isArray(),
];

// Supplier / Purchase Invoices
exports.invoiceListRules = [
  query("status")
    .optional(optionalFalsy)
    .isIn(["all", "DRAFT", "ON_HOLD", "APPROVED", "CANCELLED"])
    .withMessage("Invalid invoice status."),
  query("matchStatus")
    .optional(optionalFalsy)
    .isIn(["all", "MATCHED", "MISMATCH", "NOT_CHECKED"])
    .withMessage("Invalid matchStatus."),
  query("poId").optional(optionalFalsy).isInt({ min: 1 }).toInt(),
];

exports.createInvoiceRules = [
  body("poId").isInt({ min: 1 }).withMessage("Purchase Order is required.").toInt(),
  body("supplierInvoiceNo")
    .trim()
    .notEmpty()
    .withMessage("Supplier invoice number is required.")
    .isLength({ max: 80 }),
  body("supplierInvoiceDate")
    .optional(optionalFalsy)
    .isISO8601({ strict: true })
    .withMessage("supplierInvoiceDate must be YYYY-MM-DD."),
  body("dueDate")
    .optional(optionalFalsy)
    .isISO8601({ strict: true })
    .withMessage("dueDate must be YYYY-MM-DD."),
  body("items")
    .customSanitizer(parseJsonArrayField)
    .isArray({ min: 1 })
    .withMessage("At least one invoice line item is required."),
  body("items.*.itemId").isInt({ min: 1 }).withMessage("Valid itemId is required.").toInt(),
  body("items.*.poItemId").optional({ values: "null" }).isInt({ min: 1 }).toInt(),
  body("items.*.grnItemId").optional({ values: "null" }).isInt({ min: 1 }).toInt(),
  body("items.*.billedQty").isFloat({ gt: 0 }).withMessage("Billed quantity must be > 0.").toFloat(),
  body("items.*.rate").isFloat({ min: 0 }).withMessage("Rate must be non-negative.").toFloat(),
  body("items.*.gstRate").optional({ values: "null" }).isFloat({ min: 0, max: 100 }).toFloat(),
];

exports.updateInvoiceRules = [
  ...exports.idParamRule,
  body("supplierInvoiceNo").optional().trim().notEmpty().withMessage("Supplier invoice number cannot be empty.").isLength({ max: 80 }),
  body("supplierInvoiceDate").optional(optionalFalsy).isISO8601({ strict: true }),
  body("dueDate").optional(optionalFalsy).isISO8601({ strict: true }),
  body("items")
    .optional()
    .customSanitizer(parseJsonArrayField)
    .isArray({ min: 1 })
    .withMessage("At least one invoice line item is required."),
  body("items.*.itemId").if(body("items").exists()).isInt({ min: 1 }).toInt(),
  body("items.*.poItemId").optional({ values: "null" }).isInt({ min: 1 }).toInt(),
  body("items.*.grnItemId").optional({ values: "null" }).isInt({ min: 1 }).toInt(),
  body("items.*.billedQty").if(body("items").exists()).isFloat({ gt: 0 }).toFloat(),
  body("items.*.rate").if(body("items").exists()).isFloat({ min: 0 }).toFloat(),
  body("items.*.gstRate").optional({ values: "null" }).isFloat({ min: 0, max: 100 }).toFloat(),
];

// Debit Notes
exports.debitNoteListRules = [
  query("status").optional(optionalFalsy).isIn(["all", "DRAFT", "SUBMITTED", "CANCELLED"]).withMessage("Invalid debit note status."),
  query("purchaseInvoiceId").optional(optionalFalsy).isInt({ min: 1 }).toInt(),
];

exports.createDebitNoteRules = [
  body("purchaseInvoiceId").isInt({ min: 1 }).withMessage("Purchase invoice is required.").toInt(),
  body("purchaseReturnId").optional({ values: "null" }).isInt({ min: 1 }).toInt(),
  body("date").optional(optionalFalsy).isISO8601({ strict: true }).withMessage("date must be YYYY-MM-DD."),
  body("reason").trim().notEmpty().withMessage("Debit note reason is required.").isLength({ max: 500 }),
  body("items").isArray({ min: 1 }).withMessage("At least one debit note line item is required."),
  body("items.*.itemId").isInt({ min: 1 }).withMessage("Valid itemId is required.").toInt(),
  body("items.*.qty").isFloat({ gt: 0 }).withMessage("Quantity must be > 0.").toFloat(),
  body("items.*.rate").isFloat({ min: 0 }).withMessage("Rate must be non-negative.").toFloat(),
  body("items.*.gstRate").optional({ values: "null" }).isFloat({ min: 0, max: 100 }).toFloat(),
];
