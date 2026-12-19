// Contractor master: installation contractors for work orders (managed from the Work Orders tab).
// Mounted at /api/contractor (routes/index.js).

const router = require("express").Router();
const { param, query, body } = require("express-validator");
const authenticate = require("../middlewares/authMiddleware");
const checkAccess = require("../middlewares/checkAccess");
const { validate } = require("../middlewares/validations");
const { MODULE_KEYS } = require("../utils/constants");
const controller = require("../controllers/contractorController");

const idParam = param("id").isInt({ min: 1 }).withMessage("Invalid contractor id").toInt();
const optionalText = (name, label, max) =>
  body(name).optional({ values: "null" }).isString().withMessage(`${label} must be text`).bail()
    .trim().isLength({ max }).withMessage(`${label} must be at most ${max} characters`);

const formRules = (required) => [
  (required ? body("name") : body("name").optional())
    .isString().withMessage("Contractor name is required").bail()
    .trim().notEmpty().withMessage("Contractor name is required").bail()
    .isLength({ max: 200 }).withMessage("Name must be at most 200 characters"),
  optionalText("contactPerson", "Contact person", 150),
  body("phone").optional({ values: "falsy" }).trim().matches(/^[0-9+\-\s]{7,20}$/).withMessage("Enter a valid phone number"),
  body("email").optional({ values: "falsy" }).trim().isEmail().withMessage("Enter a valid email"),
  optionalText("gstin", "GSTIN", 15),
  optionalText("pan", "PAN", 10),
  optionalText("stateCode", "GST state code", 5),
  optionalText("addressLine1", "Address line 1", 255),
  optionalText("addressLine2", "Address line 2", 255),
  optionalText("city", "City", 100),
  optionalText("state", "State", 100),
  body("pincode").optional({ values: "falsy" }).trim().matches(/^\d{6}$/).withMessage("Pincode must be 6 digits"),
  optionalText("workType", "Type of work", 150),
  optionalText("labourLicenceNo", "Labour licence no.", 100),
  optionalText("pfNo", "PF no.", 50),
  optionalText("esicNo", "ESIC no.", 50),
  body("insuranceValidTill").optional({ values: "falsy" }).isISO8601().withMessage("Insurance date must be a valid date"),
  body("paymentTermsDays").optional({ values: "falsy" }).isInt({ min: 0, max: 365 }).withMessage("Payment terms must be 0 to 365 days"),
  body("status").optional().isIn(["ACTIVE", "INACTIVE"]).withMessage("Invalid status"),
  optionalText("remarks", "Remarks", 500),
];

router.use(authenticate(), checkAccess(MODULE_KEYS.PROJECTS));

router.get(
  "/list",
  [
    query("status").optional({ values: "falsy" }).isIn(["ACTIVE", "INACTIVE"]).withMessage("Invalid status"),
    query("search").optional().isString().trim().isLength({ max: 100 }),
  ],
  validate,
  controller.list
);
router.get("/getById/:id", [idParam], validate, controller.getById);
router.post("/add", formRules(true), validate, controller.create);
router.put("/edit/:id", [idParam, ...formRules(false)], validate, controller.update);
router.delete("/delete/:id", [idParam], validate, controller.remove);

module.exports = router;
