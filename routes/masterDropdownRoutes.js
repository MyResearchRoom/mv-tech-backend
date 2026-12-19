const router = require("express").Router();
const authenticate = require("../middlewares/authMiddleware");
const { validate } = require("../middlewares/validations");

const {
  createMasterDropdownRules,
  updateMasterDropdownRules,
  masterDropdownIdRule,
  masterDropdownListRules,
} = require("../middlewares/masterDropdownValidation");

const masterDropdownController = require("../controllers/masterDropdownController");

// Shared by the dropdowns of every screen (prospects, inventory, settings, employees):
// any logged-in user, no screen check.

router.get(
  "/getTypeCodes",
  authenticate(),
  masterDropdownController.getMasterTypeCodes
);

router.post(
  "/add",
  authenticate(),
  createMasterDropdownRules,
  validate,
  masterDropdownController.addMasterDropdownValue
);

router.get(
  "/getAll",
  authenticate(),
  masterDropdownListRules,
  validate,
  masterDropdownController.getAllMasterDropdownValues
);

router.get(
  "/getById/:id",
  authenticate(),
  masterDropdownIdRule,
  validate,
  masterDropdownController.getMasterDropdownValueById
);

router.put(
  "/edit/:id",
  authenticate(),
  updateMasterDropdownRules,
  validate,
  masterDropdownController.updateMasterDropdownValue
);

router.delete(
  "/delete/:id",
  authenticate(),
  masterDropdownIdRule,
  validate,
  masterDropdownController.deleteMasterDropdownValue
);

module.exports = router;
