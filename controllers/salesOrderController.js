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

// GET /api/salesOrder/draft/:purchaseOrderId
exports.getDraft = async (req, res) => {
  try {
    const data = await salesOrderService.getDraft(req.params.purchaseOrderId);
    return res.status(200).json({ success: true, message: "Sales order draft fetched successfully.", data });
  } catch (error) {
    return sendError(res, error, "Failed to load the sales order draft.", "Get Sales Order Draft Error");
  }
};

// GET /api/salesOrder/list?clientId=&projectId=&purchaseOrderId=&status=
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

// POST /api/salesOrder/add
exports.create = async (req, res) => {
  try {
    const id = await salesOrderService.create(req.body, req.user.id);
    const data = await salesOrderService.getById(id);
    return res.status(201).json({ success: true, message: `Sales order ${data.soNumber} created as draft.`, data });
  } catch (error) {
    return sendError(res, error, "Failed to create the sales order.", "Create Sales Order Error");
  }
};

// PUT /api/salesOrder/edit/:id  (draft only, header fields)
exports.update = async (req, res) => {
  try {
    const id = await salesOrderService.update(req.params.id, req.body, req.user.id);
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
