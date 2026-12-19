const poService = require("../services/clientPurchaseOrderService");

const sendError = (res, error, fallback, label) => {
  if (error.status) {
    return res.status(error.status).json({ success: false, message: error.message, ...(error.data ? { data: error.data } : {}) });
  }
  if (error.name === "SequelizeUniqueConstraintError") {
    const onPoNumber = (error.errors || []).some((item) => item.path === "clientPoNumber")
      || /uq_client_po_client_number/.test(error.parent?.sqlMessage || "");
    return res.status(409).json({
      success: false,
      message: onPoNumber
        ? "This client PO number is already used on another purchase order of the client."
        : "A purchase order already exists for this quotation.",
    });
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
      throw poService.httpError(400, "items must be a JSON array.");
    }
  }
  if (body.items !== undefined && !Array.isArray(body.items)) {
    throw poService.httpError(400, "items must be an array.");
  }
  return body;
};

// GET /api/clientPurchaseOrder/draft/:clientId/:quotationId?source=PROJECT|DIRECT
// (DIRECT: :quotationId is the direct quotation's id)
exports.getDraft = async (req, res) => {
  try {
    const data = await poService.getDraft(req.params.clientId, req.params.quotationId, req.query.source);
    return res.status(200).json({ success: true, message: "Purchase order draft fetched successfully.", data });
  } catch (error) {
    return sendError(res, error, "Failed to load the purchase order draft.", "Get Client PO Draft Error");
  }
};

// GET /api/clientPurchaseOrder/list?clientId=&projectId=&quotationId=&directQuotationId=&quotationSource=
exports.list = async (req, res) => {
  try {
    const data = await poService.list(req.query);
    return res.status(200).json({ success: true, message: "Purchase orders fetched successfully.", data });
  } catch (error) {
    return sendError(res, error, "Failed to get purchase orders.", "List Client POs Error");
  }
};

// GET /api/clientPurchaseOrder/getById/:id
exports.getById = async (req, res) => {
  try {
    const data = await poService.getById(req.params.id);
    return res.status(200).json({ success: true, message: "Purchase order fetched successfully.", data });
  } catch (error) {
    return sendError(res, error, "Failed to get the purchase order.", "Get Client PO Error");
  }
};

// GET /api/clientPurchaseOrder/:id/document  (the client's PO file)
exports.getDocument = async (req, res) => {
  try {
    const document = await poService.getDocument(req.params.id);
    res.setHeader("Content-Type", document.contentType || "application/octet-stream");
    res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(document.fileName || "purchase-order")}"`);
    return res.send(document.file);
  } catch (error) {
    return sendError(res, error, "Failed to get the PO document.", "Get Client PO Document Error");
  }
};

// POST /api/clientPurchaseOrder/add  (multipart: fields + optional "document")
exports.create = async (req, res) => {
  try {
    const id = await poService.create(readBody(req), req.file, req.user.id);
    const data = await poService.getById(id);
    return res.status(201).json({ success: true, message: `Purchase order ${data.poCode} created successfully.`, data });
  } catch (error) {
    return sendError(res, error, "Failed to create the purchase order.", "Create Client PO Error");
  }
};

// PUT /api/clientPurchaseOrder/edit/:id  (multipart: changed fields / items + optional new "document")
exports.update = async (req, res) => {
  try {
    const id = await poService.update(req.params.id, readBody(req), req.file, req.user.id);
    const data = await poService.getById(id);
    return res.status(200).json({ success: true, message: "Purchase order updated successfully.", data });
  } catch (error) {
    return sendError(res, error, "Failed to update the purchase order.", "Update Client PO Error");
  }
};

// DELETE /api/clientPurchaseOrder/delete/:id  (the quotation can then get a new PO)
exports.remove = async (req, res) => {
  try {
    const poCode = await poService.remove(req.params.id, req.user?.id);
    return res.status(200).json({ success: true, message: `Purchase order ${poCode} deleted successfully.` });
  } catch (error) {
    return sendError(res, error, "Failed to delete the purchase order.", "Delete Client PO Error");
  }
};
