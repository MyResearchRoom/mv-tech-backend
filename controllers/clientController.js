const { Op } = require("sequelize");
const { Client, Project, Quotation, ClientPurchaseOrder } = require("../models");
const prospectConversionService = require("../services/prospectConversionService");
const estimationService = require("../services/prospectEstimationService");
const {
  formatQuotation,
  findQuotationDetail,
  QUOTATION_LIST_INCLUDE,
  expireOverdueQuotations,
} = require("./quotationController");
const { validateQueryParams } = require("../utils/validateQueryParams");

const sendError = (res, error, fallback, label) => {
  if (error.status) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  console.error(`${label}:`, error);
  return res.status(500).json({ success: false, message: fallback });
};

/* ---------------- Convert prospect -> clients + projects ---------------- */

// GET /api/client/convert/preview/:prospectId
// What converting would create: a client per legal entity and a project per tower with an
// accepted quotation, plus the towers that would be skipped. Nothing is saved.
exports.getConversionPreview = async (req, res) => {
  try {
    const data = await prospectConversionService.getConversionPreview(Number(req.params.prospectId));
    return res.status(200).json({ success: true, message: "Conversion preview fetched successfully.", data });
  } catch (error) {
    return sendError(res, error, "Failed to get conversion preview.", "Conversion Preview Error");
  }
};

// POST /api/client/convert/:prospectId
// Converts the towers with an ACCEPTED quotation that aren't projects yet (400 when none has
// one, 409 when they all already are). Can be called again after more quotations are accepted:
// new projects go under the legal entity's existing client. Prospect data is kept; the prospect
// becomes PARTIALLY_CONVERTED, or CONVERTED once every tower is a project.
exports.convertProspect = async (req, res) => {
  try {
    const data = await prospectConversionService.convertProspect(Number(req.params.prospectId), req.user);
    const projectCount = data.clients.reduce((sum, client) => sum + client.projects.length, 0);
    const newClients = data.clients.filter((client) => client.isNewClient).length;
    const parts = [
      newClients ? `${newClients} client(s) created` : null,
      `${projectCount} project(s) created`,
      data.clients.length > newClients ? `added to existing client(s)` : null,
    ].filter(Boolean);
    const remaining = data.skippedTowers.length
      ? ` ${data.skippedTowers.length} tower(s) can be converted once their quotation is accepted.`
      : "";
    return res.status(201).json({
      success: true,
      message: `Prospect converted: ${parts.join(", ")}.${remaining}`,
      data,
    });
  } catch (error) {
    if (error.name === "SequelizeUniqueConstraintError") {
      return res.status(409).json({
        success: false,
        message: "A client or project code was taken at the same time, or this prospect was already converted. Please try again.",
      });
    }
    return sendError(res, error, "Failed to convert prospect.", "Convert Prospect Error");
  }
};

/* ---------------- Clients ---------------- */

// GET /api/client/getAll?companyId=&searchTerm=&status=&sourceProspectId=&page=&limit=
exports.getAllClients = async (req, res) => {
  try {
    const { page, limit, offset, searchTerm, isAll } = validateQueryParams(req.query);
    const { companyId, status, sourceProspectId, source } = req.query;

    const where = { companyId: Number(companyId) };
    if (status && status !== "all") where.status = status;
    if (source && source !== "all") where.source = source;
    if (sourceProspectId) where.sourceProspectId = Number(sourceProspectId);
    if (searchTerm) {
      const like = `%${searchTerm}%`;
      where[Op.or] = [
        { clientCode: { [Op.like]: like } },
        { name: { [Op.like]: like } },
        { contactPerson: { [Op.like]: like } },
        { mobile: { [Op.like]: like } },
        { email: { [Op.like]: like } },
        { gstin: { [Op.like]: like } },
      ];
    }

    const { rows, count } = await Client.findAndCountAll({
      where,
      include: [
        { association: "sourceProspect", attributes: ["id", "prospectCode", "companyName"], required: false },
        {
          association: "projects",
          attributes: ["id", "code", "name", "status", "contractValue"],
          required: false,
          include: [
            { association: "sourceQuotation", attributes: ["id", "quotationCode", "acceptedAt"], required: false },
          ],
        },
      ],
      order: [["createdAt", "DESC"]],
      distinct: true,
      ...(isAll ? {} : { limit, offset }),
    });

    return res.status(200).json({
      success: true,
      message: "Clients fetched successfully.",
      data: rows.map((row) => row.toJSON()),
      pagination: {
        totalRecords: count,
        totalPages: isAll ? 1 : Math.ceil(count / limit),
        currentPage: isAll ? 1 : page,
        itemsPerPage: isAll ? count : limit,
        isAll,
      },
    });
  } catch (error) {
    return sendError(res, error, "Failed to get clients.", "Get All Clients Error");
  }
};

// GET /api/client/getById/:id  (with its projects and where it came from)
exports.getClientById = async (req, res) => {
  try {
    const client = await Client.findByPk(req.params.id, {
      include: [
        { association: "creator", attributes: ["id", "name"], required: false },
        { association: "sourceProspect", attributes: ["id", "prospectCode", "companyName", "builderProjectName"], required: false },
        { association: "sourceProspectProject", attributes: ["id", "projectName", "entityCode"], required: false },
        {
          association: "projects",
          separate: true,
          order: [["id", "ASC"]],
          include: [
            { association: "sourceTower", attributes: ["id", "towerName"], required: false },
            { association: "sourceQuotation", attributes: ["id", "quotationCode", "grandTotal", "acceptedAt"], required: false },
          ],
        },
      ],
    });
    if (!client) {
      return res.status(404).json({ success: false, message: "Client not found." });
    }

    const data = client.toJSON();
    data.totalContractValue = (data.projects || [])
      .reduce((sum, project) => sum + Number(project.contractValue || 0), 0);

    return res.status(200).json({ success: true, message: "Client fetched successfully.", data });
  } catch (error) {
    return sendError(res, error, "Failed to get client.", "Get Client By Id Error");
  }
};

/* ---------------- Approved Quotation tab: the client's quotations ---------------- */

// The client's projects with their tower and accepted quotation.
const loadClientProjects = async (clientId) => {
  const client = await Client.findByPk(clientId, { attributes: ["id", "clientCode", "name"] });
  if (!client) throw Object.assign(new Error("Client not found."), { status: 404 });

  const projects = await Project.findAll({
    where: { clientId: client.id },
    attributes: ["id", "code", "name", "sourceTowerId", "sourceQuotationId"],
    include: [{ association: "sourceTower", attributes: ["id", "towerName"], required: false }],
    order: [["id", "ASC"]],
  });
  return { client, projects };
};

const projectRef = (project) =>
  project
    ? {
      id: project.id,
      code: project.code,
      name: project.name,
      towerName: project.sourceTower?.towerName || null,
    }
    : null;

// GET /api/client/:id/quotations
// Every quotation (all revisions and statuses) of the towers the client's projects came from,
// newest first. approvedForProject marks the quotation each project was created from.
exports.getClientQuotations = async (req, res) => {
  try {
    const { client, projects } = await loadClientProjects(req.params.id);
    const towerIds = projects.map((project) => project.sourceTowerId).filter(Boolean);
    const projectByTower = new Map(projects.map((project) => [project.sourceTowerId, project]));
    const approvedIds = new Set(projects.map((project) => project.sourceQuotationId).filter(Boolean));

    let quotations = [];
    if (towerIds.length) {
      await expireOverdueQuotations({ towerId: towerIds });
      const rows = await Quotation.findAll({
        where: { towerId: { [Op.in]: towerIds } },
        include: QUOTATION_LIST_INCLUDE,
        order: [["createdAt", "DESC"], ["id", "DESC"]],
      });
      // the client's PO of each approved quotation (one per quotation)
      const purchaseOrders = approvedIds.size
        ? await ClientPurchaseOrder.findAll({
          where: { quotationId: { [Op.in]: [...approvedIds] } },
          attributes: ["id", "poCode", "clientPoNumber", "quotationId", "clientPoDate", "grandTotal"],
        })
        : [];
      const poByQuotation = new Map(purchaseOrders.map((po) => [po.quotationId, po.toJSON()]));

      quotations = rows.map((row) => {
        const project = projectByTower.get(row.towerId);
        return {
          ...formatQuotation(row),
          project: projectRef(project),
          approvedForProject: approvedIds.has(row.id),
          purchaseOrder: poByQuotation.get(row.id) || null,
        };
      });
    }

    return res.status(200).json({
      success: true,
      message: "Client quotations fetched successfully.",
      data: {
        client: { id: client.id, clientCode: client.clientCode, name: client.name },
        projects: projects.map((project) => ({ ...projectRef(project), sourceQuotationId: project.sourceQuotationId })),
        quotations,
      },
    });
  } catch (error) {
    return sendError(res, error, "Failed to get client quotations.", "Get Client Quotations Error");
  }
};

// GET /api/client/:id/quotations/:quotationId
// One quotation of the client's towers: full details, its revisions (oldest first) and,
// for a quotation made before quotation lines were saved, its reference BOQ's items.
exports.getClientQuotationById = async (req, res) => {
  try {
    const { projects } = await loadClientProjects(req.params.id);
    const projectByTower = new Map(projects.map((project) => [project.sourceTowerId, project]));

    const quotationId = Number(req.params.quotationId);
    await expireOverdueQuotations({ id: quotationId });
    const quotation = await findQuotationDetail(quotationId);
    if (!quotation || !projectByTower.has(quotation.towerId)) {
      return res.status(404).json({ success: false, message: "Quotation not found for this client." });
    }

    const project = projectByTower.get(quotation.towerId);
    const [revisions, boqItems, purchaseOrder] = await Promise.all([
      Quotation.findAll({
        where: { quotationNo: quotation.quotationNo },
        include: QUOTATION_LIST_INCLUDE,
        order: [["revision", "ASC"]],
      }),
      quotation.items?.length || !quotation.estimationId
        ? null
        : estimationService.getEstimationItems(quotation.estimationId).catch(() => null),
      ClientPurchaseOrder.findOne({
        where: { quotationId: quotation.id },
        attributes: ["id", "poCode", "clientPoNumber", "clientPoDate", "grandTotal"],
      }),
    ]);

    return res.status(200).json({
      success: true,
      message: "Quotation fetched successfully.",
      data: {
        quotation: {
          ...formatQuotation(quotation),
          project: projectRef(project),
          approvedForProject: project.sourceQuotationId === quotation.id,
          purchaseOrder: purchaseOrder ? purchaseOrder.toJSON() : null,
        },
        revisions: revisions.map(formatQuotation),
        boqItems,
      },
    });
  } catch (error) {
    return sendError(res, error, "Failed to get quotation.", "Get Client Quotation Error");
  }
};
