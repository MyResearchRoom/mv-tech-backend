const router = require("express").Router();
const authenticate = require("../middlewares/authMiddleware");
const checkAccess = require("../middlewares/checkAccess");
const { validate } = require("../middlewares/validations");
const directQuotationController = require("../controllers/directQuotationController");
const {
  createDirectQuotationRules,
  updateDirectQuotationRules,
  quotationIdRule,
  quotationNoRule,
  statusRemarksRules,
  rejectQuotationRules,
  reviseQuotationRules,
  listQuotationRules,
  summaryRules,
  clientOptionsRules,
} = require("../middlewares/directQuotationValidation");
const { MODULE_KEYS } = require("../utils/constants");

// made and listed in Quotations & PO
const QUOTATION_SCREENS = [MODULE_KEYS.QUOTATIONS_PO];
// read-only view, also opened from a client's details
const QUOTATION_READ_SCREENS = [...QUOTATION_SCREENS, MODULE_KEYS.CLIENTS];

router.use(authenticate());


router.get(
  "/list",
  checkAccess(QUOTATION_READ_SCREENS),
  listQuotationRules,
  validate,
  directQuotationController.listQuotations
);

// metric cards and status chip counts of the Quotations page
router.get(
  "/summary",
  checkAccess(QUOTATION_READ_SCREENS),
  summaryRules,
  validate,
  directQuotationController.getSummary
);

router.get(
  "/getById/:id",
  checkAccess(QUOTATION_READ_SCREENS),
  quotationIdRule,
  validate,
  directQuotationController.getQuotationById
);

router.get(
  "/revisions/:quotationNo",
  checkAccess(QUOTATION_READ_SCREENS),
  quotationNoRule,
  validate,
  directQuotationController.getQuotationRevisions
);

router.use(checkAccess(QUOTATION_SCREENS));

/* ---------------- form options ---------------- */

// active clients of a company for the "Existing client" dropdown
router.get(
  "/clients",
  clientOptionsRules,
  validate,
  directQuotationController.getClientOptions
);

/* ---------------- create / edit / delete ---------------- */

router.post(
  "/add",
  createDirectQuotationRules,
  validate,
  directQuotationController.createQuotation
);

router.put(
  "/edit/:id",
  updateDirectQuotationRules,
  validate,
  directQuotationController.updateQuotation
);

router.delete(
  "/delete/:id",
  quotationIdRule,
  validate,
  directQuotationController.deleteQuotation
);

/* ---------------- status changes ---------------- */

router.post("/:id/send", quotationIdRule, validate, directQuotationController.sendQuotation);
router.post("/:id/accept", statusRemarksRules, validate, directQuotationController.acceptQuotation);
router.post("/:id/reject", rejectQuotationRules, validate, directQuotationController.rejectQuotation);
router.post("/:id/cancel", statusRemarksRules, validate, directQuotationController.cancelQuotation);
router.post("/:id/revise", reviseQuotationRules, validate, directQuotationController.reviseQuotation);

module.exports = router;
