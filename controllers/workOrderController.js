const workOrderService = require("../services/workOrderService");

const sendError = (res, error, fallback, label) => {
  if (error.status) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  if (error.name === "SequelizeUniqueConstraintError") {
    return res.status(409).json({ success: false, message: "This work order number is already used. Please try again." });
  }
  console.error(`${label}:`, error);
  return res.status(500).json({ success: false, message: fallback });
};

// GET /api/workOrder/sources/:projectId?excludeWorkOrderId=  (confirmed sales orders with balances)
exports.sources = async (req, res) => {
  try {
    const data = await workOrderService.sources(req.params.projectId, req.query.excludeWorkOrderId);
    return res.status(200).json({ success: true, message: "Sales orders fetched successfully.", data });
  } catch (error) {
    return sendError(res, error, "Failed to load the sales orders of the project.", "Work Order Sources Error");
  }
};

// GET /api/workOrder/list?projectId=&salesOrderId=&status=
exports.list = async (req, res) => {
  try {
    const data = await workOrderService.list(req.query);
    return res.status(200).json({ success: true, message: "Work orders fetched successfully.", data });
  } catch (error) {
    return sendError(res, error, "Failed to get work orders.", "List Work Orders Error");
  }
};

// GET /api/workOrder/getById/:id
exports.getById = async (req, res) => {
  try {
    const data = await workOrderService.getById(req.params.id);
    return res.status(200).json({ success: true, message: "Work order fetched successfully.", data });
  } catch (error) {
    return sendError(res, error, "Failed to get the work order.", "Get Work Order Error");
  }
};

// POST /api/workOrder/add
exports.create = async (req, res) => {
  try {
    const id = await workOrderService.create(req.body, req.user.id);
    const data = await workOrderService.getById(id);
    return res.status(201).json({ success: true, message: `Work order ${data.woNumber} created as draft.`, data });
  } catch (error) {
    return sendError(res, error, "Failed to create the work order.", "Create Work Order Error");
  }
};

// PUT /api/workOrder/edit/:id  (draft only)
exports.update = async (req, res) => {
  try {
    const id = await workOrderService.update(req.params.id, req.body, req.user.id);
    const data = await workOrderService.getById(id);
    return res.status(200).json({ success: true, message: "Work order updated successfully.", data });
  } catch (error) {
    return sendError(res, error, "Failed to update the work order.", "Update Work Order Error");
  }
};

const DONE = { issue: "issued", start: "started", complete: "completed", close: "closed" };

// PATCH /api/workOrder/:step/:id   step = issue | start | complete | close
exports.advance = async (req, res) => {
  try {
    const id = await workOrderService.advance(req.params.id, req.params.step, req.user.id);
    const data = await workOrderService.getById(id);
    return res.status(200).json({ success: true, message: `Work order ${data.woNumber} ${DONE[req.params.step]}.`, data });
  } catch (error) {
    return sendError(res, error, "Failed to update the work order.", "Work Order Status Error");
  }
};

// PUT /api/workOrder/progress/:id  { items: [{ id, executedQty }], note? }
exports.updateProgress = async (req, res) => {
  try {
    const id = await workOrderService.updateProgress(req.params.id, req.body, req.user.id);
    const data = await workOrderService.getById(id);
    return res.status(200).json({ success: true, message: "Progress updated.", data });
  } catch (error) {
    return sendError(res, error, "Failed to update the progress.", "Work Order Progress Error");
  }
};

// PATCH /api/workOrder/cancel/:id  { reason }
exports.cancel = async (req, res) => {
  try {
    const id = await workOrderService.cancel(req.params.id, req.body.reason, req.user.id);
    const data = await workOrderService.getById(id);
    return res.status(200).json({ success: true, message: `Work order ${data.woNumber} cancelled.`, data });
  } catch (error) {
    return sendError(res, error, "Failed to cancel the work order.", "Cancel Work Order Error");
  }
};
