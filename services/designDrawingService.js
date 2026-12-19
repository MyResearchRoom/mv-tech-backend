const { Op } = require("sequelize");
const {
  sequelize,
  Prospect,
  ProspectProject,
  Project,
  MasterDropdownValue,
  DesignDrawing,
  DesignDrawingRevision,
  DesignDrawingFile,
} = require("../models");
const { MASTER_TYPE_CODES, ACTIVITY_ACTIONS } = require("../utils/constants");
const { logActivity } = require("./activityLogService");

const httpError = (status, message) => Object.assign(new Error(message), { status });

const STAGE_LABELS = {
  APPROVAL: "Approval",
  GFC: "GFC",
  AS_BUILT: "As-built",
};

const DRAWING_INCLUDE = [
  {
    association: "revisions",
    include: [
      { association: "pdfFile", attributes: ["id", "fileName", "contentType", "fileSize"], required: false },
      { association: "dwgFile", attributes: ["id", "fileName", "contentType", "fileSize"], required: false },
      { association: "uploader", attributes: ["id", "name"], required: false },
      { association: "reviewer", attributes: ["id", "name"], required: false },
    ],
  },
];

const formatFileRef = (file) =>
  file
    ? {
        id: file.id,
        name: file.fileName,
        size: file.fileSize,
        mimeType: file.contentType,
      }
    : null;

const formatRevision = (rev) => ({
  id: rev.id,
  rev: rev.rev,
  stage: rev.stage,
  stageRevNo: rev.stageRevNo,
  revLabel: rev.revLabel,
  status: rev.status,
  title: rev.title,
  drawingNo: rev.drawingNo,
  note: rev.note || "",
  statusRemarks: rev.statusRemarks || "",
  pdf: formatFileRef(rev.pdfFile),
  dwg: formatFileRef(rev.dwgFile),
  uploadedBy: rev.uploader?.name || "System",
  uploadedById: rev.uploadedBy || null,
  uploadedAt: rev.uploadedAt,
  decidedBy: rev.reviewer?.name || null,
  decidedById: rev.reviewedBy || null,
  decidedAt: rev.reviewedAt || null,
  reviewedBy: rev.reviewer?.name || null,
  reviewedAt: rev.reviewedAt || null,
});

const formatDrawing = (drawing) => {
  const revisions = [...(drawing.revisions || [])]
    .sort((a, b) => a.rev - b.rev)
    .map(formatRevision);

  const approvedRev =
    revisions.find((r) => r.id === drawing.currentApprovedRevisionId) || null;

  return {
    id: drawing.id,
    companyId: drawing.companyId,
    prospectId: drawing.prospectId,
    projectId: drawing.projectId,
    towerId: drawing.towerId,
    tower: drawing.tower,
    drawingTypeId: drawing.drawingTypeId,
    drawingType: drawing.drawingType,
    levelTypeId: drawing.levelTypeId,
    levelType: drawing.levelType,
    drawingNo: drawing.drawingNo,
    currentStage: drawing.currentStage,
    currentApprovedRevisionId: drawing.currentApprovedRevisionId || null,
    currentApprovedRevision: approvedRev,
    createdAt: drawing.createdAt,
    updatedAt: drawing.updatedAt,
    revisions,
  };
};

const formatProspectWorkspace = (prospect, drawingCount = 0) => {
  const entities = Array.isArray(prospect.project) ? prospect.project : prospect.project ? [prospect.project] : [];
  const activeEntities = entities.filter((e) => e.status !== "INACTIVE");
  const sourceEntities = activeEntities.length ? activeEntities : entities;
  const primaryEntity = sourceEntities[0] || null;

  const towerRecords = [];
  const seenTowers = new Set();
  for (const entity of sourceEntities) {
    for (const tower of entity.towers || []) {
      const key = String(tower.towerName || "").trim().toLowerCase();
      if (!key || seenTowers.has(key)) continue;
      seenTowers.add(key);
      towerRecords.push({ id: tower.id, towerName: tower.towerName });
    }
  }
  towerRecords.sort((a, b) => String(a.towerName).localeCompare(String(b.towerName), undefined, { numeric: true }));

  return {
    prospectId: prospect.id,
    id: prospect.prospectCode,
    prospectCode: prospect.prospectCode,
    name: prospect.builderProjectName || primaryEntity?.projectName || prospect.companyName,
    clientName: primaryEntity?.convertedClient?.name || prospect.companyName,
    status: prospect.status,
    createdAt: prospect.createdAt,
    towers: towerRecords.map((t) => t.towerName),
    towerRecords,
    drawingCount,
  };
};

const assertCompanyAccess = (recordCompanyId, requestedCompanyId, label = "Record") => {
  if (requestedCompanyId && recordCompanyId && Number(recordCompanyId) !== Number(requestedCompanyId)) {
    throw httpError(404, `${label} not found in the active company.`);
  }
};

const resolveMasterOption = async ({ id, name, typeCode, label, transaction }) => {
  if (id) {
    const row = await MasterDropdownValue.findOne({ where: { id, typeCode }, transaction });
    if (!row) throw httpError(422, `Selected ${label} was not found.`);
    return row;
  }
  const cleanName = String(name || "").trim();
  if (!cleanName) throw httpError(422, `${label} is required.`);
  const row = await MasterDropdownValue.findOne({
    where: { typeCode, name: cleanName },
    transaction,
  });
  if (!row) throw httpError(422, `${label} "${cleanName}" does not exist in Master Dropdown.`);
  return row;
};

const logDrawingActivity = async (drawing, action, details, metadata, userId, transaction) => {
  const entityType = drawing.projectId ? "project" : "prospect";
  const entityId = drawing.projectId || drawing.prospectId;
  await logActivity(
    {
      entityType,
      entityId,
      action,
      details,
      metadata: {
        drawingId: drawing.id,
        drawingNo: drawing.drawingNo,
        prospectId: drawing.prospectId,
        projectId: drawing.projectId || undefined,
        towerId: drawing.towerId || undefined,
        tower: drawing.tower,
        ...metadata,
      },
      userId,
    },
    transaction
  );
};

const loadDrawingById = async (drawingId, companyId, transaction = undefined) => {
  const drawing = await DesignDrawing.findByPk(drawingId, {
    include: DRAWING_INCLUDE,
    order: [[{ model: DesignDrawingRevision, as: "revisions" }, "rev", "ASC"]],
    transaction,
  });
  if (!drawing) throw httpError(404, "Drawing not found.");
  assertCompanyAccess(drawing.companyId, companyId, "Drawing");
  return drawing;
};

const nextRevisionSpec = (drawing, latest) => {
  if (drawing.currentStage === "AS_BUILT") {
    throw httpError(409, "As-built drawings are final and cannot be revised.");
  }

  if (drawing.currentStage === "APPROVAL") {
    if (!["SENT", "REJECTED"].includes(latest.status)) {
      throw httpError(409, `Cannot create a revision from status ${latest.status}.`);
    }
    const nextStageRevNo = latest.stageRevNo + 1;
    return {
      stage: "APPROVAL",
      stageRevNo: nextStageRevNo,
      revLabel: `R${nextStageRevNo}`,
      supersedeLatest: latest.status === "SENT",
    };
  }

  if (drawing.currentStage === "GFC") {
    // Entering GFC revisions for the first time after an approved Rn -> GFC-R1
    if (latest.stage === "APPROVAL" && latest.status === "APPROVED") {
      return {
        stage: "GFC",
        stageRevNo: 1,
        revLabel: "GFC-R1",
        supersedeLatest: false,
      };
    }
    if (latest.stage === "GFC" && ["SENT", "REJECTED"].includes(latest.status)) {
      const nextStageRevNo = latest.stageRevNo + 1;
      return {
        stage: "GFC",
        stageRevNo: nextStageRevNo,
        revLabel: `GFC-R${nextStageRevNo}`,
        supersedeLatest: latest.status === "SENT",
      };
    }
  }

  throw httpError(409, `Cannot create a revision in stage ${drawing.currentStage} with status ${latest.status}.`);
};

/* ---------------- public service methods ---------------- */

exports.getMeta = async () => {
  const [typeRows, levelRows] = await Promise.all([
    MasterDropdownValue.findAll({
      where: { typeCode: MASTER_TYPE_CODES.DRAWING_TYPE },
      attributes: ["id", "name"],
      order: [["name", "ASC"]],
    }),
    MasterDropdownValue.findAll({
      where: { typeCode: MASTER_TYPE_CODES.DRAWING_LEVEL_TYPE },
      attributes: ["id", "name"],
      order: [["name", "ASC"]],
    }),
  ]);

  return {
    drawingTypes: typeRows.map((row) => ({ id: row.id, name: row.name })),
    levelTypes: levelRows.map((row) => ({ id: row.id, name: row.name })),
  };
};

exports.listProjects = async ({ companyId, searchTerm = "", page = 1, limit = 10, isAll = false }) => {
  const prospects = await Prospect.findAll({
    where: { companyId: Number(companyId) },
    attributes: ["id", "prospectCode", "companyId", "companyName", "builderProjectName", "status", "createdAt"],
    include: [
      {
        association: "project",
        attributes: ["id", "projectName", "status"],
        required: false,
        include: [
          { association: "convertedClient", attributes: ["id", "name"], required: false },
          { association: "towers", attributes: ["id", "towerName"], required: false },
        ],
      },
    ],
    order: [["createdAt", "DESC"], ["id", "DESC"]],
  });

  const countRows = await DesignDrawing.findAll({
    where: { companyId: Number(companyId) },
    attributes: [
      "prospectId",
      [sequelize.fn("COUNT", sequelize.col("id")), "drawingCount"],
    ],
    group: ["prospectId"],
    raw: true,
  });

  const countByProspect = new Map();
  let totalDrawings = 0;
  for (const row of countRows) {
    const cnt = Number(row.drawingCount) || 0;
    countByProspect.set(Number(row.prospectId), cnt);
    totalDrawings += cnt;
  }

  let workspaces = prospects.map((p) => formatProspectWorkspace(p, countByProspect.get(p.id) || 0));

  const q = String(searchTerm || "").trim().toLowerCase();
  if (q) {
    workspaces = workspaces.filter(
      (w) =>
        String(w.id || "").toLowerCase().includes(q) ||
        String(w.name || "").toLowerCase().includes(q) ||
        String(w.clientName || "").toLowerCase().includes(q) ||
        w.towers.some((t) => String(t).toLowerCase().includes(q))
    );
  }

  const totalRecords = workspaces.length;
  const effectivePage = isAll ? 1 : page;
  const totalPages = isAll ? (totalRecords > 0 ? 1 : 0) : Math.ceil(totalRecords / limit);
  const rows = isAll ? workspaces : workspaces.slice((effectivePage - 1) * limit, effectivePage * limit);

  return {
    rows,
    totalDrawings,
    pagination: {
      totalRecords,
      totalPages,
      currentPage: effectivePage,
      itemsPerPage: isAll ? totalRecords : limit,
      isAll,
    },
  };
};

exports.getProjectDrawings = async ({ prospectId, companyId }) => {
  const prospect = await Prospect.findByPk(prospectId, {
    attributes: ["id", "prospectCode", "companyId", "companyName", "builderProjectName", "status", "createdAt"],
    include: [
      {
        association: "project",
        attributes: ["id", "projectName", "status"],
        required: false,
        include: [
          { association: "convertedClient", attributes: ["id", "name"], required: false },
          { association: "towers", attributes: ["id", "towerName"], required: false },
        ],
      },
    ],
  });
  if (!prospect) throw httpError(404, "Project / prospect not found.");
  assertCompanyAccess(prospect.companyId, companyId, "Prospect");

  const drawings = await DesignDrawing.findAll({
    where: { prospectId: prospect.id },
    include: DRAWING_INCLUDE,
    order: [
      ["createdAt", "DESC"],
      ["id", "DESC"],
      [{ model: DesignDrawingRevision, as: "revisions" }, "rev", "ASC"],
    ],
  });

  const formattedDrawings = drawings.map(formatDrawing);
  const summary = {
    total: formattedDrawings.length,
    sent: 0,
    approved: 0,
    rejected: 0,
    byStage: { APPROVAL: 0, GFC: 0, AS_BUILT: 0 },
  };
  for (const d of formattedDrawings) {
    if (summary.byStage[d.currentStage] !== undefined) {
      summary.byStage[d.currentStage] += 1;
    }
    const latest = d.revisions[d.revisions.length - 1];
    if (!latest) continue;
    if (latest.status === "SENT") summary.sent += 1;
    else if (latest.status === "APPROVED") summary.approved += 1;
    else if (latest.status === "REJECTED") summary.rejected += 1;
  }

  return {
    project: formatProspectWorkspace(prospect, formattedDrawings.length),
    drawings: formattedDrawings,
    summary,
  };
};

exports.getDrawingById = async ({ drawingId, companyId }) => {
  const drawing = await loadDrawingById(drawingId, companyId);
  return formatDrawing(drawing);
};

exports.createBatch = async ({
  companyId,
  prospectId,
  towerId,
  tower,
  drawingTypeId,
  drawingType,
  changeNotes,
  entries,
  files = [],
  userId,
}) => {
  const parsedEntries = typeof entries === "string" ? JSON.parse(entries) : entries;
  if (!Array.isArray(parsedEntries) || !parsedEntries.length) {
    throw httpError(400, "Add at least one drawing.");
  }

  const filesByField = new Map(files.map((f) => [f.fieldname, f]));

  const createdIds = await sequelize.transaction(async (transaction) => {
    const prospect = await Prospect.findByPk(prospectId, {
      attributes: ["id", "prospectCode", "companyId"],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!prospect) throw httpError(404, "Prospect not found.");
    assertCompanyAccess(prospect.companyId, companyId, "Prospect");

    const effectiveCompanyId = prospect.companyId || companyId || null;

    const prospectProjects = await ProspectProject.findAll({
      where: { prospectId: prospect.id },
      attributes: ["id", "status"],
      include: [{ association: "towers", attributes: ["id", "towerName"] }],
      transaction,
    });
    const activeProjects = prospectProjects.filter((p) => p.status !== "INACTIVE");
    const allTowers = (activeProjects.length ? activeProjects : prospectProjects).flatMap(
      (p) => p.towers || []
    );

    let resolvedTower = null;
    if (towerId) {
      resolvedTower = allTowers.find((t) => Number(t.id) === Number(towerId)) || null;
      if (!resolvedTower) throw httpError(422, "Selected tower does not belong to this project.");
    } else if (tower) {
      const cleanTower = String(tower).trim().toLowerCase();
      resolvedTower =
        allTowers.find((t) => String(t.towerName || "").trim().toLowerCase() === cleanTower) || null;
      if (!resolvedTower && allTowers.length > 0) {
        throw httpError(422, `Tower "${tower}" does not belong to this project.`);
      }
    } else if (allTowers.length === 1) {
      resolvedTower = allTowers[0];
    } else if (allTowers.length > 1) {
      throw httpError(422, "Select the tower.");
    }

    const towerName = resolvedTower ? resolvedTower.towerName : String(tower || "All towers").trim() || "All towers";

    let resolvedProjectId = null;
    if (resolvedTower) {
      const convertedProject = await Project.findOne({
        where: { sourceTowerId: resolvedTower.id },
        attributes: ["id"],
        transaction,
      });
      if (convertedProject) resolvedProjectId = convertedProject.id;
    }

    const typeMaster = await resolveMasterOption({
      id: drawingTypeId,
      name: drawingType,
      typeCode: MASTER_TYPE_CODES.DRAWING_TYPE,
      label: "Drawing type",
      transaction,
    });

    const existingNumbers = await DesignDrawing.findAll({
      where: effectiveCompanyId ? { companyId: effectiveCompanyId } : { prospectId: prospect.id },
      attributes: ["drawingNo"],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    const usedNumbers = new Set(existingNumbers.map((d) => String(d.drawingNo || "").trim().toLowerCase()));

    const prefix = `${String(prospect.prospectCode || `PROS-${prospect.id}`).replace(/^PROS-/, "")}-DRG-`;
    let seq = await DesignDrawing.count({ where: { prospectId: prospect.id }, transaction });
    const nextAutoNo = () => {
      let candidate;
      do {
        seq += 1;
        candidate = `${prefix}${String(seq).padStart(3, "0")}`;
      } while (usedNumbers.has(candidate.toLowerCase()));
      usedNumbers.add(candidate.toLowerCase());
      return candidate;
    };

    const now = new Date();
    const ids = [];

    for (let i = 0; i < parsedEntries.length; i += 1) {
      const entry = parsedEntries[i] || {};
      const pdfFile = filesByField.get(`pdf_${i}`);
      if (!pdfFile) {
        throw httpError(400, `Upload the PDF for drawing #${i + 1}.`);
      }
      const dwgFile = filesByField.get(`dwg_${i}`) || null;

      const levelMaster = await resolveMasterOption({
        id: entry.levelTypeId,
        name: entry.levelType,
        typeCode: MASTER_TYPE_CODES.DRAWING_LEVEL_TYPE,
        label: `Level type (drawing #${i + 1})`,
        transaction,
      });

      let finalNo = String(entry.drawingNo || "").trim().toUpperCase();
      if (finalNo) {
        if (finalNo.length > 100) {
          throw httpError(422, `Drawing no. for drawing #${i + 1} must be 100 characters or fewer.`);
        }
        if (usedNumbers.has(finalNo.toLowerCase())) {
          throw httpError(409, `Drawing no. "${finalNo}" is already used.`);
        }
        usedNumbers.add(finalNo.toLowerCase());
      } else {
        finalNo = nextAutoNo();
      }

      const finalTitle =
        String(entry.title || "").trim().slice(0, 255) || `${typeMaster.name} – ${levelMaster.name}`.slice(0, 255);

      const savedPdf = await DesignDrawingFile.create(
        {
          companyId: effectiveCompanyId,
          kind: "PDF",
          fileName: pdfFile.originalname,
          contentType: pdfFile.mimetype || "application/pdf",
          fileSize: pdfFile.size,
          fileData: pdfFile.buffer,
          uploadedBy: userId,
        },
        { transaction }
      );

      let savedDwg = null;
      if (dwgFile) {
        savedDwg = await DesignDrawingFile.create(
          {
            companyId: effectiveCompanyId,
            kind: "DWG",
            fileName: dwgFile.originalname,
            contentType: dwgFile.mimetype || "application/acad",
            fileSize: dwgFile.size,
            fileData: dwgFile.buffer,
            uploadedBy: userId,
          },
          { transaction }
        );
      }

      const drawing = await DesignDrawing.create(
        {
          companyId: effectiveCompanyId,
          prospectId: prospect.id,
          projectId: resolvedProjectId,
          towerId: resolvedTower ? resolvedTower.id : null,
          tower: towerName,
          drawingTypeId: typeMaster.id,
          drawingType: typeMaster.name,
          levelTypeId: levelMaster.id,
          levelType: levelMaster.name,
          drawingNo: finalNo,
          currentStage: "APPROVAL",
          currentApprovedRevisionId: null,
          createdBy: userId,
        },
        { transaction }
      );

      await DesignDrawingRevision.create(
        {
          drawingId: drawing.id,
          rev: 1,
          stage: "APPROVAL",
          stageRevNo: 1,
          revLabel: "R1",
          status: "SENT",
          title: finalTitle,
          drawingNo: finalNo,
          note: changeNotes ? String(changeNotes).trim() || null : null,
          statusRemarks: null,
          pdfFileId: savedPdf.id,
          dwgFileId: savedDwg ? savedDwg.id : null,
          uploadedBy: userId,
          uploadedAt: now,
        },
        { transaction }
      );

      await logDrawingActivity(
        drawing,
        ACTIVITY_ACTIONS.DRAWING_UPLOADED,
        `Drawing ${finalNo} R1 (${typeMaster.name} – ${levelMaster.name}) uploaded and sent to client`,
        { rev: 1, revLabel: "R1", stage: "APPROVAL", drawingType: typeMaster.name, levelType: levelMaster.name },
        userId,
        transaction
      );

      ids.push(drawing.id);
    }

    return ids;
  });

  const created = await DesignDrawing.findAll({
    where: { id: { [Op.in]: createdIds } },
    include: DRAWING_INCLUDE,
    order: [
      ["id", "DESC"],
      [{ model: DesignDrawingRevision, as: "revisions" }, "rev", "ASC"],
    ],
  });

  return created.map(formatDrawing);
};

exports.reviseDrawing = async ({
  drawingId,
  companyId,
  title,
  changeNotes,
  keepDwg,
  pdfFile,
  dwgFile,
  userId,
}) => {
  if (!pdfFile) throw httpError(400, "Upload the new PDF.");

  await sequelize.transaction(async (transaction) => {
    const drawing = await DesignDrawing.findByPk(drawingId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!drawing) throw httpError(404, "Drawing not found.");
    assertCompanyAccess(drawing.companyId, companyId, "Drawing");

    const revisions = await DesignDrawingRevision.findAll({
      where: { drawingId: drawing.id },
      order: [["rev", "ASC"]],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!revisions.length) throw httpError(409, "Drawing has no initial revision.");

    const latest = revisions[revisions.length - 1];
    const spec = nextRevisionSpec(drawing, latest);

    if (spec.supersedeLatest) {
      await latest.update({ status: "SUPERSEDED" }, { transaction });
    }

    const savedPdf = await DesignDrawingFile.create(
      {
        companyId: drawing.companyId,
        kind: "PDF",
        fileName: pdfFile.originalname,
        contentType: pdfFile.mimetype || "application/pdf",
        fileSize: pdfFile.size,
        fileData: pdfFile.buffer,
        uploadedBy: userId,
      },
      { transaction }
    );

    let dwgFileId = null;
    if (dwgFile) {
      const savedDwg = await DesignDrawingFile.create(
        {
          companyId: drawing.companyId,
          kind: "DWG",
          fileName: dwgFile.originalname,
          contentType: dwgFile.mimetype || "application/acad",
          fileSize: dwgFile.size,
          fileData: dwgFile.buffer,
          uploadedBy: userId,
        },
        { transaction }
      );
      dwgFileId = savedDwg.id;
    } else if (keepDwg === true || keepDwg === "true") {
      dwgFileId = latest.dwgFileId || null;
    }

    const nextSeq = latest.rev + 1;
    await DesignDrawingRevision.create(
      {
        drawingId: drawing.id,
        rev: nextSeq,
        stage: spec.stage,
        stageRevNo: spec.stageRevNo,
        revLabel: spec.revLabel,
        status: "SENT",
        title: String(title).trim(),
        drawingNo: drawing.drawingNo,
        note: String(changeNotes).trim(),
        statusRemarks: null,
        pdfFileId: savedPdf.id,
        dwgFileId,
        uploadedBy: userId,
        uploadedAt: new Date(),
      },
      { transaction }
    );

    await logDrawingActivity(
      drawing,
      ACTIVITY_ACTIONS.DRAWING_REVISED,
      `Drawing ${drawing.drawingNo} ${spec.revLabel} (${STAGE_LABELS[spec.stage]}) sent to client`,
      { rev: nextSeq, revLabel: spec.revLabel, stage: spec.stage },
      userId,
      transaction
    );
  });

  return formatDrawing(await loadDrawingById(drawingId, companyId));
};

exports.approveDrawing = async ({ drawingId, companyId, revisionId, remarks = "", userId }) => {
  await sequelize.transaction(async (transaction) => {
    const drawing = await DesignDrawing.findByPk(drawingId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!drawing) throw httpError(404, "Drawing not found.");
    assertCompanyAccess(drawing.companyId, companyId, "Drawing");

    if (drawing.currentStage === "AS_BUILT") {
      throw httpError(409, "This drawing has reached As-built and is final.");
    }

    const latest = await DesignDrawingRevision.findOne({
      where: { drawingId: drawing.id },
      order: [["rev", "DESC"]],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!latest) throw httpError(404, "Drawing revision not found.");
    if (revisionId && Number(revisionId) !== latest.id) {
      throw httpError(409, "Only the latest revision can be approved.");
    }
    if (latest.status !== "SENT") {
      throw httpError(409, "Only a revision sent to client can be marked approved.");
    }

    const nextStage = latest.stage === "APPROVAL" ? "GFC" : "AS_BUILT";
    const now = new Date();

    await latest.update(
      {
        status: "APPROVED",
        statusRemarks: remarks ? String(remarks).trim() : null,
        reviewedBy: userId,
        reviewedAt: now,
      },
      { transaction }
    );

    await drawing.update(
      {
        currentStage: nextStage,
        currentApprovedRevisionId: latest.id,
      },
      { transaction }
    );

    await logDrawingActivity(
      drawing,
      ACTIVITY_ACTIONS.DRAWING_APPROVED,
      `Drawing ${drawing.drawingNo} ${latest.revLabel} approved — drawing moved to ${STAGE_LABELS[nextStage]}`,
      { rev: latest.rev, revLabel: latest.revLabel, stageAfter: nextStage },
      userId,
      transaction
    );
  });

  return formatDrawing(await loadDrawingById(drawingId, companyId));
};

exports.rejectDrawing = async ({ drawingId, companyId, revisionId, reason, userId }) => {
  await sequelize.transaction(async (transaction) => {
    const drawing = await DesignDrawing.findByPk(drawingId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!drawing) throw httpError(404, "Drawing not found.");
    assertCompanyAccess(drawing.companyId, companyId, "Drawing");

    if (drawing.currentStage === "AS_BUILT") {
      throw httpError(409, "This drawing has reached As-built and is final.");
    }

    const latest = await DesignDrawingRevision.findOne({
      where: { drawingId: drawing.id },
      order: [["rev", "DESC"]],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!latest) throw httpError(404, "Drawing revision not found.");
    if (revisionId && Number(revisionId) !== latest.id) {
      throw httpError(409, "Only the latest revision can be rejected.");
    }
    if (latest.status !== "SENT") {
      throw httpError(409, "Only a revision sent to client can be marked rejected.");
    }

    await latest.update(
      {
        status: "REJECTED",
        statusRemarks: String(reason).trim(),
        reviewedBy: userId,
        reviewedAt: new Date(),
      },
      { transaction }
    );

    await logDrawingActivity(
      drawing,
      ACTIVITY_ACTIONS.DRAWING_REJECTED,
      `Drawing ${drawing.drawingNo} ${latest.revLabel} rejected`,
      { rev: latest.rev, revLabel: latest.revLabel, stage: latest.stage, reason: String(reason).trim() },
      userId,
      transaction
    );
  });

  return formatDrawing(await loadDrawingById(drawingId, companyId));
};

exports.getFile = async ({ fileId, companyId }) => {
  const file = await DesignDrawingFile.unscoped().findByPk(fileId, {
    attributes: ["id", "companyId", "kind", "fileName", "contentType", "fileSize", "fileData"],
  });
  if (!file) throw httpError(404, "Drawing file not found.");
  assertCompanyAccess(file.companyId, companyId, "Drawing file");
  return file;
};
