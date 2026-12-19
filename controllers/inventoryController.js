const { matchedData } = require("express-validator");
const { validateQueryParams } = require("../utils/validateQueryParams");
const { sendServiceError } = require("../utils/httpError");
const stockLedgerService = require("../services/stockLedgerService");
const warehouseService = require("../services/warehouseService");
const inventorySettingsService = require("../services/inventorySettingsService");
const grnService = require("../services/grnService");
const purchaseReturnService = require("../services/purchaseReturnService");
const reservationAndIssueService = require("../services/reservationAndIssueService");
const deliveryChallanService = require("../services/deliveryChallanService");

exports.getSummary = async (req, res) => {
  try {
    const summary = await stockLedgerService.getSummaryKpis({ companyId: req.companyId });
    return res.status(200).json({
      success: true,
      message: "Inventory summary fetched successfully.",
      data: summary,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Inventory Summary", "Failed to fetch inventory summary.");
  }
};

exports.getStock = async (req, res) => {
  try {
    const { page, limit, searchTerm, isAll } = validateQueryParams(req.query);
    const { warehouseId, category, stockStatus } = matchedData(req, { locations: ["query"] });

    const result = await stockLedgerService.getBalances({
      companyId: req.companyId,
      searchTerm,
      warehouseId,
      category,
      stockStatus,
      page,
      limit,
      isAll,
    });

    return res.status(200).json({
      success: true,
      message: "Stock balances fetched successfully.",
      ...result,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Stock Balances", "Failed to fetch stock balances.");
  }
};

exports.getStockByItemId = async (req, res) => {
  try {
    const data = await stockLedgerService.getItemStock({
      companyId: req.companyId,
      itemId: Number(req.params.itemId),
    });
    return res.status(200).json({
      success: true,
      message: "Item stock details fetched successfully.",
      data,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Item Stock", "Failed to fetch item stock details.");
  }
};

exports.getLedger = async (req, res) => {
  try {
    const { page, limit, searchTerm, isAll } = validateQueryParams(req.query);
    const { itemId, warehouseId, voucherType, fromDate, toDate } = matchedData(req, {
      locations: ["query"],
    });

    const result = await stockLedgerService.getLedger({
      companyId: req.companyId,
      itemId,
      warehouseId,
      voucherType,
      fromDate,
      toDate,
      searchTerm,
      page,
      limit,
      isAll,
    });

    return res.status(200).json({
      success: true,
      message: "Stock ledger fetched successfully.",
      ...result,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Stock Ledger", "Failed to fetch stock ledger.");
  }
};

exports.exportLedger = async (req, res) => {
  try {
    const { searchTerm } = validateQueryParams(req.query);
    const { itemId, warehouseId, voucherType, fromDate, toDate } = matchedData(req, {
      locations: ["query"],
    });

    const result = await stockLedgerService.getLedger({
      companyId: req.companyId,
      itemId,
      warehouseId,
      voucherType,
      fromDate,
      toDate,
      searchTerm,
      isAll: true,
    });

    return res.status(200).json({
      success: true,
      message: "Stock ledger export data fetched successfully.",
      data: result.data,
    });
  } catch (error) {
    return sendServiceError(res, error, "Export Stock Ledger", "Failed to export stock ledger.");
  }
};

exports.getWarehouses = async (req, res) => {
  try {
    const { searchTerm } = validateQueryParams(req.query);
    const { type, status } = matchedData(req, { locations: ["query"] });
    const data = await warehouseService.listWarehouses(req.companyId, { type, status, searchTerm });
    return res.status(200).json({
      success: true,
      message: "Warehouses fetched successfully.",
      data,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Warehouses", "Failed to fetch warehouses.");
  }
};

exports.createWarehouse = async (req, res) => {
  try {
    const data = matchedData(req, { locations: ["body"] });
    const warehouse = await warehouseService.createWarehouse(req.companyId, data, req.user);
    return res.status(201).json({
      success: true,
      message: "Warehouse created successfully.",
      data: warehouse,
    });
  } catch (error) {
    return sendServiceError(res, error, "Create Warehouse", "Failed to create warehouse.");
  }
};

exports.updateWarehouse = async (req, res) => {
  try {
    const data = matchedData(req, { locations: ["body"] });
    const warehouse = await warehouseService.updateWarehouse(
      req.companyId,
      Number(req.params.id),
      data,
      req.user
    );
    return res.status(200).json({
      success: true,
      message: "Warehouse updated successfully.",
      data: warehouse,
    });
  } catch (error) {
    return sendServiceError(res, error, "Update Warehouse", "Failed to update warehouse.");
  }
};

exports.getSettings = async (req, res) => {
  try {
    const settings = await inventorySettingsService.getSettings(req.companyId);
    return res.status(200).json({
      success: true,
      message: "Inventory settings fetched successfully.",
      data: settings,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Inventory Settings", "Failed to fetch inventory settings.");
  }
};

exports.updateSettings = async (req, res) => {
  try {
    const data = matchedData(req, { locations: ["body"] });
    const settings = await inventorySettingsService.updateSettings(req.companyId, data, req.user);
    return res.status(200).json({
      success: true,
      message: "Inventory settings updated successfully.",
      data: settings,
    });
  } catch (error) {
    return sendServiceError(res, error, "Update Inventory Settings", "Failed to update inventory settings.");
  }
};

// ---------- GRNs ----------

exports.getGrns = async (req, res) => {
  try {
    const { page, limit, searchTerm, isAll } = validateQueryParams(req.query);
    const { status, poId, fromDate, toDate } = matchedData(req, { locations: ["query"] });
    const result = await grnService.listGrns(req.companyId, {
      searchTerm,
      status,
      poId,
      fromDate,
      toDate,
      page,
      limit,
      isAll,
    });
    return res.status(200).json({
      success: true,
      message: "GRNs fetched successfully.",
      ...result,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get GRNs", "Failed to fetch GRNs.");
  }
};

exports.getGrnById = async (req, res) => {
  try {
    const grn = await grnService.getGrnById(req.companyId, Number(req.params.id));
    return res.status(200).json({
      success: true,
      message: "GRN fetched successfully.",
      data: grn,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get GRN By Id", "Failed to fetch GRN.");
  }
};

exports.getGrnFromPo = async (req, res) => {
  try {
    const data = await grnService.getPrefillFromPo(req.companyId, Number(req.params.poId));
    return res.status(200).json({
      success: true,
      message: "PO receivable lines fetched successfully.",
      data,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get GRN From PO", "Failed to load PO for GRN.");
  }
};

exports.createGrn = async (req, res) => {
  try {
    const data = matchedData(req, { locations: ["body"] });
    const grnId = await grnService.createDraft(req.companyId, data, req.file, req.user);
    const grn = await grnService.getGrnById(req.companyId, grnId);
    return res.status(201).json({
      success: true,
      message: "GRN draft created successfully.",
      data: grn,
    });
  } catch (error) {
    return sendServiceError(res, error, "Create GRN", "Failed to create GRN.");
  }
};

exports.updateGrn = async (req, res) => {
  try {
    const data = matchedData(req, { locations: ["body"] });
    const grnId = await grnService.updateDraft(req.companyId, Number(req.params.id), data, req.file, req.user);
    const grn = await grnService.getGrnById(req.companyId, grnId);
    return res.status(200).json({
      success: true,
      message: "GRN draft updated successfully.",
      data: grn,
    });
  } catch (error) {
    return sendServiceError(res, error, "Update GRN", "Failed to update GRN.");
  }
};

exports.submitGrn = async (req, res) => {
  try {
    const grnId = await grnService.submit(req.companyId, Number(req.params.id), req.user);
    const grn = await grnService.getGrnById(req.companyId, grnId);
    return res.status(200).json({
      success: true,
      message: "GRN submitted and stock posted to ledger.",
      data: grn,
    });
  } catch (error) {
    return sendServiceError(res, error, "Submit GRN", "Failed to submit GRN.");
  }
};

exports.cancelGrn = async (req, res) => {
  try {
    const { reason } = matchedData(req, { locations: ["body"] });
    const grnId = await grnService.cancel(req.companyId, Number(req.params.id), reason, req.user);
    const grn = await grnService.getGrnById(req.companyId, grnId);
    return res.status(200).json({
      success: true,
      message: "GRN cancelled and stock ledger entries reversed.",
      data: grn,
    });
  } catch (error) {
    return sendServiceError(res, error, "Cancel GRN", "Failed to cancel GRN.");
  }
};

exports.getGrnDeliveryChallan = async (req, res) => {
  try {
    const challan = await deliveryChallanService.getDeliveryChallanForGrn({
      companyId: req.companyId,
      grnId: Number(req.params.id),
    });
    return res.status(200).json({
      success: true,
      message: "GRN delivery challan fetched successfully.",
      data: challan,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get GRN Delivery Challan", "Failed to fetch GRN delivery challan.");
  }
};

// ---------- Purchase Returns ----------

exports.getPurchaseReturns = async (req, res) => {
  try {
    const { page, limit, searchTerm, isAll } = validateQueryParams(req.query);
    const { status, grnId } = matchedData(req, { locations: ["query"] });
    const result = await purchaseReturnService.listReturns(req.companyId, {
      searchTerm,
      status,
      grnId,
      page,
      limit,
      isAll,
    });
    return res.status(200).json({
      success: true,
      message: "Purchase returns fetched successfully.",
      ...result,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Purchase Returns", "Failed to fetch purchase returns.");
  }
};

exports.getPurchaseReturnById = async (req, res) => {
  try {
    const prt = await purchaseReturnService.getReturnById(req.companyId, Number(req.params.id));
    return res.status(200).json({
      success: true,
      message: "Purchase return fetched successfully.",
      data: prt,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Purchase Return By Id", "Failed to fetch purchase return.");
  }
};

exports.createPurchaseReturn = async (req, res) => {
  try {
    const data = matchedData(req, { locations: ["body"] });
    const returnId = await purchaseReturnService.createDraft(req.companyId, data, req.user);
    const prt = await purchaseReturnService.getReturnById(req.companyId, returnId);
    return res.status(201).json({
      success: true,
      message: "Purchase return draft created successfully.",
      data: prt,
    });
  } catch (error) {
    return sendServiceError(res, error, "Create Purchase Return", "Failed to create purchase return.");
  }
};

exports.submitPurchaseReturn = async (req, res) => {
  try {
    const returnId = await purchaseReturnService.submit(req.companyId, Number(req.params.id), req.user);
    const prt = await purchaseReturnService.getReturnById(req.companyId, returnId);
    return res.status(200).json({
      success: true,
      message: "Purchase return submitted and stock ledger updated.",
      data: prt,
    });
  } catch (error) {
    return sendServiceError(res, error, "Submit Purchase Return", "Failed to submit purchase return.");
  }
};

exports.cancelPurchaseReturn = async (req, res) => {
  try {
    const { reason } = matchedData(req, { locations: ["body"] });
    const returnId = await purchaseReturnService.cancel(req.companyId, Number(req.params.id), reason, req.user);
    const prt = await purchaseReturnService.getReturnById(req.companyId, returnId);
    return res.status(200).json({
      success: true,
      message: "Purchase return cancelled and stock reversed.",
      data: prt,
    });
  } catch (error) {
    return sendServiceError(res, error, "Cancel Purchase Return", "Failed to cancel purchase return.");
  }
};

// ---------- Stock Reservations ----------

exports.getReservations = async (req, res) => {
  try {
    const { page, limit, searchTerm, isAll } = validateQueryParams(req.query);
    const { status, projectId, itemId, warehouseId } = matchedData(req, { locations: ["query"] });
    const result = await reservationAndIssueService.listReservations(req.companyId, {
      searchTerm,
      status,
      projectId,
      itemId,
      warehouseId,
      page,
      limit,
      isAll,
    });
    return res.status(200).json({
      success: true,
      message: "Stock reservations fetched successfully.",
      ...result,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Reservations", "Failed to fetch stock reservations.");
  }
};

exports.createReservation = async (req, res) => {
  try {
    const data = matchedData(req, { locations: ["body"] });
    const reservation = await reservationAndIssueService.createReservation(req.companyId, data, req.user);
    return res.status(201).json({
      success: true,
      message: "Stock reserved for project successfully.",
      data: reservation,
    });
  } catch (error) {
    return sendServiceError(res, error, "Create Reservation", "Failed to create stock reservation.");
  }
};

exports.releaseReservation = async (req, res) => {
  try {
    const reservation = await reservationAndIssueService.releaseReservation(
      req.companyId,
      Number(req.params.id),
      req.user
    );
    return res.status(200).json({
      success: true,
      message: "Stock reservation released.",
      data: reservation,
    });
  } catch (error) {
    return sendServiceError(res, error, "Release Reservation", "Failed to release stock reservation.");
  }
};

// ---------- Material Issues ----------

exports.getMaterialIssues = async (req, res) => {
  try {
    const { page, limit, searchTerm, isAll } = validateQueryParams(req.query);
    const { status, projectId, warehouseId } = matchedData(req, { locations: ["query"] });
    const result = await reservationAndIssueService.listMaterialIssues(req.companyId, {
      searchTerm,
      status,
      projectId,
      warehouseId,
      page,
      limit,
      isAll,
    });
    return res.status(200).json({
      success: true,
      message: "Material issues fetched successfully.",
      ...result,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Material Issues", "Failed to fetch material issues.");
  }
};

exports.getMaterialIssueById = async (req, res) => {
  try {
    const issue = await reservationAndIssueService.getMaterialIssueById(req.companyId, Number(req.params.id));
    return res.status(200).json({
      success: true,
      message: "Material issue fetched successfully.",
      data: issue,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Material Issue By Id", "Failed to fetch material issue.");
  }
};

exports.getMaterialIssueDeliveryChallan = async (req, res) => {
  try {
    const challan = await deliveryChallanService.getDeliveryChallanForIssue({
      companyId: req.companyId,
      issueId: Number(req.params.id),
    });
    return res.status(200).json({
      success: true,
      message: "Delivery challan fetched successfully.",
      data: challan,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Material Issue Delivery Challan", "Failed to fetch delivery challan.");
  }
};

exports.createMaterialIssue = async (req, res) => {
  try {
    const data = matchedData(req, { locations: ["body"] });
    const issueId = await reservationAndIssueService.createMaterialIssue(req.companyId, data, req.user);
    const issue = await reservationAndIssueService.getMaterialIssueById(req.companyId, issueId);
    return res.status(201).json({
      success: true,
      message: "Material issue draft created successfully.",
      data: issue,
    });
  } catch (error) {
    return sendServiceError(res, error, "Create Material Issue", "Failed to create material issue.");
  }
};

exports.submitMaterialIssue = async (req, res) => {
  try {
    const issueId = await reservationAndIssueService.submitMaterialIssue(
      req.companyId,
      Number(req.params.id),
      req.user
    );
    const issue = await reservationAndIssueService.getMaterialIssueById(req.companyId, issueId);
    return res.status(200).json({
      success: true,
      message: "Material issue submitted and deducted from warehouse stock.",
      data: issue,
    });
  } catch (error) {
    return sendServiceError(res, error, "Submit Material Issue", "Failed to submit material issue.");
  }
};

exports.cancelMaterialIssue = async (req, res) => {
  try {
    const { reason } = matchedData(req, { locations: ["body"] });
    const issueId = await reservationAndIssueService.cancelMaterialIssue(
      req.companyId,
      Number(req.params.id),
      reason,
      req.user
    );
    const issue = await reservationAndIssueService.getMaterialIssueById(req.companyId, issueId);
    return res.status(200).json({
      success: true,
      message: "Material issue cancelled and stock reversed.",
      data: issue,
    });
  } catch (error) {
    return sendServiceError(res, error, "Cancel Material Issue", "Failed to cancel material issue.");
  }
};
