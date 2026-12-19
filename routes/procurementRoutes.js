const router = require("express").Router();
const authenticate = require("../middlewares/authMiddleware");
const checkAccess = require("../middlewares/checkAccess");
const { requireRoles } = require("../middlewares/requireRoles");
const { requireCompanyScope } = require("../utils/companyScope");
const { validate } = require("../middlewares/validations");
const { uploadInventoryDocument } = require("../middlewares/upload");
const {
  idParamRule,
  supplierListRules,
  createSupplierRules,
  updateSupplierRules,
  requisitionListRules,
  projectIdParamRule,
  salesOrderIdParamRule,
  createRequisitionRules,
  updateRequisitionRules,
  reasonRequiredRule,
  reasonOptionalRule,
  poListRules,
  suggestedRateRules,
  createPurchaseOrderRules,
  updatePurchaseOrderRules,
  createPoFromPrRules,
  invoiceListRules,
  createInvoiceRules,
  updateInvoiceRules,
  debitNoteListRules,
  createDebitNoteRules,
} = require("../middlewares/procurementValidation");
const procurementController = require("../controllers/procurementController");
const { ADMIN, ACCOUNT_MANAGER, INVENTORY_MANAGER, PROJECT_MANAGER, MODULE_KEYS } = require("../utils/constants");

const READ_PROJECT_SCREENS = [MODULE_KEYS.PROCUREMENT, MODULE_KEYS.INVENTORY_GRN, MODULE_KEYS.EXECUTION];
const READ_CROSS_SCREENS = [MODULE_KEYS.PROCUREMENT, MODULE_KEYS.INVENTORY_GRN];

const VIEW_ROLES = [ADMIN, ACCOUNT_MANAGER, INVENTORY_MANAGER, PROJECT_MANAGER];
const PR_EDIT_ROLES = [ADMIN, INVENTORY_MANAGER, PROJECT_MANAGER];
const PR_APPROVE_ROLES = [ADMIN, ACCOUNT_MANAGER];
const PO_EDIT_ROLES = [ADMIN, INVENTORY_MANAGER];
const PO_APPROVE_ROLES = [ADMIN, ACCOUNT_MANAGER];
const FINANCE_ROLES = [ADMIN, ACCOUNT_MANAGER];

router.use(authenticate());

// Company projects & sales orders helpers for dropdowns
router.get("/projects", checkAccess(READ_PROJECT_SCREENS), requireRoles(VIEW_ROLES), requireCompanyScope, procurementController.getCompanyProjects);
router.get("/sales-orders", checkAccess([MODULE_KEYS.PROCUREMENT, MODULE_KEYS.PROJECTS]), requireRoles(VIEW_ROLES), requireCompanyScope, procurementController.getSalesOrdersForProcurement);

// Suppliers
router.get("/suppliers", checkAccess(READ_CROSS_SCREENS), requireRoles(VIEW_ROLES), requireCompanyScope, supplierListRules, validate, procurementController.getSuppliers);
router.get("/suppliers/:id", checkAccess(READ_CROSS_SCREENS), requireRoles(VIEW_ROLES), requireCompanyScope, idParamRule, validate, procurementController.getSupplierById);
router.post("/suppliers", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles(PO_EDIT_ROLES), requireCompanyScope, createSupplierRules, validate, procurementController.createSupplier);
router.put("/suppliers/:id", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles(PO_EDIT_ROLES), requireCompanyScope, updateSupplierRules, validate, procurementController.updateSupplier);
router.delete("/suppliers/:id", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles(PO_EDIT_ROLES), requireCompanyScope, idParamRule, validate, procurementController.deleteSupplier);

// Purchase Requisitions
router.get("/requisitions", checkAccess([MODULE_KEYS.PROCUREMENT, MODULE_KEYS.PROJECTS]), requireRoles(VIEW_ROLES), requireCompanyScope, requisitionListRules, validate, procurementController.getRequisitions);
router.get("/requisitions/sales-order/:salesOrderId/prefill", checkAccess([MODULE_KEYS.PROCUREMENT, MODULE_KEYS.PROJECTS]), requireRoles(PR_EDIT_ROLES), requireCompanyScope, salesOrderIdParamRule, validate, procurementController.getSalesOrderPrefill);
router.get("/requisitions/project/:projectId/items", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles(VIEW_ROLES), requireCompanyScope, projectIdParamRule, validate, procurementController.getPendingRequisitionItemsForProject);
router.get("/requisitions/:id", checkAccess([MODULE_KEYS.PROCUREMENT, MODULE_KEYS.PROJECTS]), requireRoles(VIEW_ROLES), requireCompanyScope, idParamRule, validate, procurementController.getRequisitionById);
router.post("/requisitions", checkAccess([MODULE_KEYS.PROCUREMENT, MODULE_KEYS.PROJECTS]), requireRoles(PR_EDIT_ROLES), requireCompanyScope, createRequisitionRules, validate, procurementController.createRequisition);
router.put("/requisitions/:id", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles(PR_EDIT_ROLES), requireCompanyScope, updateRequisitionRules, validate, procurementController.updateRequisition);
router.delete("/requisitions/:id", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles(PR_EDIT_ROLES), requireCompanyScope, idParamRule, validate, procurementController.deleteRequisition);
router.post("/requisitions/:id/submit", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles(PR_EDIT_ROLES), requireCompanyScope, idParamRule, validate, procurementController.submitRequisition);
router.post("/requisitions/:id/approve", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles(PR_APPROVE_ROLES), requireCompanyScope, idParamRule, validate, procurementController.approveRequisition);
router.post("/requisitions/:id/reject", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles(PR_APPROVE_ROLES), requireCompanyScope, idParamRule, reasonRequiredRule, validate, procurementController.rejectRequisition);
router.post("/requisitions/:id/cancel", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles(PR_EDIT_ROLES), requireCompanyScope, idParamRule, reasonOptionalRule, validate, procurementController.cancelRequisition);

// Purchase Orders
router.get("/purchase-orders", checkAccess([MODULE_KEYS.PROCUREMENT, MODULE_KEYS.INVENTORY_GRN, MODULE_KEYS.PROJECTS]), requireRoles(VIEW_ROLES), requireCompanyScope, poListRules, validate, procurementController.getPurchaseOrders);
router.get("/purchase-orders/suggested-rate", checkAccess(READ_CROSS_SCREENS), requireRoles(VIEW_ROLES), requireCompanyScope, suggestedRateRules, validate, procurementController.getSuggestedRate);
router.get("/purchase-orders/:id", checkAccess([MODULE_KEYS.PROCUREMENT, MODULE_KEYS.INVENTORY_GRN, MODULE_KEYS.PROJECTS]), requireRoles(VIEW_ROLES), requireCompanyScope, idParamRule, validate, procurementController.getPurchaseOrderById);
router.get("/purchase-orders/:id/receivable-lines", checkAccess(READ_CROSS_SCREENS), requireRoles(VIEW_ROLES), requireCompanyScope, idParamRule, validate, procurementController.getReceivableLines);
router.post(
  "/purchase-orders",
  checkAccess(MODULE_KEYS.PROCUREMENT),
  requireRoles(PO_EDIT_ROLES),
  uploadInventoryDocument,
  requireCompanyScope,
  createPurchaseOrderRules,
  validate,
  procurementController.createPurchaseOrder
);
router.post(
  "/purchase-orders/from-requisition/:prId",
  checkAccess(MODULE_KEYS.PROCUREMENT),
  requireRoles(PO_EDIT_ROLES),
  uploadInventoryDocument,
  requireCompanyScope,
  createPoFromPrRules,
  validate,
  procurementController.createPoFromRequisition
);
router.put(
  "/purchase-orders/:id",
  checkAccess(MODULE_KEYS.PROCUREMENT),
  requireRoles(PO_EDIT_ROLES),
  uploadInventoryDocument,
  requireCompanyScope,
  updatePurchaseOrderRules,
  validate,
  procurementController.updatePurchaseOrder
);
router.post("/purchase-orders/:id/submit", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles(PO_EDIT_ROLES), requireCompanyScope, idParamRule, validate, procurementController.submitPurchaseOrder);
router.post("/purchase-orders/:id/approve", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles(PO_APPROVE_ROLES), requireCompanyScope, idParamRule, validate, procurementController.approvePurchaseOrder);
router.post("/purchase-orders/:id/reject", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles(PO_APPROVE_ROLES), requireCompanyScope, idParamRule, reasonRequiredRule, validate, procurementController.rejectPurchaseOrder);
router.post("/purchase-orders/:id/cancel", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles(PO_EDIT_ROLES), requireCompanyScope, idParamRule, reasonOptionalRule, validate, procurementController.cancelPurchaseOrder);
router.post("/purchase-orders/:id/close-short", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles(PO_EDIT_ROLES), requireCompanyScope, idParamRule, reasonRequiredRule, validate, procurementController.closeShortPurchaseOrder);

// Supplier Invoices (3-way match) — uploadInventoryDocument parses multipart before requireCompanyScope
router.get("/purchase-invoices", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles(VIEW_ROLES), requireCompanyScope, invoiceListRules, validate, procurementController.getPurchaseInvoices);
router.get("/purchase-invoices/:id", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles(VIEW_ROLES), requireCompanyScope, idParamRule, validate, procurementController.getPurchaseInvoiceById);
router.post(
  "/purchase-invoices",
  checkAccess(MODULE_KEYS.PROCUREMENT),
  requireRoles(FINANCE_ROLES),
  uploadInventoryDocument,
  requireCompanyScope,
  createInvoiceRules,
  validate,
  procurementController.createPurchaseInvoice
);
router.put(
  "/purchase-invoices/:id",
  checkAccess(MODULE_KEYS.PROCUREMENT),
  requireRoles(FINANCE_ROLES),
  uploadInventoryDocument,
  requireCompanyScope,
  updateInvoiceRules,
  validate,
  procurementController.updatePurchaseInvoice
);
router.post("/purchase-invoices/:id/match", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles(FINANCE_ROLES), requireCompanyScope, idParamRule, validate, procurementController.matchPurchaseInvoice);
router.post("/purchase-invoices/:id/approve", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles(FINANCE_ROLES), requireCompanyScope, idParamRule, validate, procurementController.approvePurchaseInvoice);
router.post("/purchase-invoices/:id/override", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles([ADMIN]), requireCompanyScope, idParamRule, reasonRequiredRule, validate, procurementController.overridePurchaseInvoice);
router.post("/purchase-invoices/:id/cancel", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles(FINANCE_ROLES), requireCompanyScope, idParamRule, reasonRequiredRule, validate, procurementController.cancelPurchaseInvoice);

// Debit Notes
router.get("/debit-notes", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles(VIEW_ROLES), requireCompanyScope, debitNoteListRules, validate, procurementController.getDebitNotes);
router.get("/debit-notes/:id", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles(VIEW_ROLES), requireCompanyScope, idParamRule, validate, procurementController.getDebitNoteById);
router.post("/debit-notes", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles(FINANCE_ROLES), requireCompanyScope, createDebitNoteRules, validate, procurementController.createDebitNote);
router.post("/debit-notes/:id/submit", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles(FINANCE_ROLES), requireCompanyScope, idParamRule, validate, procurementController.submitDebitNote);
router.post("/debit-notes/:id/cancel", checkAccess(MODULE_KEYS.PROCUREMENT), requireRoles(FINANCE_ROLES), requireCompanyScope, idParamRule, reasonRequiredRule, validate, procurementController.cancelDebitNote);

module.exports = router;
