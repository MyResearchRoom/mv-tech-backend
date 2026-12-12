const { Op } = require("sequelize");
const {
  sequelize, Prospect, ProspectProject, ProspectTower, Document,
} = require("../models");
const { logActivity } = require("./activityLogService");
const { ACTIVITY_ACTIONS } = require("../utils/constants");

const PREFIX = "PROS-MVT";
const ENTITY_CODE_PREFIX = "ENTITY-PROS";

const nextProspectCode = async (t) => {
  const last = await Prospect.findOne({
    attributes: ["prospectCode"],
    where: {
      prospectCode: {
        [Op.like]: `${PREFIX}-%`,
      },
    },
    order: [
      [
        sequelize.literal(
          "CAST(SUBSTRING_INDEX(prospectCode, '-', -1) AS UNSIGNED)"
        ),
        "DESC",
      ],
    ],
    transaction: t,
    lock: t ? t.LOCK.UPDATE : undefined,
  });

  const lastNumber = last
    ? parseInt(last.prospectCode.split("-").pop(), 10)
    : 0;

  return `${PREFIX}-${String(lastNumber + 1).padStart(3, "0")}`;
};

const nextEntityCode = async (t) => {
  const last = await ProspectProject.findOne({
    attributes: ["entityCode"],
    where: {
      entityCode: {
        [Op.like]: `${ENTITY_CODE_PREFIX}-%`,
      },
    },
    order: [
      [
        sequelize.literal(
          "CAST(SUBSTRING_INDEX(entityCode, '-', -1) AS UNSIGNED)"
        ),
        "DESC",
      ],
    ],
    transaction: t,
    lock: t ? t.LOCK.UPDATE : undefined,
  });

  const lastNumber = last
    ? parseInt(last.entityCode.split("-").pop(), 10)
    : 0;

  return `${ENTITY_CODE_PREFIX}-${String(lastNumber + 1).padStart(2, "0")}`;
};

// Tower / floor / unit logic lives in prospectTowerService
const {
  httpError,
  pickFields,
  upsertTowerDetails,
  floorRecordsInclude,
  withUnitSummaries,
} = require("./prospectTowerService");

const { resolveMasterFields, masterIncludes } = require("../utils/masterDropdownFields");

const PROJECT_FIELDS = [
  "projectName", "projectType", "projectStatus", "gstin", "pan",
  "projectLocation", "city", "state", "pincode", "contactPerson", "status",
  "email", "mobile", "website",
  "expectedTimeline", "fireAuthority", "fireRequirements", "projectDescription",
  "projectTypeId", "projectStatusId",
];

// Prospect -> project -> towers, each with its master dropdown values
const prospectDetailIncludes = () => [
  ...masterIncludes("Prospect"),
  {
    association: "project",
    include: [
      ...masterIncludes("ProspectProject"),
      // after conversion: the client this legal entity became
      { association: "convertedClient", attributes: ["id", "clientCode", "name"], required: false },
      {
        association: "towers",
        include: [
          ...masterIncludes("ProspectTower"),
          floorRecordsInclude(),
          // after conversion: the project this tower became
          {
            association: "convertedProject",
            attributes: ["id", "code", "name", "status", "contractValue", "startDate", "dueDate"],
            required: false,
          },
        ],
      },
    ],
  },
];

// copiedFromProspectId always stores an ORIGINAL prospect: copying from a copy stores
// that copy's original. The source must exist and belong to the same company.
const resolveCopiedFrom = async (sourceId, companyId, t) => {
  if (!sourceId) return null;
  const source = await Prospect.findByPk(sourceId, {
    attributes: ["id", "companyId", "copiedFromProspectId"],
    transaction: t,
  });
  if (!source) throw httpError(422, "The prospect the details were copied from no longer exists.");
  if (companyId && source.companyId && Number(source.companyId) !== Number(companyId)) {
    throw httpError(422, "The prospect the details were copied from belongs to another company.");
  }
  return source.copiedFromProspectId || source.id;
};

const createInTransaction = ({ prospect, project = {}, files }, user) =>
  sequelize.transaction(async (t) => {
    const prospectCode = await nextProspectCode(t);
    prospect.copiedFromProspectId = await resolveCopiedFrom(
      prospect.copiedFromProspectId,
      prospect.companyId,
      t
    );
    await resolveMasterFields("Prospect", prospect, { transaction: t });

    const created = await Prospect.create(
      { ...prospect, prospectCode, status: "PROSPECT_CREATED", createdBy: user.id },
      { transaction: t }
    );

    if (Object.keys(project).length) {
      const { towers = [], ...projectDetails } = project;
      const projectValues = pickFields(projectDetails, PROJECT_FIELDS);
      await resolveMasterFields("ProspectProject", projectValues, { transaction: t });
      const entityCode = await nextEntityCode(t);
      const projectRecord = await ProspectProject.create(
        {
          ...projectValues,
          entityCode,
          towerCount: towers.length,
          prospectId: created.id,
        },
        { transaction: t }
      );

      await upsertTowerDetails(projectRecord, towers, t);
    }

    const versionByName = {};
    for (const file of files) {
      versionByName[file.originalname] = (versionByName[file.originalname] || 0) + 1;

      await Document.create(
        {
          ownerType: "prospect",
          ownerId: created.id,
          category: "Drawing",
          fileName: file.originalname,
          version: versionByName[file.originalname],
          document: file.buffer,
          documentContentType: file.mimetype,
          uploadedBy: user.id,
        },
        { transaction: t }
      );
    }

    await logActivity(
      {
        entityType: "prospect",
        entityId: created.id,
        action: ACTIVITY_ACTIONS.CREATED,
        details: [
          files.length ? `Prospect ${prospectCode} created with ${files.length} document(s)` : `Prospect ${prospectCode} created`,
          prospect.copiedFromProspectId ? "builder details copied from an existing prospect" : "",
        ].filter(Boolean).join("; "),
        metadata: { prospectCode, copiedFromProspectId: prospect.copiedFromProspectId, documents: files.length || null },
        userId: user?.id,
      },
      t
    );

    return created.id;
});

const isCodeCollision = (err) => err.name === "SequelizeUniqueConstraintError" &&
  Object.keys(err.fields || {}).some((k) => k.includes("prospectCode"));

exports.createProspect = async ({ prospect, project, files = [] }, user) => {
  const MAX_ATTEMPTS = 3;

  for (let attempt = 1; ; attempt++) {
    try {
      return await createInTransaction({ prospect, project, files }, user);
    } catch (err) {
      if (!isCodeCollision(err) || attempt === MAX_ATTEMPTS) throw err;
    }
  }
};

exports.getProspectById = async (id) =>
  withUnitSummaries(
    await Prospect.findByPk(id, {
      include: [
        { association: "creator", attributes: ["id", "name"] },
        ...prospectDetailIncludes(),
        {
          association: "documents",
          attributes: { exclude: ["document"] },
          include: [{ association: "tower", attributes: ["id", "towerName"], required: false }],
        },
      ],
    })
  );

exports.getDocumentsByOwner = (
  ownerId,
  ownerType,
  { limit, offset, isAll, searchTerm, towerId }
) => {
  const queryOptions = {
    where: {
      ownerType,
      ownerId,
    },
    attributes: {
      exclude: ["document"],
    },
    include: [
      {
        association: "uploader",
        attributes: ["id", "name"],
      },
      {
        association: "tower",
        attributes: ["id", "towerName"],
        required: false,
      },
    ],
    order: [["createdAt", "DESC"]],
    distinct: true,
  };

  if (towerId) {
    queryOptions.where.towerId = towerId;
  }

  if (searchTerm) {
    queryOptions.where[Op.or] = [
      { category: { [Op.like]: `%${searchTerm}%` } },
      { fileName: { [Op.like]: `%${searchTerm}%` } },
      { remarks: { [Op.like]: `%${searchTerm}%` } },
      
    ];
  }

  if (!isAll) {
    queryOptions.limit = limit;
    queryOptions.offset = offset;
  }

  return Document.findAndCountAll(queryOptions);
};

exports.uploadProspectDrawings = async (id, files, user, { towerId = null } = {}) =>
  sequelize.transaction(async (t) => {
    const prospect = await Prospect.findByPk(id, {
      attributes: ["id", "status", "convertedClientId"],
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
    if (!prospect) throw httpError(404, "Prospect not found.");
    if (prospect.status === "CONVERTED" || prospect.convertedClientId) {
      throw httpError(409, "A converted prospect is read-only. Its documents cannot be uploaded.");
    }

    let resolvedTower = null;
    if (towerId != null) {
      resolvedTower = await ProspectTower.findOne({
        where: { id: towerId },
        include: [
          {
            association: "prospectProject",
            attributes: ["id", "prospectId"],
            where: { prospectId: id },
            required: true,
          },
        ],
        attributes: ["id", "towerName", "prospectProjectId"],
        transaction: t,
      });
      if (!resolvedTower) {
        throw httpError(422, "Selected tower does not belong to this prospect.");
      }
    }

    const existingDocuments = await Document.findAll({
      where: { ownerType: "prospect", ownerId: id },
      attributes: ["fileName", "version"],
      transaction: t,
    });
    const latestVersionByName = new Map();
    for (const document of existingDocuments) {
      latestVersionByName.set(
        document.fileName,
        Math.max(latestVersionByName.get(document.fileName) || 0, document.version)
      );
    }

    const createdDocuments = [];
    for (const file of files) {
      const version = (latestVersionByName.get(file.originalname) || 0) + 1;
      latestVersionByName.set(file.originalname, version);

      const created = await Document.create(
        {
          ownerType: "prospect",
          ownerId: id,
          towerId: resolvedTower ? resolvedTower.id : null,
          category: "Drawing",
          fileName: file.originalname,
          version,
          document: file.buffer,
          documentContentType: file.mimetype,
          uploadedBy: user.id,
        },
        { transaction: t }
      );
      created.setDataValue(
        "tower",
        resolvedTower ? { id: resolvedTower.id, towerName: resolvedTower.towerName } : null
      );
      createdDocuments.push(created);
    }

    if (files.length) {
      prospect.status = "DRAWINGS_UPLODED";
      await prospect.save({ transaction: t });
    }

    await logActivity(
      {
        entityType: "prospect",
        entityId: id,
        action: ACTIVITY_ACTIONS.DOCUMENT_UPLOADED,
        details: `${files.length} drawing document(s) uploaded${resolvedTower ? ` for ${resolvedTower.towerName}` : ""}`,
        metadata: {
          towerId: resolvedTower?.id,
          towerName: resolvedTower?.towerName,
          fileNames: files.map((file) => file.originalname).slice(0, 20),
        },
        userId: user?.id,
      },
      t
    );

    return createdDocuments;
  });

exports.updateProspect = async (id, { prospect, project = {}, files = [] }, user) =>
  sequelize.transaction(async (t) => {
    const record = await Prospect.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!record) throw httpError(404, "Prospect not found");
    if (record.status === "CONVERTED" || record.convertedClientId) {
      throw httpError(409, "A converted prospect is read-only and cannot be edited");
    }

    const changes = [];

    await resolveMasterFields("Prospect", prospect, { transaction: t });
    record.set(prospect);
    changes.push(...(record.changed() || []));
    await record.save({ transaction: t });

    

    if (Object.keys(project).length) {
      const { towers = [], ...projectDetails } = project;
      const projectValues = pickFields(projectDetails, PROJECT_FIELDS);
      await resolveMasterFields("ProspectProject", projectValues, { transaction: t });
      let projectRecord = await ProspectProject.findOne({
        where: { prospectId: id },
        transaction: t,
        lock: t.LOCK.UPDATE,
      });

      if (!projectRecord && (
        towers.length ||
        Object.values(projectValues).some((value) => value !== null && value !== undefined)
      )) {
        const entityCode = await nextEntityCode(t);
        projectRecord = await ProspectProject.create(
          {
            ...projectValues,
            entityCode,
            towerCount: 0,
            prospectId: id,
          },
          { transaction: t }
        );
        changes.push("project added");
      } else if (projectRecord) {
        projectRecord.set(projectValues);
        const projectChanges = projectRecord.changed() || [];
        if (projectChanges.length) {
          changes.push(...projectChanges.map((field) => `project.${field}`));
          await projectRecord.save({ transaction: t });
        }
      }

      if (projectRecord && towers.length) {
        const towerCount = await upsertTowerDetails(projectRecord, towers, t);
        if (projectRecord.towerCount !== towerCount) {
          projectRecord.towerCount = towerCount;
          await projectRecord.save({ transaction: t, fields: ["towerCount"] });
        }
        changes.push("project towers and floors updated");
      }
    }

    if (files.length) {

      const versionByName = {};
      for (const file of files) {
        versionByName[file.originalname] = (versionByName[file.originalname] || 0) + 1;

        await Document.create(
          {
            ownerType: "prospect",
            ownerId: id,
            category: "Drawing",
            fileName: file.originalname,
            version: versionByName[file.originalname],   
            document: file.buffer,
            documentContentType: file.mimetype,
            uploadedBy: user.id,
          },
          { transaction: t }
        );
      }
    }

    const parts = [];
    if (changes.length) parts.push(`Updated: ${changes.join(", ")}`);
    if (files.length) parts.push(`${files.length} document(s) added`);

    if (parts.length) {
      await logActivity(
        {
          entityType: "prospect",
          entityId: id,
          action: ACTIVITY_ACTIONS.UPDATED,
          details: parts.join("; "),
          metadata: { changedFields: changes.length ? changes : null, documents: files.length || null },
          userId: user?.id,
        },
        t
      );
    }

    return id;
  });

exports.addTowersToProspectProject = async (projectId, towers, user = null) =>
  sequelize.transaction(async (t) => {
    const projectRecord = await ProspectProject.findByPk(projectId, {
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
    if (!projectRecord) throw httpError(404, "Prospect project not found.");

    const prospect = await Prospect.findByPk(projectRecord.prospectId, {
      attributes: ["id", "status", "convertedClientId"],
      transaction: t,
      lock: t.LOCK.UPDATE,
    });

    if (prospect?.status === "CONVERTED" || prospect?.convertedClientId) {
      throw httpError(409, "A converted prospect is read-only and cannot be edited.");
    }

    if (towers.some((tower) =>
      tower.id !== undefined ||
      (tower.floorRecords || []).some((floor) =>
        floor.id !== undefined ||
        (floor.units || []).some((unit) => unit.id !== undefined))
    )) {
      throw httpError(400, "Only new towers, floors and units can be added.");
    }

    const towerCount = await upsertTowerDetails(projectRecord, towers, t);
    projectRecord.towerCount = towerCount;
    await projectRecord.save({ transaction: t, fields: ["towerCount"] });

    const towerNames = towers.map((tower) => tower.towerName).filter(Boolean);
    await logActivity(
      {
        entityType: "prospect",
        entityId: projectRecord.prospectId,
        action: ACTIVITY_ACTIONS.TOWERS_ADDED,
        details: `${towers.length} tower(s) added${towerNames.length ? `: ${towerNames.join(", ")}` : ""}`,
        metadata: { prospectProjectId: projectRecord.id, towerNames, towerCount },
        userId: user?.id,
      },
      t
    );

    return ProspectTower.findAll({
      where: { prospectProjectId: projectRecord.id },
      include: [...masterIncludes("ProspectTower"), floorRecordsInclude()],
      order: [["id", "ASC"]],
      transaction: t,
    });
  });

exports.httpError = httpError;
exports.prospectDetailIncludes = prospectDetailIncludes;