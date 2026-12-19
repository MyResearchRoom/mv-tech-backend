// Quotations (one tower, one APPROVED estimation version). Mounted at /api/quotation.

const router = require("express").Router();
const authenticate = require("../middlewares/authMiddleware");
const checkAccess = require("../middlewares/checkAccess");
const { validate } = require("../middlewares/validations");
const quotationController = require("../controllers/quotationController");
const {
  createQuotationRules,
  updateQuotationRules,
  quotationIdRule,
  quotationNoRule,
  statusRemarksRules,
  rejectQuotationRules,
  reviseQuotationRules,
  listQuotationRules,
  approvedEstimationsRules,
  estimationFloorsRules,
} = require("../middlewares/quotationValidation");
const { MODULE_KEYS } = require("../utils/constants");

// created from Prospect details, listed in Quotations & PO
const QUOTATION_SCREENS = [MODULE_KEYS.PROSPECTS, MODULE_KEYS.QUOTATIONS_PO];

router.use(authenticate(), checkAccess(QUOTATION_SCREENS));

/* ---------------- reference BOQ options ---------------- */

router.get(
  "/approvedEstimations",
  approvedEstimationsRules,
  validate,
  quotationController.getApprovedEstimations
);


router.get(
  "/estimationFloors/:estimationId",
  estimationFloorsRules,
  validate,
  quotationController.getEstimationFloors
);

/* ---------------- create / read / edit ---------------- */

router.post(
  "/add",
  createQuotationRules,
  validate,
  quotationController.createQuotation
);

router.get(
  "/list",
  listQuotationRules,
  validate,
  quotationController.listQuotations
);

router.get(
  "/getById/:id",
  quotationIdRule,
  validate,
  quotationController.getQuotationById
);

router.get(
  "/revisions/:quotationNo",
  quotationNoRule,
  validate,
  quotationController.getQuotationRevisions
);

router.put(
  "/edit/:id",
  updateQuotationRules,
  validate,
  quotationController.updateQuotation
);

router.delete(
  "/delete/:id",
  quotationIdRule,
  validate,
  quotationController.deleteQuotation
);


router.post(
  "/:id/send",
  quotationIdRule,
  validate,
  quotationController.sendQuotation
);

router.post(
  "/:id/accept",
  statusRemarksRules,
  validate,
  quotationController.acceptQuotation
);

router.post(
  "/:id/reject",
  rejectQuotationRules,
  validate,
  quotationController.rejectQuotation
);

router.post(
  "/:id/cancel",
  statusRemarksRules,
  validate,
  quotationController.cancelQuotation
);

router.post(
  "/:id/revise",
  reviseQuotationRules,
  validate,
  quotationController.reviseQuotation
);

module.exports = router;
