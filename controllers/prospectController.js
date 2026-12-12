const { matchedData } = require("express-validator");
const { Op, literal } = require("sequelize");
const prospectService = require("../services/prospectService");
const prospectTowerService = require("../services/prospectTowerService");
const { validateQueryParams } = require("../utils/validateQueryParams");
const { sequelize, Prospect, ProspectProject, Document, ActivityLog } = require("../models");
const { masterIncludes } = require("../utils/masterDropdownFields");
const { logActivity } = require("../services/activityLogService");
const { ACTIVITY_ACTIONS } = require("../utils/constants");

const CLEARABLE_PROSPECT_FIELDS = [
  "designation", "alternateContact", "website", // "gstin", "pan", (GSTIN / PAN disabled)
  "registeredAddress", "city", "state", "pinCode", "remarks",
  "builderProjectName",
];

const CLEARABLE_PROJECT_FIELDS = [
  "projectName", "projectLocation", "projectStatus",
  "gstin", "pan", "city", "state", "pincode", "contactPerson",
  "email", "mobile", "website",
  "projectDescription", "expectedTimeline", "fireAuthority", "fireRequirements",
  "projectStatusId",
];

const nullifyBlanks = (source = {}, target, keys) => {
  keys.forEach((k) => {
    if (source[k] === "") target[k] = null;
  });
};

exports.createProspect = async (req, res) => {
  try {
    const { project, ...prospect } = matchedData(req, { locations: ["body"] });
    const files = req.files?.drawings || [];

    const prospectId = await prospectService.createProspect(
      { prospect, project, files },
      req.user
    );
    const prospectDetails = await prospectService.getProspectById(prospectId);

    return res.status(201).json({
      success: true,
      message: "Prospect created successfully",
      data: prospectDetails,
    });
  } catch (err) {
    if (err.status) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    if (err.name === "SequelizeUniqueConstraintError") {
      return res.status(409).json({ success: false, message: "Duplicate record found" });
    }
    console.error("createProspect error:", err);
    return res.status(500).json({ success: false, message: "Failed to create prospect" });
  }
};

exports.getAllProspects = async (req, res) => {
  try {
    const { page, limit, offset, searchTerm, isAll } = validateQueryParams(req.query);
    const { status, prospectType } = req.query;

    const whereClause = { companyId: Number(req.query.companyId) };

    if (searchTerm) {
      const like = `%${searchTerm}%`;
      whereClause[Op.or] = [
        { prospectCode: { [Op.like]: like } },
        { companyName: { [Op.like]: like } },
        { contactPerson: { [Op.like]: like } },
        { mobile: { [Op.like]: like } },
        { email: { [Op.like]: like } },  
        literal(
          `EXISTS (SELECT 1 FROM prospect_projects pp WHERE pp.prospectId = Prospect.id AND pp.projectName LIKE ${Prospect.sequelize.escape(like)})`
        ),
      ];
    }

    if (status && status !== "all") {
      if (!Prospect.rawAttributes.status.values.includes(status)) {
        return res.status(400).json({ success: false, message: "Invalid status filter." });
      }
      whereClause.status = status;
    }

    if (prospectType && prospectType !== "all") {
      whereClause.prospectType = prospectType;
    }

    const { prospectTypeId } = matchedData(req, { locations: ["query"] });
    if (prospectTypeId) {
      whereClause.prospectTypeId = prospectTypeId;
    }

    // Only original prospects (one per builder), e.g. for "Copy from an existing prospect".
    if (req.query.originalsOnly === "true") {
      whereClause.copiedFromProspectId = null;
    }

    const queryOptions = {
      where: whereClause,
      attributes: {
        include: [
          [
            literal(`(SELECT COUNT(*) FROM documents d WHERE d.ownerType = 'prospect' AND d.ownerId = Prospect.id)`),
            "documentsCount",
          ],
        ],
      },
      include: [
        { association: "creator", attributes: ["id", "name"] },
        ...masterIncludes("Prospect"),
        {
          association: "project",
          required: false,
          attributes: [
            "id", "projectName", "projectType", "projectLocation", "projectStatus",
            "projectTypeId", "projectStatusId",
          ],
          include: masterIncludes("ProspectProject"),
        },
      ],
      order: [["createdAt", "DESC"]],
      distinct: true, 
    };

    if (!isAll) {
      queryOptions.limit = limit;
      queryOptions.offset = offset;
    }

    const { rows, count } = await Prospect.findAndCountAll(queryOptions);

    return res.status(200).json({
      success: true,
      message: "Prospects fetched successfully.",
      data: rows.map((r) => r.toJSON()),
      pagination: {
        totalRecords: count,
        totalPages: isAll ? 1 : Math.ceil(count / limit),
        currentPage: isAll ? 1 : page,
        itemsPerPage: isAll ? count : limit,
        isAll,
      },
    });
  } catch (error) {
    console.error("Get All Prospects Error:", error);
    return res.status(500).json({ success: false, message: "Failed to get prospects." });
  }
};

exports.getProspectById = async (req, res) => {
  try {
    const prospect = await Prospect.findByPk(req.params.id, {
      include: [
        { association: "creator", attributes: ["id", "name"] },
        { association: "convertor", attributes: ["id", "name"] },
        ...prospectService.prospectDetailIncludes(),
        {
          association: "documents",
          attributes: { exclude: ["document"] }, 
          include: [{ association: "tower", attributes: ["id", "towerName"], required: false }],
        },
        { association: "activities", separate: true, order: [["createdAt", "DESC"]] },
        // converted clients / projects are on each legal entity (project.convertedClient)
        // and tower (towers.convertedProject), see prospectDetailIncludes
        // same builder: the original this was copied from, and the copies of this one
        { association: "copiedFrom", attributes: ["id", "prospectCode", "companyName"], required: false },
        {
          association: "copies",
          attributes: ["id", "prospectCode", "companyName", "builderProjectName", "builderProjectType", "builderProjectTypeId"],
          separate: true,
          order: [["id", "ASC"]],
        },
      ],
    });

    if (!prospect) {
      return res.status(404).json({ success: false, message: "Prospect not found." });
    }

    return res.status(200).json({
      success: true,
      message: "Prospect fetched successfully.",
      data: prospectTowerService.withUnitSummaries(prospect),
    });
  } catch (error) {
    console.error("Get Prospect By Id Error:", error);
    return res.status(500).json({ success: false, message: "Failed to get prospect." });
  }
};

exports.updateProspect = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { project, ...prospect } = matchedData(req, { locations: ["body"] });
    const projectData = project || {};

    nullifyBlanks(req.body, prospect, CLEARABLE_PROSPECT_FIELDS);
    nullifyBlanks(req.body.project, projectData, CLEARABLE_PROJECT_FIELDS);

    await prospectService.updateProspect(
      id,
      { prospect, project: projectData, files: req.files?.drawings || [] },
      req.user
    );

    return res.status(200).json({
      success: true,
      message: "Prospect updated successfully.",
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    if (error.name === "SequelizeUniqueConstraintError") {
      return res.status(409).json({ 
        success: false, 
        message: "Duplicate tower name, floor label or unit number found."
      });
    }
    console.error("Update Prospect Error:", error);
    return res.status(500).json({ success: false, message: "Failed to update prospect." });
  }
};

exports.getDocumentById = async (req, res) => {
  try {
    const doc = await Document.findOne({
      where: { id: req.params.id, ownerType: "prospect" },
      include: [
        { association: "uploader", attributes: ["id", "name"] },
        { association: "tower", attributes: ["id", "towerName"], required: false },
      ],
    });

    if (!doc) {
      return res.status(404).json({ success: false, message: "Document not found." });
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
    console.error("Get Document By Id Error:", error);
    return res.status(500).json({ success: false, message: "Failed to get document." });
  }
};

exports.getDocumentsByOwner = async (req, res) => {
  try {
    const { page, limit, offset, isAll, searchTerm = "" } = validateQueryParams(req.query);
    const { towerId } = matchedData(req, { locations: ["query"] });
    const { rows, count } = await prospectService.getDocumentsByOwner(
      Number(req.query.ownerId),
      req.query.ownerType,
      { limit, offset, isAll, searchTerm: searchTerm.trim(), towerId: towerId || undefined }
    );
    return res.status(200).json({
      success: true,
      message: "Documents fetched successfully.",
      data: rows.map((document) => document.toJSON()),
      pagination: {
        totalRecords: count,
        totalPages: isAll ? 1 : Math.ceil(count / limit),
        currentPage: isAll ? 1 : page,
        itemsPerPage: isAll ? count : limit,
        isAll,
      },
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error("Get Documents By Owner Error:", error);
    return res.status(500).json({ success: false, message: "Failed to get documents." });
  }
};

exports.uploadProspectDrawings = async (req, res) => {
  try {
    const files = req.files?.drawings || [];
    if (!files.length) {
      return res.status(400).json({ success: false, message: "Upload at least one drawing." });
    }

    const { towerId = null } = matchedData(req, { locations: ["body"] });

    const documents = await prospectService.uploadProspectDrawings(
      Number(req.params.id),
      files,
      req.user,
      { towerId }
    );
    return res.status(201).json({
      success: true,
      message: "Drawing documents uploaded successfully.",
      data: documents.map((document) => {
        const data = document.toJSON();
        delete data.document;
        return data;
      }),
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error("Upload Prospect Drawings Error:", error);
    return res.status(500).json({ success: false, message: "Failed to upload drawing documents." });
  }
};

exports.deleteDocumentById = async (req, res) => {
  try {
    await sequelize.transaction(async (t) => {
      // BLOB excluded: we only need the row's details to delete it
      const doc = await Document.findOne({
        where: { id: req.params.id, ownerType: "prospect" },
        attributes: { exclude: ["document"] },
        transaction: t,
      });
      if (!doc) throw prospectService.httpError(404, "Document not found.");

      const prospect = await Prospect.findByPk(doc.ownerId, {
        attributes: ["id", "status", "convertedClientId"],
        transaction: t,
      });
      if (prospect && (prospect.status === "CONVERTED" || prospect.convertedClientId)) {
        throw prospectService.httpError(409, "A converted prospect is read-only. Its documents cannot be deleted.");
      }

      await doc.destroy({ transaction: t });

      await logActivity(
        {
          entityType: "prospect",
          entityId: doc.ownerId,
          action: ACTIVITY_ACTIONS.DOCUMENT_DELETED,
          details: `Document deleted: ${doc.fileName} (v${doc.version})`,
          metadata: { documentId: doc.id, fileName: doc.fileName, version: doc.version, towerId: doc.towerId },
          userId: req.user?.id,
        },
        t
      );
    });

    return res.status(200).json({
      success: true,
      message: "Document deleted successfully.",
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error("Delete Document Error:", error);
    return res.status(500).json({ success: false, message: "Failed to delete document." });
  }
}

exports.deleteProspect = async (req, res) => {
  try {
    const id = Number(req.params.id);

    const deletedCode = await sequelize.transaction(async (t) => {
      const prospect = await Prospect.findByPk(id, {
        attributes: ["id", "prospectCode", "status", "convertedClientId", "convertedProjectId"],
        transaction: t,
        lock: t.LOCK.UPDATE,
      });
      if (!prospect) throw prospectService.httpError(404, "Prospect not found.");

      if (
        ["CONVERTED", "PARTIALLY_CONVERTED"].includes(prospect.status) ||
        prospect.convertedClientId || prospect.convertedProjectId
      ) {
        throw prospectService.httpError(409, "A converted prospect cannot be deleted.");
      }

      // An original whose details were copied into other prospects (same builder) stays.
      const copies = await Prospect.findAll({
        where: { copiedFromProspectId: id },
        attributes: ["prospectCode"],
        order: [["id", "ASC"]],
        transaction: t,
      });
      if (copies.length) {
        const codes = copies.map((copy) => copy.prospectCode);
        const listed = codes.length > 3 ? `${codes.slice(0, 3).join(", ")} and ${codes.length - 3} more` : codes.join(", ");
        throw prospectService.httpError(
          409,
          `${prospect.prospectCode} can't be deleted: its builder details are used by ${listed}.`
        );
      }

      await Document.destroy({ where: { ownerType: "prospect", ownerId: id }, transaction: t });
      await ActivityLog.destroy({ where: { entityType: "prospect", entityId: id }, transaction: t });

      await ProspectProject.destroy({ where: { prospectId: id }, transaction: t });
      await prospect.destroy({ transaction: t });

      return prospect.prospectCode;
    });

    return res.status(200).json({
      success: true,
      message: `Prospect ${deletedCode} deleted successfully.`,
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error("Delete Prospect Error:", error);
    return res.status(500).json({ success: false, message: "Failed to delete prospect." });
  }
};

exports.addProspectProjectTowers = async (req, res) => {
  try {
    const towers = await prospectService.addTowersToProspectProject(
      Number(req.params.projectId),
      req.body.project.towers,
      req.user
    );

    return res.status(201).json({
      success: true,
      message: "Towers added successfully.",
      data: towers.map((tower) => prospectTowerService.attachTowerSummary(tower.toJSON())),
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    if (error.name === "SequelizeUniqueConstraintError") {
      return res.status(409).json({ success: false, message: "Duplicate tower name, floor label or unit number found." });
    }
    console.error("Add Prospect Project Towers Error:", error);
    return res.status(500).json({ success: false, message: "Failed to add towers." });
  }
};


const sendError = (res, error, label, fallback) => {
  if (error.status) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  if (error.name === "SequelizeUniqueConstraintError") {
    return res.status(409).json({ success: false, message: "Duplicate unit number or unit type code found." });
  }
  if (error.name === "SequelizeForeignKeyConstraintError") {
    return res.status(409).json({ success: false, message: "This record is still in use." });
  }
  console.error(`${label} Error:`, error);
  return res.status(500).json({ success: false, message: fallback });
};

exports.getTowerUnits = async (req, res) => {
  try {
    const tower = await prospectTowerService.getTowerWithUnits(Number(req.params.towerId));
    if (!tower) return res.status(404).json({ success: false, message: "Tower not found." });

    return res.status(200).json({ success: true, message: "Tower fetched successfully.", data: tower });
  } catch (error) {
    return sendError(res, error, "Get Tower Units", "Failed to get tower.");
  }
};

exports.combineUnits = async (req, res) => {
  try {
    const data = matchedData(req, { locations: ["body"] });
    const unit = await prospectTowerService.combineUnits(data);
    return res.status(201).json({ success: true, message: `Units combined as ${unit.unitNo}.`, data: unit });
  } catch (error) {
    return sendError(res, error, "Combine Units", "Failed to combine units.");
  }
};

exports.splitUnit = async (req, res) => {
  try {
    const units = await prospectTowerService.splitUnit(Number(req.params.unitId));
    return res.status(200).json({ success: true, message: "Original units restored.", data: units });
  } catch (error) {
    return sendError(res, error, "Split Unit", "Failed to restore original units.");
  }
};

exports.getUnitTypes = async (req, res) => {
  try {
    const { prospectProjectId } = matchedData(req, { locations: ["query"] });
    const types = await prospectTowerService.listUnitTypes({ prospectProjectId });
    return res.status(200).json({ success: true, message: "Unit types fetched successfully.", data: types });
  } catch (error) {
    return sendError(res, error, "Get Unit Types", "Failed to get unit types.");
  }
};

exports.getUnitTypeById = async (req, res) => {
  try {
    const type = await prospectTowerService.getUnitTypeById(Number(req.params.id));
    return res.status(200).json({ success: true, message: "Unit type fetched successfully.", data: type });
  } catch (error) {
    return sendError(res, error, "Get Unit Type", "Failed to get unit type.");
  }
};

exports.addUnitType = async (req, res) => {
  try {
    const type = await prospectTowerService.createUnitType(matchedData(req, { locations: ["body"] }));
    return res.status(201).json({ success: true, message: "Unit type created successfully.", data: type });
  } catch (error) {
    return sendError(res, error, "Add Unit Type", "Failed to create unit type.");
  }
};

exports.updateUnitType = async (req, res) => {
  try {
    const type = await prospectTowerService.updateUnitType(
      Number(req.params.id),
      matchedData(req, { locations: ["body"] })
    );
    return res.status(200).json({ success: true, message: "Unit type updated successfully.", data: type });
  } catch (error) {
    return sendError(res, error, "Update Unit Type", "Failed to update unit type.");
  }
};

exports.deleteUnitType = async (req, res) => {
  try {
    const type = await prospectTowerService.deleteUnitType(Number(req.params.id));
    return res.status(200).json({ success: true, message: `Unit type ${type.name} deleted successfully.` });
  } catch (error) {
    return sendError(res, error, "Delete Unit Type", "Failed to delete unit type.");
  }
};