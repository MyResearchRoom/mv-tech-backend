const { Op } = require("sequelize");
const { matchedData } = require("express-validator");
const {
  sequelize,
  Project,
  ProspectEstimation,
  Quotation,
  Document,
  ProspectTower,
} = require("../models");
const { logActivity } = require("../services/activityLogService");
const salesOrderService = require("../services/salesOrderService");
const workOrderService = require("../services/workOrderService");
const towerProjects = require("../services/towerProjectService");
const { ACTIVITY_ACTIONS } = require("../utils/constants");
const { validateQueryParams } = require("../utils/validateQueryParams");
const estimationService = require("../services/prospectEstimationService");
const {
  formatQuotation,
  QUOTATION_LIST_INCLUDE,
  expireOverdueQuotations,
} = require("./quotationController");

const sendError = (res, error, fallback, label) => {
  if (error.status) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  console.error(`${label}:`, error);
  return res.status(500).json({ success: false, message: fallback });
};

// The legal entity (prospect_projects row) a converted project came from: its location is the project's.
const LEGAL_ENTITY_INCLUDE = {
  association: "sourceProspectProject",
  attributes: ["id", "projectName", "projectLocation", "city", "state"],
  required: false,
};

const textOf = (value) => (value === undefined || value === null ? "" : String(value).trim());

// Location of a project: its legal entity's location (else its city, state), read live so a change on the
// legal entity shows here; the value copied at conversion (or entered) when there is no legal entity.
const withLegalEntityLocation = (data) => {
  const entity = data.sourceProspectProject;
  const entityLocation =
    textOf(entity?.projectLocation) || [textOf(entity?.city), textOf(entity?.state)].filter(Boolean).join(", ");
  return {
    ...data,
    location: entityLocation || data.location || null,
    legalEntity: entity
      ? { id: entity.id, name: entity.projectName || "", location: entityLocation || null, city: entity.city || null, state: entity.state || null }
      : null,
  };
};

// GET /api/project/getAll?companyId=&clientId=&status=&searchTerm=&page=&limit=
// The company's own projects, plus projects of another company where it does the installation
// (a live work order transferred to it): those come with installationFor = { id, name } (the owner company).
exports.getAllProjects = async (req, res) => {
  try {
    const { page, limit, offset, searchTerm, isAll } = validateQueryParams(req.query);
    const { companyId, clientId, status, sourceProspectId } = req.query;

    const installing = companyId ? await workOrderService.installationProjects(Number(companyId)) : new Map();
    const where = installing.size
      ? { [Op.and]: [{ [Op.or]: [{ companyId: Number(companyId) }, { id: [...installing.keys()] }] }] }
      : { companyId: Number(companyId) };
    if (clientId) where.clientId = Number(clientId);
    if (sourceProspectId) where.sourceProspectId = Number(sourceProspectId);
    if (status && status !== "all") where.status = status;
    if (searchTerm) {
      const like = `%${searchTerm}%`;
      where[Op.or] = [
        { code: { [Op.like]: like } },
        { name: { [Op.like]: like } },
        { location: { [Op.like]: like } },
        { "$sourceProspectProject.projectLocation$": { [Op.like]: like } },
        { "$sourceProspectProject.city$": { [Op.like]: like } },
        { projectManager: { [Op.like]: like } },
        { "$client.name$": { [Op.like]: like } },
      ];
    }

    const { rows, count } = await Project.findAndCountAll({
      where,
      include: [
        { association: "client", attributes: ["id", "clientCode", "name"], required: false },
        { association: "sourceTower", attributes: ["id", "towerName"], required: false },
        LEGAL_ENTITY_INCLUDE,
      ],
      order: [["createdAt", "DESC"]],
      distinct: true,
      subQuery: false,
      ...(isAll ? {} : { limit, offset }),
    });

    return res.status(200).json({
      success: true,
      message: "Projects fetched successfully.",
      data: rows.map((row) => {
        const data = withLegalEntityLocation(row.toJSON());
        const owner = Number(data.companyId) !== Number(companyId) ? installing.get(Number(data.id)) : null;
        return { ...data, installationFor: owner || null };
      }),
      pagination: {
        totalRecords: count,
        totalPages: isAll ? 1 : Math.ceil(count / limit),
        currentPage: isAll ? 1 : page,
        itemsPerPage: isAll ? count : limit,
        isAll,
      },
    });
  } catch (error) {
    return sendError(res, error, "Failed to get projects.", "Get All Projects Error");
  }
};

// GET /api/project/getById/:id  (with its client, source tower and accepted quotation)
exports.getProjectById = async (req, res) => {
  try {
    const project = await Project.findByPk(req.params.id, {
      include: [
        { association: "creator", attributes: ["id", "name"], required: false },
        {
          association: "client",
          attributes: ["id", "clientCode", "name", "contactPerson", "mobile", "email", "gstin"],
          required: false,
        },
        { association: "sourceProspect", attributes: ["id", "prospectCode", "companyName"], required: false },
        LEGAL_ENTITY_INCLUDE,
        { association: "sourceTower", attributes: ["id", "towerName", "floors", "basements", "podiums"], required: false },
        {
          association: "sourceQuotation",
          attributes: [
            "id", "quotationCode", "title", "status", "grandTotal", "quotationDate", "acceptedAt",
            "deliveryPeriodValue", "deliveryPeriodUnit", "executionPeriodValue", "executionPeriodUnit",
          ],
          required: false,
        },
      ],
    });
    if (!project) {
      return res.status(404).json({ success: false, message: "Project not found." });
    }
    return res.status(200).json({
      success: true,
      message: "Project fetched successfully.",
      data: withLegalEntityLocation(project.toJSON()),
    });
  } catch (error) {
    return sendError(res, error, "Failed to get project.", "Get Project By Id Error");
  }
};

// GET /api/project/:id/quotations
// Every quotation (all revisions and statuses) of the tower the project came from, newest first.
// approvedForProject marks the project's quotations: every accepted quotation of its tower
// (floor-wise quotations: each gets its own sales order). sourceQuotation marks the one converted.
exports.getProjectQuotations = async (req, res) => {
  try {
    const project = await Project.findByPk(req.params.id, {
      attributes: ["id", "code", "name", "sourceTowerId", "sourceQuotationId"],
      include: [{ association: "sourceTower", attributes: ["id", "towerName"], required: false }],
    });
    if (!project) return res.status(404).json({ success: false, message: "Project not found." });

    let quotations = [];
    if (project.sourceTowerId) {
      await expireOverdueQuotations({ towerId: project.sourceTowerId });
      const rows = await Quotation.findAll({
        where: { towerId: project.sourceTowerId },
        include: QUOTATION_LIST_INCLUDE,
        order: [["createdAt", "DESC"], ["id", "DESC"]],
      });
      const approvedIds = rows.filter((row) => towerProjects.isProjectQuotation(row, project)).map((row) => row.id);
      // the live sales order of each approved quotation (it holds the client's PO)
      const soByQuotation = await salesOrderService.liveByQuotations("PROJECT", approvedIds);
      quotations = rows.map((row) => {
        const approved = approvedIds.includes(row.id);
        return {
          ...formatQuotation(row),
          approvedForProject: approved,
          sourceQuotation: row.id === project.sourceQuotationId,
          salesOrder: approved ? soByQuotation.get(row.id) || null : null,
        };
      });
    }

    return res.status(200).json({
      success: true,
      message: "Project quotations fetched successfully.",
      data: {
        project: {
          id: project.id,
          code: project.code,
          name: project.name,
          towerId: project.sourceTowerId,
          towerName: project.sourceTower?.towerName || null,
          sourceQuotationId: project.sourceQuotationId,
        },
        quotations,
      },
    });
  } catch (error) {
    return sendError(res, error, "Failed to get project quotations.", "Get Project Quotations Error");
  }
};

// project + the estimation its accepted quotation was made from
const loadProjectWithQuotation = async (projectId) => {
  const project = await Project.findByPk(projectId, {
    attributes: ["id", "code", "name", "sourceTowerId", "sourceQuotationId"],
    include: [
      {
        association: "sourceQuotation",
        attributes: ["id", "quotationCode", "status", "estimationId"],
        required: false,
      },
    ],
  });
  if (!project) throw Object.assign(new Error("Project not found."), { status: 404 });
  return project;
};

// GET /api/project/:id/estimations
// Every estimation version of the project's source tower (newest first).
// usedInQuotation marks the version the accepted quotation was made from.
exports.getProjectEstimations = async (req, res) => {
  try {
    const project = await loadProjectWithQuotation(req.params.id);
    const quotation = project.sourceQuotation;
    const projectInfo = {
      id: project.id,
      code: project.code,
      name: project.name,
      quotation: quotation
        ? { id: quotation.id, quotationCode: quotation.quotationCode, status: quotation.status }
        : null,
    };

    if (!project.sourceTowerId) {
      return res.status(200).json({
        success: true,
        message: "This project was not created from a prospect tower.",
        data: { project: projectInfo, tower: null, versions: [] },
      });
    }

    const { tower, versions } = await estimationService.listVersions(project.sourceTowerId);
    const latestVersion = versions.length ? versions[0].version : null;
    const quotedEstimationId = quotation?.estimationId ?? null;

    return res.status(200).json({
      success: true,
      message: "Project estimations fetched successfully.",
      data: {
        project: projectInfo,
        tower,
        versions: versions.map((row) => {
          const data = row.toJSON();
          return {
            ...data,
            isLatest: data.version === latestVersion,
            usedInQuotation: quotedEstimationId != null && data.id === quotedEstimationId,
          };
        }),
      },
    });
  } catch (error) {
    return sendError(res, error, "Failed to get project estimations.", "Get Project Estimations Error");
  }
};

// GET /api/project/:id/estimations/:estimationId
// Full estimation view (floors, quantities, costing). Only estimations of the project's own tower.
exports.getProjectEstimationById = async (req, res) => {
  try {
    const project = await loadProjectWithQuotation(req.params.id);
    const estimation = await ProspectEstimation.findByPk(req.params.estimationId, { attributes: ["id", "towerId"] });
    if (!estimation || !project.sourceTowerId || estimation.towerId !== project.sourceTowerId) {
      return res.status(404).json({ success: false, message: "Estimation not found for this project." });
    }

    const data = await estimationService.getEstimationDetails(estimation.id);
    const quotedEstimationId = project.sourceQuotation?.estimationId ?? null;
    data.estimation.usedInQuotation = quotedEstimationId === estimation.id;
    return res.status(200).json({ success: true, message: "Estimation fetched successfully.", data });
  } catch (error) {
    return sendError(res, error, "Failed to get estimation.", "Get Project Estimation Error");
  }
};

exports.getProjectDocuments = async (req, res) => {
  try {
    const project = await Project.findByPk(req.params.id, {
      attributes: ["id", "sourceProspectId", "sourceTowerId"],
    });
    if (!project) {
      return res.status(404).json({ success: false, message: "Project not found." });
    }

    const { page, limit, offset, searchTerm, isAll } = validateQueryParams(req.query);
    const { towerId } = matchedData(req, { locations: ["query"] });

    const ownerFilter =
      project.sourceProspectId && project.sourceTowerId
        ? {
            [Op.or]: [
              { ownerType: "project", ownerId: project.id },
              {
                ownerType: "prospect",
                ownerId: project.sourceProspectId,
                towerId: project.sourceTowerId,
              },
            ],
          }
        : { ownerType: "project", ownerId: project.id };

    const andConditions = [ownerFilter];
    if (towerId) {
      andConditions.push({ towerId });
    }
    if (searchTerm) {
      const like = `%${searchTerm.trim()}%`;
      andConditions.push({
        [Op.or]: [
          { category: { [Op.like]: like } },
          { fileName: { [Op.like]: like } },
          { remarks: { [Op.like]: like } },
        ],
      });
    }

    const { rows, count } = await Document.findAndCountAll({
      where: { [Op.and]: andConditions },
      attributes: { exclude: ["document"] },
      include: [
        { association: "uploader", attributes: ["id", "name"], required: false },
        { association: "tower", attributes: ["id", "towerName"], required: false },
      ],
      order: [["createdAt", "DESC"]],
      distinct: true,
      ...(isAll ? {} : { limit, offset }),
    });

    return res.status(200).json({
      success: true,
      message: "Project documents fetched successfully.",
      data: rows.map((doc) => doc.toJSON()),
      pagination: {
        totalRecords: count,
        totalPages: isAll ? 1 : Math.ceil(count / limit),
        currentPage: isAll ? 1 : page,
        itemsPerPage: isAll ? count : limit,
        isAll,
      },
    });
  } catch (error) {
    return sendError(res, error, "Failed to get project documents.", "Get Project Documents Error");
  }
};

// GET /api/project/documents/:docId
exports.getProjectDocumentById = async (req, res) => {
  try {
    const doc = await Document.findOne({
      where: {
        id: req.params.docId,
        ownerType: { [Op.in]: ["project", "prospect"] },
      },
      include: [
        { association: "uploader", attributes: ["id", "name"], required: false },
        { association: "tower", attributes: ["id", "towerName"], required: false },
      ],
    });
    if (!doc) {
      return res.status(404).json({ success: false, message: "Document not found." });
    }

    // a prospect document is visible here only when its tower was converted into a project
    // (same rule as the GET /:id/documents list)
    if (doc.ownerType === "prospect") {
      const linkedProject = doc.towerId
        ? await Project.findOne({
            where: { sourceProspectId: doc.ownerId, sourceTowerId: doc.towerId },
            attributes: ["id"],
          })
        : null;
      if (!linkedProject) {
        return res.status(404).json({ success: false, message: "Document not found." });
      }
    }

    const data = doc.toJSON();
    data.document = data.document
      ? `data:${data.documentContentType || "application/octet-stream"};base64,${data.document.toString("base64")}`
      : null;

    return res.status(200).json({
      success: true,
      message: "Document fetched successfully.",
      data,
    });
  } catch (error) {
    return sendError(res, error, "Failed to get project document.", "Get Project Document By Id Error");
  }
};

// POST /api/project/:id/drawings  (multipart field: drawings, optional body.towerId)
exports.uploadProjectDrawings = async (req, res) => {
  try {
    const files = req.files?.drawings || [];
    if (!files.length) {
      return res.status(400).json({ success: false, message: "Upload at least one drawing." });
    }

    const projectId = Number(req.params.id);
    const { towerId = null } = matchedData(req, { locations: ["body"] });

    const createdDocuments = await sequelize.transaction(async (t) => {
      const project = await Project.findByPk(projectId, {
        attributes: ["id", "sourceProspectProjectId", "sourceTowerId"],
        transaction: t,
        lock: t.LOCK.UPDATE,
      });
      if (!project) {
        const err = new Error("Project not found.");
        err.status = 404;
        throw err;
      }

      let resolvedTower = null;
      if (towerId != null) {
        const towerWhere = project.sourceProspectProjectId
          ? { id: towerId, prospectProjectId: project.sourceProspectProjectId }
          : project.sourceTowerId && Number(towerId) === Number(project.sourceTowerId)
            ? { id: towerId }
            : null;

        if (towerWhere) {
          resolvedTower = await ProspectTower.findOne({
            where: towerWhere,
            attributes: ["id", "towerName", "prospectProjectId"],
            transaction: t,
          });
        }
        if (!resolvedTower) {
          const err = new Error("Selected tower does not belong to this project.");
          err.status = 422;
          throw err;
        }
      }

      const existingDocs = await Document.findAll({
        where: { ownerType: "project", ownerId: projectId },
        attributes: ["fileName", "version"],
        transaction: t,
      });
      const latestVersionByName = new Map();
      for (const doc of existingDocs) {
        latestVersionByName.set(
          doc.fileName,
          Math.max(latestVersionByName.get(doc.fileName) || 0, doc.version)
        );
      }

      const saved = [];
      for (const file of files) {
        const version = (latestVersionByName.get(file.originalname) || 0) + 1;
        latestVersionByName.set(file.originalname, version);

        const created = await Document.create(
          {
            ownerType: "project",
            ownerId: projectId,
            towerId: resolvedTower ? resolvedTower.id : null,
            category: "Drawing",
            fileName: file.originalname,
            version,
            document: file.buffer,
            documentContentType: file.mimetype,
            uploadedBy: req.user.id,
          },
          { transaction: t }
        );
        created.setDataValue(
          "tower",
          resolvedTower ? { id: resolvedTower.id, towerName: resolvedTower.towerName } : null
        );
        saved.push(created);
      }

      await logActivity(
        {
          entityType: "project",
          entityId: projectId,
          action: ACTIVITY_ACTIONS.DOCUMENT_UPLOADED,
          details: `${files.length} drawing document(s) uploaded${resolvedTower ? ` for ${resolvedTower.towerName}` : ""}`,
          metadata: {
            towerId: resolvedTower ? resolvedTower.id : null,
            documentIds: saved.map((doc) => doc.id),
          },
          userId: req.user.id,
        },
        t
      );

      return saved;
    });

    return res.status(201).json({
      success: true,
      message: "Drawing documents uploaded successfully.",
      data: createdDocuments.map((doc) => {
        const data = doc.toJSON();
        delete data.document;
        return data;
      }),
    });
  } catch (error) {
    return sendError(res, error, "Failed to upload project drawing documents.", "Upload Project Drawings Error");
  }
};

// DELETE /api/project/documents/:docId
exports.deleteProjectDocument = async (req, res) => {
  try {
    await sequelize.transaction(async (t) => {
      const doc = await Document.findOne({
        where: { id: req.params.docId },
        attributes: { exclude: ["document"] },
        transaction: t,
      });
      if (!doc) {
        const err = new Error("Document not found.");
        err.status = 404;
        throw err;
      }
      if (doc.ownerType !== "project") {
        const err = new Error("Prospect documents are read-only and cannot be deleted from the project page.");
        err.status = 409;
        throw err;
      }

      await doc.destroy({ transaction: t });

      await logActivity(
        {
          entityType: "project",
          entityId: doc.ownerId,
          action: ACTIVITY_ACTIONS.DOCUMENT_DELETED,
          details: `Document deleted: ${doc.fileName} (v${doc.version})`,
          metadata: { documentId: doc.id, towerId: doc.towerId },
          userId: req.user.id,
        },
        t
      );
    });

    return res.status(200).json({
      success: true,
      message: "Document deleted successfully.",
    });
  } catch (error) {
    return sendError(res, error, "Failed to delete project document.", "Delete Project Document Error");
  }
};
