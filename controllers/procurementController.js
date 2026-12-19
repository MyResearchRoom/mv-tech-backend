const { matchedData } = require("express-validator");
const { Op } = require("sequelize");
const { Project, SalesOrder } = require("../models");
const { validateQueryParams } = require("../utils/validateQueryParams");
const { sendServiceError } = require("../utils/httpError");
const supplierService = require("../services/supplierService");
const purchaseRequisitionService = require("../services/purchaseRequisitionService");
const purchaseOrderService = require("../services/purchaseOrderService");
const purchaseInvoiceService = require("../services/purchaseInvoiceService");
const debitNoteService = require("../services/debitNoteService");

exports.getCompanyProjects = async (req, res) => {
  try {
    const projects = await Project.findAll({
      where: { companyId: req.companyId },
      attributes: ["id", ["code", "projectCode"], ["name", "projectName"], "status"],
      order: [["createdAt", "DESC"]],
    });
    return res.status(200).json({
      success: true,
      message: "Projects fetched successfully.",
      data: projects,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Company Projects", "Failed to fetch projects.");
  }
};

exports.getSalesOrdersForProcurement = async (req, res) => {
  try {
    const where = {
      companyId: req.companyId,
      status: { [Op.ne]: "CANCELLED" },
    };
    if (req.query.projectId) {
      where.projectId = Number(req.query.projectId);
    }
    const orders = await SalesOrder.findAll({
      where,
      attributes: ["id", "soNumber", "status", "projectId", "clientId", "grandTotal", "createdAt"],
      include: [
        { association: "project", attributes: ["id", ["code", "projectCode"], ["name", "projectName"]], required: false },
        { association: "client", attributes: ["id", "name"], required: false },
      ],
      order: [["createdAt", "DESC"], ["id", "DESC"]],
    });
    return res.status(200).json({
      success: true,
      message: "Sales orders fetched successfully.",
      data: orders,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Sales Orders", "Failed to fetch sales orders.");
  }
};

exports.getSuppliers = async (req, res) => {
  try {
    const { page, limit, searchTerm, isAll } = validateQueryParams(req.query);
    const { status } = matchedData(req, { locations: ["query"] });
    const result = await supplierService.listSuppliers({
      searchTerm,
      status,
      page,
      limit,
      isAll,
    });
    return res.status(200).json({
      success: true,
      message: "Suppliers fetched successfully.",
      ...result,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Suppliers", "Failed to fetch suppliers.");
  }
};

exports.getSupplierById = async (req, res) => {
  try {
    const supplier = await supplierService.getSupplierById(Number(req.params.id));
    return res.status(200).json({
      success: true,
      message: "Supplier fetched successfully.",
      data: supplier,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Supplier By Id", "Failed to fetch supplier.");
  }
};

exports.createSupplier = async (req, res) => {
  try {
    const data = matchedData(req, { locations: ["body"] });
    const supplier = await supplierService.createSupplier(data, req.user);
    return res.status(201).json({
      success: true,
      message: "Supplier created successfully.",
      data: supplier,
    });
  } catch (error) {
    return sendServiceError(res, error, "Create Supplier", "Failed to create supplier.");
  }
};

exports.updateSupplier = async (req, res) => {
  try {
    const data = matchedData(req, { locations: ["body"] });
    const supplier = await supplierService.updateSupplier(
      Number(req.params.id),
      data,
      req.user
    );
    return res.status(200).json({
      success: true,
      message: "Supplier updated successfully.",
      data: supplier,
    });
  } catch (error) {
    return sendServiceError(res, error, "Update Supplier", "Failed to update supplier.");
  }
};

exports.deleteSupplier = async (req, res) => {
  try {
    const result = await supplierService.deleteOrDeactivateSupplier(
      Number(req.params.id),
      req.user
    );
    return res.status(200).json({
      success: true,
      message: result.deactivated
        ? "Supplier is referenced by documents and has been marked INACTIVE."
        : "Supplier deleted successfully.",
      data: result.supplier,
    });
  } catch (error) {
    return sendServiceError(res, error, "Delete Supplier", "Failed to delete supplier.");
  }
};

// ---------- Purchase Requisitions ----------

exports.getRequisitions = async (req, res) => {
  try {
    const { page, limit, searchTerm, isAll } = validateQueryParams(req.query);
    const { status, projectId } = matchedData(req, { locations: ["query"] });
    const result = await purchaseRequisitionService.listRequisitions(req.companyId, {
      searchTerm,
      status,
      projectId,
      page,
      limit,
      isAll,
    });
    return res.status(200).json({
      success: true,
      message: "Requisitions fetched successfully.",
      ...result,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Requisitions", "Failed to fetch requisitions.");
  }
};

exports.getRequisitionById = async (req, res) => {
  try {
    const pr = await purchaseRequisitionService.getRequisitionById(req.companyId, Number(req.params.id));
    return res.status(200).json({
      success: true,
      message: "Requisition fetched successfully.",
      data: pr,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Requisition By Id", "Failed to fetch requisition.");
  }
};

exports.createRequisition = async (req, res) => {
  try {
    const data = matchedData(req, { locations: ["body"] });
    const prId = await purchaseRequisitionService.createRequisition(req.companyId, data, req.user);
    const pr = await purchaseRequisitionService.getRequisitionById(req.companyId, prId);
    return res.status(201).json({
      success: true,
      message: "Requisition created successfully.",
      data: pr,
    });
  } catch (error) {
    return sendServiceError(res, error, "Create Requisition", "Failed to create requisition.");
  }
};

exports.updateRequisition = async (req, res) => {
  try {
    const data = matchedData(req, { locations: ["body"] });
    const prId = await purchaseRequisitionService.updateRequisition(
      req.companyId,
      Number(req.params.id),
      data,
      req.user
    );
    const pr = await purchaseRequisitionService.getRequisitionById(req.companyId, prId);
    return res.status(200).json({
      success: true,
      message: "Requisition updated successfully.",
      data: pr,
    });
  } catch (error) {
    return sendServiceError(res, error, "Update Requisition", "Failed to update requisition.");
  }
};

exports.submitRequisition = async (req, res) => {
  try {
    const prId = await purchaseRequisitionService.submitRequisition(req.companyId, Number(req.params.id), req.user);
    const pr = await purchaseRequisitionService.getRequisitionById(req.companyId, prId);
    return res.status(200).json({
      success: true,
      message: "Requisition submitted for approval.",
      data: pr,
    });
  } catch (error) {
    return sendServiceError(res, error, "Submit Requisition", "Failed to submit requisition.");
  }
};

exports.approveRequisition = async (req, res) => {
  try {
    const prId = await purchaseRequisitionService.approveRequisition(req.companyId, Number(req.params.id), req.user);
    const pr = await purchaseRequisitionService.getRequisitionById(req.companyId, prId);
    return res.status(200).json({
      success: true,
      message: "Requisition approved.",
      data: pr,
    });
  } catch (error) {
    return sendServiceError(res, error, "Approve Requisition", "Failed to approve requisition.");
  }
};

exports.rejectRequisition = async (req, res) => {
  try {
    const { reason } = matchedData(req, { locations: ["body"] });
    const prId = await purchaseRequisitionService.rejectRequisition(
      req.companyId,
      Number(req.params.id),
      reason,
      req.user
    );
    const pr = await purchaseRequisitionService.getRequisitionById(req.companyId, prId);
    return res.status(200).json({
      success: true,
      message: "Requisition rejected.",
      data: pr,
    });
  } catch (error) {
    return sendServiceError(res, error, "Reject Requisition", "Failed to reject requisition.");
  }
};

exports.cancelRequisition = async (req, res) => {
  try {
    const { reason } = matchedData(req, { locations: ["body"] });
    const prId = await purchaseRequisitionService.cancelRequisition(
      req.companyId,
      Number(req.params.id),
      reason,
      req.user
    );
    const pr = await purchaseRequisitionService.getRequisitionById(req.companyId, prId);
    return res.status(200).json({
      success: true,
      message: "Requisition cancelled.",
      data: pr,
    });
  } catch (error) {
    return sendServiceError(res, error, "Cancel Requisition", "Failed to cancel requisition.");
  }
};

exports.deleteRequisition = async (req, res) => {
  try {
    const result = await purchaseRequisitionService.deleteRequisition(
      req.companyId,
      Number(req.params.id),
      req.user
    );
    return res.status(200).json({
      success: true,
      message: `Requisition ${result.prNumber} deleted successfully.`,
      data: result,
    });
  } catch (error) {
    return sendServiceError(res, error, "Delete Requisition", "Failed to delete requisition.");
  }
};

exports.getPendingRequisitionItemsForProject = async (req, res) => {
  try {
    const data = await purchaseRequisitionService.getPendingItemsByProject(
      req.companyId,
      Number(req.params.projectId)
    );
    return res.status(200).json({
      success: true,
      message: "Project requisition items fetched successfully.",
      data,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Project Requisition Items", "Failed to fetch project requisition items.");
  }
};

exports.getSalesOrderPrefill = async (req, res) => {
  try {
    const data = await purchaseRequisitionService.getSalesOrderPrefill(
      req.companyId,
      Number(req.params.salesOrderId)
    );
    return res.status(200).json({
      success: true,
      message: "Sales order items fetched successfully.",
      data,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Sales Order Prefill", "Failed to fetch sales order items.");
  }
};

// ---------- Purchase Orders ----------

exports.getPurchaseOrders = async (req, res) => {
  try {
    const { page, limit, searchTerm, isAll } = validateQueryParams(req.query);
    const { status, supplierId, projectId } = matchedData(req, { locations: ["query"] });
    const result = await purchaseOrderService.listPurchaseOrders(req.companyId, {
      searchTerm,
      status,
      supplierId,
      projectId,
      page,
      limit,
      isAll,
    });
    return res.status(200).json({
      success: true,
      message: "Purchase orders fetched successfully.",
      ...result,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Purchase Orders", "Failed to fetch purchase orders.");
  }
};

exports.getSuggestedRate = async (req, res) => {
  try {
    const { supplierId, itemId } = matchedData(req, { locations: ["query"] });
    const data = await purchaseOrderService.getSuggestedRate(req.companyId, { supplierId, itemId });
    return res.status(200).json({
      success: true,
      message: "Suggested rate fetched successfully.",
      data,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Suggested Rate", "Failed to fetch suggested rate.");
  }
};

exports.getPurchaseOrderById = async (req, res) => {
  try {
    const po = await purchaseOrderService.getPurchaseOrderById(req.companyId, Number(req.params.id));
    return res.status(200).json({
      success: true,
      message: "Purchase order fetched successfully.",
      data: po,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Purchase Order By Id", "Failed to fetch purchase order.");
  }
};

exports.createPurchaseOrder = async (req, res) => {
  try {
    const data = matchedData(req, { locations: ["body"] });
    const poId = await purchaseOrderService.createPurchaseOrder(req.companyId, data, req.user, req.file || null);
    const po = await purchaseOrderService.getPurchaseOrderById(req.companyId, poId);
    return res.status(201).json({
      success: true,
      message: "Purchase order created successfully.",
      data: po,
    });
  } catch (error) {
    return sendServiceError(res, error, "Create Purchase Order", "Failed to create purchase order.");
  }
};

exports.createPoFromRequisition = async (req, res) => {
  try {
    const data = matchedData(req, { locations: ["body"] });
    const poId = await purchaseOrderService.createFromRequisition(
      req.companyId,
      Number(req.params.prId),
      data,
      req.user,
      req.file || null
    );
    const po = await purchaseOrderService.getPurchaseOrderById(req.companyId, poId);
    return res.status(201).json({
      success: true,
      message: "Purchase order created from requisition.",
      data: po,
    });
  } catch (error) {
    return sendServiceError(res, error, "Create PO From Requisition", "Failed to create PO from requisition.");
  }
};

exports.updatePurchaseOrder = async (req, res) => {
  try {
    const data = matchedData(req, { locations: ["body"] });
    const poId = await purchaseOrderService.updatePurchaseOrder(
      req.companyId,
      Number(req.params.id),
      data,
      req.user,
      req.file || null
    );
    const po = await purchaseOrderService.getPurchaseOrderById(req.companyId, poId);
    return res.status(200).json({
      success: true,
      message: "Purchase order updated successfully.",
      data: po,
    });
  } catch (error) {
    return sendServiceError(res, error, "Update Purchase Order", "Failed to update purchase order.");
  }
};

exports.submitPurchaseOrder = async (req, res) => {
  try {
    const poId = await purchaseOrderService.submitPurchaseOrder(req.companyId, Number(req.params.id), req.user);
    const po = await purchaseOrderService.getPurchaseOrderById(req.companyId, poId);
    return res.status(200).json({
      success: true,
      message: "Purchase order submitted for approval.",
      data: po,
    });
  } catch (error) {
    return sendServiceError(res, error, "Submit Purchase Order", "Failed to submit purchase order.");
  }
};

exports.approvePurchaseOrder = async (req, res) => {
  try {
    const poId = await purchaseOrderService.approvePurchaseOrder(req.companyId, Number(req.params.id), req.user);
    const po = await purchaseOrderService.getPurchaseOrderById(req.companyId, poId);
    return res.status(200).json({
      success: true,
      message: "Purchase order approved.",
      data: po,
    });
  } catch (error) {
    return sendServiceError(res, error, "Approve Purchase Order", "Failed to approve purchase order.");
  }
};

exports.rejectPurchaseOrder = async (req, res) => {
  try {
    const { reason } = matchedData(req, { locations: ["body"] });
    const poId = await purchaseOrderService.rejectPurchaseOrder(
      req.companyId,
      Number(req.params.id),
      reason,
      req.user
    );
    const po = await purchaseOrderService.getPurchaseOrderById(req.companyId, poId);
    return res.status(200).json({
      success: true,
      message: "Purchase order returned to draft.",
      data: po,
    });
  } catch (error) {
    return sendServiceError(res, error, "Reject Purchase Order", "Failed to reject purchase order.");
  }
};

exports.cancelPurchaseOrder = async (req, res) => {
  try {
    const { reason } = matchedData(req, { locations: ["body"] });
    const poId = await purchaseOrderService.cancelPurchaseOrder(
      req.companyId,
      Number(req.params.id),
      reason,
      req.user
    );
    const po = await purchaseOrderService.getPurchaseOrderById(req.companyId, poId);
    return res.status(200).json({
      success: true,
      message: "Purchase order cancelled.",
      data: po,
    });
  } catch (error) {
    return sendServiceError(res, error, "Cancel Purchase Order", "Failed to cancel purchase order.");
  }
};

exports.closeShortPurchaseOrder = async (req, res) => {
  try {
    const { reason } = matchedData(req, { locations: ["body"] });
    const poId = await purchaseOrderService.closeShort(
      req.companyId,
      Number(req.params.id),
      reason,
      req.user
    );
    const po = await purchaseOrderService.getPurchaseOrderById(req.companyId, poId);
    return res.status(200).json({
      success: true,
      message: "Purchase order closed short.",
      data: po,
    });
  } catch (error) {
    return sendServiceError(res, error, "Close Short PO", "Failed to close short purchase order.");
  }
};

exports.getReceivableLines = async (req, res) => {
  try {
    const data = await purchaseOrderService.getReceivableLines(req.companyId, Number(req.params.id));
    return res.status(200).json({
      success: true,
      message: "Receivable lines fetched successfully.",
      data,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Receivable Lines", "Failed to fetch receivable lines.");
  }
};

// ---------- Supplier Invoices (Purchase Invoices) ----------

exports.getPurchaseInvoices = async (req, res) => {
  try {
    const { page, limit, searchTerm, isAll } = validateQueryParams(req.query);
    const { status, matchStatus, poId } = matchedData(req, { locations: ["query"] });
    const result = await purchaseInvoiceService.listInvoices(req.companyId, {
      searchTerm,
      status,
      matchStatus,
      poId,
      page,
      limit,
      isAll,
    });
    return res.status(200).json({
      success: true,
      message: "Purchase invoices fetched successfully.",
      ...result,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Purchase Invoices", "Failed to fetch purchase invoices.");
  }
};

exports.getPurchaseInvoiceById = async (req, res) => {
  try {
    const invoice = await purchaseInvoiceService.getInvoiceById(req.companyId, Number(req.params.id));
    return res.status(200).json({
      success: true,
      message: "Purchase invoice fetched successfully.",
      data: invoice,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Purchase Invoice By Id", "Failed to fetch purchase invoice.");
  }
};

exports.createPurchaseInvoice = async (req, res) => {
  try {
    const data = matchedData(req, { locations: ["body"] });
    const invoiceId = await purchaseInvoiceService.createInvoice(req.companyId, data, req.file, req.user);
    const invoice = await purchaseInvoiceService.getInvoiceById(req.companyId, invoiceId);
    const message =
      invoice.status === "ON_HOLD"
        ? "Supplier invoice saved ON HOLD due to 3-way match discrepancies."
        : "Supplier invoice created and matched.";
    return res.status(201).json({
      success: true,
      message,
      data: invoice,
    });
  } catch (error) {
    return sendServiceError(res, error, "Create Purchase Invoice", "Failed to create purchase invoice.");
  }
};

exports.updatePurchaseInvoice = async (req, res) => {
  try {
    const data = matchedData(req, { locations: ["body"] });
    const invoiceId = await purchaseInvoiceService.updateInvoice(
      req.companyId,
      Number(req.params.id),
      data,
      req.file,
      req.user
    );
    const invoice = await purchaseInvoiceService.getInvoiceById(req.companyId, invoiceId);
    return res.status(200).json({
      success: true,
      message: "Supplier invoice updated successfully.",
      data: invoice,
    });
  } catch (error) {
    return sendServiceError(res, error, "Update Purchase Invoice", "Failed to update purchase invoice.");
  }
};

exports.matchPurchaseInvoice = async (req, res) => {
  try {
    const invoiceId = await purchaseInvoiceService.rematchInvoice(
      req.companyId,
      Number(req.params.id),
      req.user
    );
    const invoice = await purchaseInvoiceService.getInvoiceById(req.companyId, invoiceId);
    return res.status(200).json({
      success: true,
      message:
        invoice.matchStatus === "MATCHED"
          ? "3-way match succeeded. Invoice ready for approval."
          : "3-way match found discrepancies. Invoice remains ON HOLD.",
      data: invoice,
    });
  } catch (error) {
    return sendServiceError(res, error, "Match Purchase Invoice", "Failed to run 3-way match.");
  }
};

exports.approvePurchaseInvoice = async (req, res) => {
  try {
    const invoiceId = await purchaseInvoiceService.approveInvoice(
      req.companyId,
      Number(req.params.id),
      req.user
    );
    const invoice = await purchaseInvoiceService.getInvoiceById(req.companyId, invoiceId);
    return res.status(200).json({
      success: true,
      message: "Supplier invoice approved and PO billed quantities updated.",
      data: invoice,
    });
  } catch (error) {
    return sendServiceError(res, error, "Approve Purchase Invoice", "Failed to approve purchase invoice.");
  }
};

exports.overridePurchaseInvoice = async (req, res) => {
  try {
    const { reason } = matchedData(req, { locations: ["body"] });
    const invoiceId = await purchaseInvoiceService.overrideInvoice(
      req.companyId,
      Number(req.params.id),
      reason,
      req.user
    );
    const invoice = await purchaseInvoiceService.getInvoiceById(req.companyId, invoiceId);
    return res.status(200).json({
      success: true,
      message: "Invoice hold overridden and approved by Admin.",
      data: invoice,
    });
  } catch (error) {
    return sendServiceError(res, error, "Override Purchase Invoice", "Failed to override purchase invoice.");
  }
};

exports.cancelPurchaseInvoice = async (req, res) => {
  try {
    const { reason } = matchedData(req, { locations: ["body"] });
    const invoiceId = await purchaseInvoiceService.cancelInvoice(
      req.companyId,
      Number(req.params.id),
      reason,
      req.user
    );
    const invoice = await purchaseInvoiceService.getInvoiceById(req.companyId, invoiceId);
    return res.status(200).json({
      success: true,
      message: "Supplier invoice cancelled.",
      data: invoice,
    });
  } catch (error) {
    return sendServiceError(res, error, "Cancel Purchase Invoice", "Failed to cancel purchase invoice.");
  }
};

// ---------- Debit Notes ----------

exports.getDebitNotes = async (req, res) => {
  try {
    const { page, limit, searchTerm, isAll } = validateQueryParams(req.query);
    const { status, purchaseInvoiceId } = matchedData(req, { locations: ["query"] });
    const result = await debitNoteService.listDebitNotes(req.companyId, {
      searchTerm,
      status,
      purchaseInvoiceId,
      page,
      limit,
      isAll,
    });
    return res.status(200).json({
      success: true,
      message: "Debit notes fetched successfully.",
      ...result,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Debit Notes", "Failed to fetch debit notes.");
  }
};

exports.getDebitNoteById = async (req, res) => {
  try {
    const dn = await debitNoteService.getDebitNoteById(req.companyId, Number(req.params.id));
    return res.status(200).json({
      success: true,
      message: "Debit note fetched successfully.",
      data: dn,
    });
  } catch (error) {
    return sendServiceError(res, error, "Get Debit Note By Id", "Failed to fetch debit note.");
  }
};

exports.createDebitNote = async (req, res) => {
  try {
    const data = matchedData(req, { locations: ["body"] });
    const dnId = await debitNoteService.createDebitNote(req.companyId, data, req.user);
    const dn = await debitNoteService.getDebitNoteById(req.companyId, dnId);
    return res.status(201).json({
      success: true,
      message: "Debit note draft created successfully.",
      data: dn,
    });
  } catch (error) {
    return sendServiceError(res, error, "Create Debit Note", "Failed to create debit note.");
  }
};

exports.submitDebitNote = async (req, res) => {
  try {
    const dnId = await debitNoteService.submitDebitNote(req.companyId, Number(req.params.id), req.user);
    const dn = await debitNoteService.getDebitNoteById(req.companyId, dnId);
    return res.status(200).json({
      success: true,
      message: "Debit note submitted and payable adjusted.",
      data: dn,
    });
  } catch (error) {
    return sendServiceError(res, error, "Submit Debit Note", "Failed to submit debit note.");
  }
};

exports.cancelDebitNote = async (req, res) => {
  try {
    const { reason } = matchedData(req, { locations: ["body"] });
    const dnId = await debitNoteService.cancelDebitNote(
      req.companyId,
      Number(req.params.id),
      reason,
      req.user
    );
    const dn = await debitNoteService.getDebitNoteById(req.companyId, dnId);
    return res.status(200).json({
      success: true,
      message: "Debit note cancelled.",
      data: dn,
    });
  } catch (error) {
    return sendServiceError(res, error, "Cancel Debit Note", "Failed to cancel debit note.");
  }
};
