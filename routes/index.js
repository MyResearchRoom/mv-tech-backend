const express = require("express");
const router = express.Router();

const authRoutes = require("./authRoutes");
const companyRoutes = require("./companyRoutes");
const gstRoutes = require("./gstRoutes");
const prospectRoutes = require("./prospectRoute");
const prospectEstimationRoutes = require("./prospectEstimationRoute");
const documentRoutes = require("./documentRoutes");
const inventoryRoutes = require("./inventoryRoutes");
const masterDropdownRoutes = require("./masterDropdownRoutes");
const masterListRoutes = require("./masterListRoutes");
const roleRoutes = require("./roleRoutes");



router.use("/api/auth", authRoutes);
router.use("/api/companies", companyRoutes);
router.use("/api/gst", gstRoutes);
// before /api/prospect so estimation URLs never reach the prospect router
router.use("/api/prospectEstimation", prospectEstimationRoutes);
router.use("/api/prospect", prospectRoutes);
router.use("/api/documents", documentRoutes);
router.use("/api/inventory", inventoryRoutes);
router.use("/api/masterDropdown", masterDropdownRoutes);
router.use("/api/masterList", masterListRoutes);
router.use("/api/roles", roleRoutes);


module.exports = router;
