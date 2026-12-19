const salesOrderService = require("../services/salesOrderService");

const sendError = (res, error, fallback, label) => {
  if (error.status) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  if (error.name === "SequelizeUniqueConstraintError") {
    return res.status(409).json({ success: false, message: "This sales order number is already used. Please try again." });
  }
  console.error(`${label}:`, error);
  return res.status(500).json({ success: false, message: fallback });
};

// multipart/form-data sends items as a JSON string
const readBody = (req) => {
  const body = { ...req.body };
  if (typeof body.items === "string") {
    try {
      body.items = JSON.parse(body.items);
    } catch {
      throw salesOrderService.httpError(400, "items must be a JSON array.");
    }
  }
  if (body.items !== undefined && !Array.isArray(body.items)) {
    throw salesOrderService.httpError(400, "items must be an array.");
  }
  return body;
};

// GET /api/salesOrder/quotationDraft/:clientId/:quotationId?source=PROJECT|DIRECT
exports.getQuotationDraft = async (req, res) => {
  try {
    const data = await salesOrderService.getQuotationDraft(req.params.clientId, req.params.quotationId, req.query.source);
    return res.status(200).json({ success: true, message: "Sales order draft fetched successfully.", data });
  } catch (error) {
    return sendError(res, error, "Failed to load the quotation items.", "Get Sales Order Quotation Draft Error");
  }
};

// GET /api/salesOrder/editDraft/:id
exports.getEditDraft = async (req, res) => {
  try {
    const data = await salesOrderService.getEditDraft(req.params.id);
    return res.status(200).json({ success: true, message: "Sales order fetched successfully.", data });
  } catch (error) {
    return sendError(res, error, "Failed to load the sales order.", "Get Sales Order Edit Draft Error");
  }
};

// GET /api/salesOrder/list?clientId=&projectId=&status=
exports.list = async (req, res) => {
  try {
    const data = await salesOrderService.list(req.query);
    return res.status(200).json({ success: true, message: "Sales orders fetched successfully.", data });
  } catch (error) {
    return sendError(res, error, "Failed to get sales orders.", "List Sales Orders Error");
  }
};

// GET /api/salesOrder/getById/:id
exports.getById = async (req, res) => {
  try {
    const data = await salesOrderService.getById(req.params.id);
    return res.status(200).json({ success: true, message: "Sales order fetched successfully.", data });
  } catch (error) {
    return sendError(res, error, "Failed to get the sales order.", "Get Sales Order Error");
  }
};

// GET /api/salesOrder/:id/document  (the client's PO file)
exports.getDocument = async (req, res) => {
  try {
    const document = await salesOrderService.getDocument(req.params.id);
    res.setHeader("Content-Type", document.contentType || "application/octet-stream");
    res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(document.fileName || "client-po")}"`);
    return res.send(document.file);
  } catch (error) {
    return sendError(res, error, "Failed to get the client's PO document.", "Get Sales Order Document Error");
  }
};

// POST /api/salesOrder/add  (multipart: client PO + sales order fields, items JSON, optional "document")
exports.create = async (req, res) => {
  try {
    const id = await salesOrderService.create(readBody(req), req.file, req.user.id);
    const data = await salesOrderService.getById(id);
    return res.status(201).json({ success: true, message: `Sales order ${data.soNumber} created as draft.`, data });
  } catch (error) {
    return sendError(res, error, "Failed to create the sales order.", "Create Sales Order Error");
  }
};

// PUT /api/salesOrder/edit/:id  (draft only; multipart like add)
exports.update = async (req, res) => {
  try {
    const id = await salesOrderService.update(req.params.id, readBody(req), req.file, req.user.id);
    const data = await salesOrderService.getById(id);
    return res.status(200).json({ success: true, message: "Sales order updated successfully.", data });
  } catch (error) {
    return sendError(res, error, "Failed to update the sales order.", "Update Sales Order Error");
  }
};

const statusAction = (run, done, fallback, label) => async (req, res) => {
  try {
    const id = await run(req);
    const data = await salesOrderService.getById(id);
    return res.status(200).json({ success: true, message: `Sales order ${data.soNumber} ${done}.`, data });
  } catch (error) {
    return sendError(res, error, fallback, label);
  }
};

// PATCH /api/salesOrder/confirm/:id
exports.confirm = statusAction((req) => salesOrderService.confirm(req.params.id, req.user.id), "confirmed", "Failed to confirm the sales order.", "Confirm Sales Order Error");
// PATCH /api/salesOrder/complete/:id
exports.complete = statusAction((req) => salesOrderService.complete(req.params.id, req.user.id), "marked completed", "Failed to complete the sales order.", "Complete Sales Order Error");
// PATCH /api/salesOrder/cancel/:id  { reason }
exports.cancel = statusAction((req) => salesOrderService.cancel(req.params.id, req.body.reason, req.user.id), "cancelled", "Failed to cancel the sales order.", "Cancel Sales Order Error");
