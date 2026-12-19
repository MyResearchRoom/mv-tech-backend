const express = require("express");
const router = express.Router();
const authenticate = require("../middlewares/authMiddleware");
const { upload } = require("../middlewares/upload");
const companyController = require("../controllers/companyController");
const checkAccess = require("../middlewares/checkAccess");
const { MODULE_KEYS } = require("../utils/constants");
const {
  validateCompany,
  validateCompanyUpdate,
} = require("../middlewares/companyValidation");

router.post(
  "/",
  authenticate(), checkAccess(MODULE_KEYS.SETTINGS),
  upload.fields([{ name: "logo", maxCount: 1 }, { name: "documents" }]),
  validateCompany,
  companyController.addCompany
);

router.get(
  "/getAllCompanies",
 authenticate(),
  companyController.getAllCompanies
);

router.get(
  "/getCompanyById/:id",
 authenticate(),
  companyController.getCompanyById
);

router.patch(
  "/updateCompany/:id",
 authenticate(), checkAccess(MODULE_KEYS.SETTINGS),
  upload.fields([{ name: "logo", maxCount: 1 }, { name: "documents" }]),
  validateCompanyUpdate,
  companyController.updateCompany
);

router.patch(
  "/toggleCompanyStatus/:id",
 authenticate(), checkAccess(MODULE_KEYS.SETTINGS),
  companyController.toggleCompanyStatus
);

router.delete(
  "/deleteCompany/:id",
 authenticate(), checkAccess(MODULE_KEYS.SETTINGS),
  companyController.deleteCompany
);


module.exports = router;
