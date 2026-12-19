const express = require("express");
const router = express.Router();

const authRoutes = require("./authRoutes");
const companyRoutes = require("./companyRoutes");
const gstRoutes = require("./gstRoutes");
const prospectRoutes = require("./prospectRoute");
const prospectEstimationRoutes = require("./prospectEstimationRoute");
const documentRoutes = require("./documentRoutes");
const inventoryRoutes = require("./inventoryRoutes");
const procurementRoutes = require("./procurementRoutes");
const masterDropdownRoutes = require("./masterDropdownRoutes");
const masterListRoutes = require("./masterListRoutes");
const roleRoutes = require("./roleRoutes");
const accessRoutes = require("./accessRoutes");
const quotationRoutes = require("./quotationRoutes");
const clientRoutes = require("./clientRoute");
const projectRoutes = require("./projectRoute");
const directQuotationRoutes = require("./directQuotationRoutes");
const clientPurchaseOrderRoutes = require("./clientPurchaseOrderRoute");
const salesOrderRoutes = require("./salesOrderRoute");
const workOrderRoutes = require("./workOrderRoute");
const contractorRoutes = require("./contractorRoute");
const designDrawingRoutes = require("./designDrawingRoutes");


router.use("/api/auth", authRoutes);
router.use("/api/companies", companyRoutes);
router.use("/api/gst", gstRoutes);
// before /api/prospect so estimation URLs never reach the prospect router
router.use("/api/prospectEstimation", prospectEstimationRoutes);
router.use("/api/prospect", prospectRoutes);
router.use("/api/documents", documentRoutes);
router.use("/api/inventory", inventoryRoutes);
router.use("/api/procurement", procurementRoutes);
router.use("/api/masterDropdown", masterDropdownRoutes);
router.use("/api/masterList", masterListRoutes);
router.use("/api/roles", roleRoutes);
router.use("/api/access", accessRoutes);
router.use("/api/quotation", quotationRoutes);
// quotations for a new / existing client from Item Master items (no prospect / BOQ)
router.use("/api/directQuotation", directQuotationRoutes);
// converted prospects: clients (legal entities) and projects (towers)
router.use("/api/client", clientRoutes);
router.use("/api/project", projectRoutes);
// client's purchase order against a project's accepted quotation
router.use("/api/clientPurchaseOrder", clientPurchaseOrderRoutes);
// our sales order against a client PO, and installation work orders against a confirmed sales order
router.use("/api/salesOrder", salesOrderRoutes);
router.use("/api/workOrder", workOrderRoutes);
router.use("/api/contractor", contractorRoutes);
router.use("/api/designDrawings", designDrawingRoutes);


module.exports = router;
