const activityLogService = require("../services/activityLogService");
const { validateQueryParams } = require("../utils/validateQueryParams");

// GET .../:id/activity ?page= &limit= (default 20, max 100, or "all")   newest first
const respond = (load, label) => async (req, res) => {
  try {
    const query = { ...req.query, limit: req.query.limit ?? "20" };
    const { page, limit, offset, isAll } = validateQueryParams(query);
    const { rows, count } = await load(req, { limit, offset, isAll });
    return res.status(200).json({
      success: true,
      message: "Activity timeline fetched successfully.",
      data: rows,
      pagination: {
        totalRecords: count,
        totalPages: isAll ? 1 : Math.ceil(count / limit),
        currentPage: isAll ? 1 : page,
        itemsPerPage: isAll ? count : limit,
        isAll,
      },
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, message: error.message });
    console.error(`${label} Activity Timeline Error:`, error);
    return res.status(500).json({ success: false, message: "Failed to get the activity timeline." });
  }
};

exports.getProspectActivity = respond(
  (req, paging) => activityLogService.listForProspect(Number(req.params.id), paging),
  "Prospect"
);

// ?projectId= shows only that project's rows
exports.getClientActivity = respond(
  (req, paging) =>
    activityLogService.listForClient(Number(req.params.id), {
      ...paging,
      projectId: req.query.projectId ? Number(req.query.projectId) : null,
    }),
  "Client"
);

exports.getProjectActivity = respond(
  (req, paging) => activityLogService.listForProject(Number(req.params.id), paging),
  "Project"
);
