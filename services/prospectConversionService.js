const {
  sequelize, Prospect, ProspectProject, ProspectTower, Quotation, Client, Project,
} = require("../models");
const { httpError } = require("./prospectTowerService");
const { logActivity } = require("./activityLogService");
const { ACTIVITY_ACTIONS } = require("../utils/constants");

// Prospect conversion
//   legal entity (prospect_projects)                  -> one CLIENT (all its details copied)
//   tower with an ACCEPTED quotation (prospect_towers) -> one PROJECT of that client
// Towers without an accepted quotation are not converted (listed as skipped), and a legal
// entity with no such tower doesn't become a client.
//
// Conversion can run again: towers that are already projects are left alone (listed as
// converted), and a legal entity that is already a client gets the new projects under that
// same client. The prospect becomes PARTIALLY_CONVERTED while some towers are still not
// projects (they stay editable), and CONVERTED (read-only) once every tower is a project.
//
// Project values:
//   code           PRJ-<year>-<n>                     name        "<legal entity> - <tower>"
//   clientId       the client of its legal entity     location    legal entity location (or city)
//   projectType    legal entity project type          status      MOBILISATION (first execution stage)
//   startDate      conversion date                    dueDate     startDate + quotation delivery period
//   projectManager legal entity contact person        contractValue  accepted quotation grandTotal
//   description    accepted quotation title           floors      tower floors

const pad2 = (n) => String(n).padStart(2, "0");
const toDateOnly = (date) => `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;

// 31 Jan + 1 month = 28/29 Feb (the day is kept inside the target month)
const addMonths = (date, months) => {
  const result = new Date(date.getFullYear(), date.getMonth() + months, 1);
  const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(date.getDate(), lastDay));
  return result;
};

// startDate + delivery period; null when the quotation has no delivery period
const dueDateFor = (startDate, value, unit) => {
  const amount = Number(value);
  if (!Number.isInteger(amount) || amount <= 0 || !unit) return null;
  const date = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
  switch (unit) {
    case "DAYS": date.setDate(date.getDate() + amount); return toDateOnly(date);
    case "WEEKS": date.setDate(date.getDate() + amount * 7); return toDateOnly(date);
    case "MONTHS": return toDateOnly(addMonths(date, amount));
    case "YEARS": return toDateOnly(addMonths(date, amount * 12));
    default: return null;
  }
};

const QUOTATION_ATTRIBUTES = [
  "id", "towerId", "quotationCode", "quotationNo", "revision", "status", "title", "grandTotal",
  "deliveryPeriodValue", "deliveryPeriodUnit", "acceptedAt",
];

// The accepted quotation of each tower (highest revision), and the latest quotation
// of each tower (to say why a tower is skipped).
const loadTowerQuotations = async (prospectId, transaction) => {
  const quotations = await Quotation.findAll({
    where: { prospectId },
    attributes: QUOTATION_ATTRIBUTES,
    order: [["id", "DESC"]],
    transaction,
  });
  const accepted = new Map();
  const latest = new Map();
  for (const quotation of quotations) {
    if (!latest.has(quotation.towerId)) latest.set(quotation.towerId, quotation);
    if (quotation.status !== "ACCEPTED") continue;
    const current = accepted.get(quotation.towerId);
    if (!current || quotation.revision > current.revision) accepted.set(quotation.towerId, quotation);
  }
  return { accepted, latest };
};

const textOrNull = (value) => (value === undefined || value === null || String(value).trim() === "" ? null : value);

// What conversion creates for this prospect (nothing is saved here).
const buildPlan = async (prospectId, { transaction, lock = false } = {}) => {
  const prospect = await Prospect.findByPk(prospectId, {
    attributes: [
      "id", "prospectCode", "companyId", "status", "companyName", "builderProjectName",
      "contactPerson", "mobile", "email", "convertedAt",
    ],
    transaction,
    ...(lock ? { lock: transaction.LOCK.UPDATE } : {}),
  });
  if (!prospect) throw httpError(404, "Prospect not found.");

  const entities = await ProspectProject.findAll({
    where: { prospectId },
    include: [
      // the client this legal entity already became (an earlier conversion)
      { association: "convertedClient", attributes: ["id", "clientCode", "name"], required: false },
      {
        model: ProspectTower,
        as: "towers",
        attributes: ["id", "towerName", "floors"],
        include: [{ association: "convertedProject", attributes: ["id", "code", "name"], required: false }],
      },
    ],
    order: [["id", "ASC"], [{ model: ProspectTower, as: "towers" }, "id", "ASC"]],
    transaction,
  });
  const { accepted, latest } = await loadTowerQuotations(prospectId, transaction);

  const startDate = new Date();
  const clients = [];
  const skippedTowers = [];
  const convertedTowers = [];

  for (const entity of entities) {
    const entityName = entity.projectName || prospect.builderProjectName || prospect.companyName;
    const existingClient = entity.convertedClient || null;
    const projects = [];

    for (const tower of entity.towers || []) {
      if (tower.convertedProject) {
        convertedTowers.push({
          prospectProjectId: entity.id,
          legalEntity: entityName,
          towerId: tower.id,
          towerName: tower.towerName,
          projectId: tower.convertedProject.id,
          projectCode: tower.convertedProject.code,
          clientId: existingClient?.id ?? null,
          clientCode: existingClient?.clientCode ?? null,
        });
        continue;
      }

      const quotation = accepted.get(tower.id);
      if (!quotation) {
        const last = latest.get(tower.id);
        skippedTowers.push({
          prospectProjectId: entity.id,
          legalEntity: entityName,
          towerId: tower.id,
          towerName: tower.towerName,
          reason: last
            ? `No accepted quotation (latest ${last.quotationCode} is ${last.status}).`
            : "No quotation yet.",
        });
        continue;
      }

      projects.push({
        tower,
        quotation,
        values: {
          name: `${entityName} - ${tower.towerName}`.slice(0, 320),
          location: textOrNull(entity.projectLocation) || textOrNull(entity.city),
          projectType: textOrNull(entity.projectType),
          status: "MOBILISATION",
          startDate: toDateOnly(startDate),
          dueDate: dueDateFor(startDate, quotation.deliveryPeriodValue, quotation.deliveryPeriodUnit),
          projectManager: textOrNull(entity.contactPerson),
          contractValue: quotation.grandTotal,
          description: textOrNull(quotation.title),
          floors: tower.floors ?? null,
          sourceProspectId: prospect.id,
          sourceProspectProjectId: entity.id,
          sourceTowerId: tower.id,
          sourceQuotationId: quotation.id,
        },
      });
    }

    if (!projects.length) continue;

    clients.push({
      entity,
      projects,
      existingClient,
      values: {
        name: String(entityName).slice(0, 200),
        entityCode: textOrNull(entity.entityCode),
        clientTypeId: entity.projectTypeId ?? null,
        clientType: textOrNull(entity.projectType),
        // the legal entity's own contact details; the prospect's when it has none
        contactPerson: textOrNull(entity.contactPerson) || textOrNull(prospect.contactPerson),
        mobile: textOrNull(entity.mobile) || textOrNull(prospect.mobile),
        email: textOrNull(entity.email) || textOrNull(prospect.email),
        website: textOrNull(entity.website),
        gstin: textOrNull(entity.gstin),
        pan: textOrNull(entity.pan),
        location: textOrNull(entity.projectLocation),
        city: textOrNull(entity.city),
        state: textOrNull(entity.state),
        pinCode: textOrNull(entity.pincode),
        fireAuthority: textOrNull(entity.fireAuthority),
        fireRequirements: textOrNull(entity.fireRequirements),
        description: textOrNull(entity.projectDescription),
        status: "ACTIVE",
        sourceProspectId: prospect.id,
        sourceProspectProjectId: entity.id,
      },
    });
  }

  return { prospect, clients, skippedTowers, convertedTowers, startDate: toDateOnly(startDate) };
};

const pendingTowerCountOf = (clients) => clients.reduce((sum, client) => sum + client.projects.length, 0);

// Status once this plan is converted: CONVERTED only when no tower is left out.
const statusAfterConversion = (skippedTowers) => (skippedTowers.length ? "PARTIALLY_CONVERTED" : "CONVERTED");

const planSummary = ({ prospect, clients, skippedTowers, convertedTowers, startDate }) => ({
  prospectId: prospect.id,
  prospectCode: prospect.prospectCode,
  status: prospect.status,
  isConverted: prospect.status === "CONVERTED",
  isPartiallyConverted: prospect.status === "PARTIALLY_CONVERTED",
  // towers that would become projects now (accepted quotation, not a project yet)
  pendingTowerCount: pendingTowerCountOf(clients),
  canConvert: pendingTowerCountOf(clients) > 0,
  startDate,
  clients: clients.map(({ values, projects, existingClient }) => ({
    prospectProjectId: values.sourceProspectProjectId,
    // set when the legal entity is already a client: the projects are added to it
    existingClientId: existingClient?.id ?? null,
    existingClientCode: existingClient?.clientCode ?? null,
    name: existingClient?.name || values.name,
    clientType: values.clientType,
    contactPerson: values.contactPerson,
    mobile: values.mobile,
    email: values.email,
    gstin: values.gstin,
    projects: projects.map(({ tower, quotation, values: project }) => ({
      towerId: tower.id,
      towerName: tower.towerName,
      name: project.name,
      quotationId: quotation.id,
      quotationCode: quotation.quotationCode,
      contractValue: Number(project.contractValue),
      startDate: project.startDate,
      dueDate: project.dueDate,
      deliveryPeriod: quotation.deliveryPeriodValue && quotation.deliveryPeriodUnit
        ? `${quotation.deliveryPeriodValue} ${String(quotation.deliveryPeriodUnit).toLowerCase()}`
        : null,
      projectManager: project.projectManager,
      floors: project.floors,
    })),
  })),
  skippedTowers,
  convertedTowers,
});

// "PRJ-2026-" -> the highest number used so far (0 when none)
const lastCodeNumber = async (table, column, prefix, transaction) => {
  const [rows] = await sequelize.query(
    `SELECT MAX(CAST(SUBSTRING(\`${column}\`, :start) AS UNSIGNED)) AS n
       FROM \`${table}\` WHERE \`${column}\` LIKE :pattern`,
    { replacements: { start: prefix.length + 1, pattern: `${prefix}%` }, transaction }
  );
  return Number(rows[0]?.n) || 0;
};

exports.getConversionPreview = async (prospectId) => planSummary(await buildPlan(prospectId));

exports.convertProspect = (prospectId, user) =>
  sequelize.transaction(async (transaction) => {
    const plan = await buildPlan(prospectId, { transaction, lock: true });
    const { prospect, clients, skippedTowers, convertedTowers } = plan;

    if (!clients.length) {
      if (convertedTowers.length && !skippedTowers.length) {
        throw httpError(409, `${prospect.prospectCode} is already converted: every tower is a project.`);
      }
      if (convertedTowers.length) {
        throw httpError(
          409,
          "Every tower with an accepted quotation is already a project. Accept a quotation of a remaining tower to convert it."
        );
      }
      throw httpError(400, "No tower has an accepted quotation. Accept at least one tower's quotation before converting.");
    }

    const year = new Date().getFullYear();
    const clientPrefix = `CLT-${year}-`;
    const projectPrefix = `PRJ-${year}-`;
    let clientNo = await lastCodeNumber("clients", "clientCode", clientPrefix, transaction);
    let projectNo = await lastCodeNumber("projects", "code", projectPrefix, transaction);

    const created = [];
    for (const { values, projects, existingClient } of clients) {
      // A legal entity converted earlier keeps its client: the new projects go under it.
      let client;
      if (existingClient) {
        client = await Client.findByPk(existingClient.id, { transaction, lock: transaction.LOCK.UPDATE });
      }
      const isNewClient = !client;
      if (isNewClient) {
        clientNo += 1;
        client = await Client.create(
          {
            ...values,
            clientCode: `${clientPrefix}${clientNo}`,
            companyId: prospect.companyId,
            source: "PROSPECT",
            createdBy: user?.id ?? null,
          },
          { transaction }
        );
      }

      const createdProjects = [];
      for (const { values: projectValues } of projects) {
        projectNo += 1;
        const project = await Project.create(
          {
            ...projectValues,
            code: `${projectPrefix}${projectNo}`,
            clientId: client.id,
            companyId: prospect.companyId,
            createdBy: user?.id ?? null,
          },
          { transaction }
        );
        createdProjects.push(project);

        await logActivity(
          {
            entityType: "project",
            entityId: project.id,
            action: ACTIVITY_ACTIONS.CREATED,
            details: `Project ${project.code} created from ${prospect.prospectCode} (${project.name})`,
            metadata: {
              prospectId: prospect.id,
              prospectCode: prospect.prospectCode,
              clientId: client.id,
              clientCode: client.clientCode,
              towerId: projectValues.sourceTowerId,
              quotationId: projectValues.sourceQuotationId,
            },
            userId: user?.id,
          },
          transaction
        );
      }

      const projectCodes = createdProjects.map((project) => project.code).join(", ");
      await logActivity(
        {
          entityType: "client",
          entityId: client.id,
          action: isNewClient ? ACTIVITY_ACTIONS.CREATED : ACTIVITY_ACTIONS.PROJECTS_ADDED,
          details: isNewClient
            ? `Created from ${prospect.prospectCode} legal entity ${client.name} with project(s) ${projectCodes}`
            : `Project(s) ${projectCodes} added from ${prospect.prospectCode}`,
          metadata: {
            prospectId: prospect.id,
            prospectCode: prospect.prospectCode,
            projectIds: createdProjects.map((project) => project.id),
          },
          userId: user?.id,
        },
        transaction
      );

      created.push({ client, isNewClient, projects: createdProjects });
    }

    const status = statusAfterConversion(skippedTowers);
    const isFirstConversion = !convertedTowers.length;
    await prospect.update(
      {
        status,
        // convertedAt / convertedBy: the first conversion
        ...(isFirstConversion || !prospect.convertedAt
          ? { convertedAt: new Date(), convertedBy: user?.id ?? null }
          : {}),
      },
      { transaction }
    );

    const clientCodes = created.map(({ client }) => client.clientCode).join(", ");
    const projectCodes = created.flatMap(({ projects }) => projects.map((p) => p.code)).join(", ");
    await logActivity(
      {
        entityType: "prospect",
        entityId: prospect.id,
        action: status === "CONVERTED" ? ACTIVITY_ACTIONS.CONVERTED : ACTIVITY_ACTIONS.PARTIALLY_CONVERTED,
        details: `Converted to client(s) ${clientCodes} and project(s) ${projectCodes}`
          .concat(skippedTowers.length ? `; ${skippedTowers.length} tower(s) without an accepted quotation still to convert` : ""),
        metadata: {
          clientIds: created.map(({ client }) => client.id),
          projectIds: created.flatMap(({ projects }) => projects.map((p) => p.id)),
          skippedTowers: skippedTowers.length || null,
        },
        userId: user?.id,
      },
      transaction
    );

    return {
      prospectId: prospect.id,
      prospectCode: prospect.prospectCode,
      status,
      clients: created.map(({ client, isNewClient, projects }) => ({
        ...client.toJSON(),
        isNewClient,
        projects: projects.map((project) => project.toJSON()),
      })),
      skippedTowers,
      convertedTowers,
    };
  });
