// const { Op } = require("sequelize");
// const { ActivityLog, Prospect, Client, Project } = require("../models");


// const httpError = (status, message) => Object.assign(new Error(message), { status });

// const clean = (metadata) => {
//   if (!metadata || typeof metadata !== "object") return null;
//   const entries = Object.entries(metadata).filter(([, value]) => value !== undefined && value !== null && value !== "");
//   return entries.length ? Object.fromEntries(entries) : null;
// };


// exports.logActivity = ({ entityType, entityId, action, details, metadata, userId }, transaction) => {
//   if (!entityType || !entityId || !action) return null;
//   return ActivityLog.create(
//     {
//       entityType,
//       entityId,
//       action,
//       details: details ? String(details).slice(0, 500) : null,
//       performedBy: userId || null,
//       metadata: clean(metadata),
//     },
//     { transaction }
//   );
// };

// /* ---------------- reads ---------------- */

// const LIST_ATTRIBUTES = ["id", "entityType", "entityId", "action", "details", "metadata", "performedBy", "createdAt"];

// const parseMetadata = (value) => {
//   if (!value || typeof value === "object") return value || null;
//   try {
//     return JSON.parse(value);
//   } catch {
//     return null;
//   }
// };

// const listRows = async (where, { limit, offset, isAll }, label = () => null) => {
//   const { rows, count } = await ActivityLog.findAndCountAll({
//     where,
//     attributes: LIST_ATTRIBUTES,
//     include: [{ association: "performer", attributes: ["id", "name"], required: false }],
//     order: [["createdAt", "DESC"], ["id", "DESC"]],
//     ...(isAll ? {} : { limit, offset }),
//   });
//   return {
//     rows: rows.map((row) => {
//       const data = row.toJSON();
//       return { ...data, metadata: parseMetadata(data.metadata), entity: label(data) };
//     }),
//     count,
//   };
// };

// exports.listForProspect = async (prospectId, paging) => {
//   const prospect = await Prospect.findByPk(prospectId, { attributes: ["id"] });
//   if (!prospect) throw httpError(404, "Prospect not found.");
//   return listRows({ entityType: "prospect", entityId: prospectId }, paging);
// };

// // the client's own rows + the rows of its projects
// exports.listForClient = async (clientId, { projectId, ...paging } = {}) => {
//   const client = await Client.findByPk(clientId, { attributes: ["id"] });
//   if (!client) throw httpError(404, "Client not found.");

//   const projects = await Project.findAll({ where: { clientId }, attributes: ["id", "code", "name"] });
//   const projectById = new Map(projects.map((project) => [project.id, project]));

//   let where;
//   if (projectId) {
//     if (!projectById.has(Number(projectId))) throw httpError(400, "The selected project does not belong to this client.");
//     where = { entityType: "project", entityId: Number(projectId) };
//   } else {
//     const or = [{ entityType: "client", entityId: clientId }];
//     if (projects.length) or.push({ entityType: "project", entityId: { [Op.in]: [...projectById.keys()] } });
//     where = { [Op.or]: or };
//   }

//   return listRows(where, paging, (row) => {
//     if (row.entityType !== "project") return null;
//     const project = projectById.get(row.entityId);
//     return project ? { type: "project", id: project.id, code: project.code, name: project.name } : null;
//   });
// };

// exports.listForProject = async (projectId, paging) => {
//   const project = await Project.findByPk(projectId, { attributes: ["id"] });
//   if (!project) throw httpError(404, "Project not found.");
//   return listRows({ entityType: "project", entityId: projectId }, paging);
// };

// exports.httpError = httpError;



const { Op } = require("sequelize");
const { ActivityLog, Prospect, Client, Project } = require("../models");

const httpError = (status, message) => Object.assign(new Error(message), { status });

const clean = (metadata) => {
  if (!metadata || typeof metadata !== "object") return null;
  const entries = Object.entries(metadata).filter(([, value]) => value !== undefined && value !== null && value !== "");
  return entries.length ? Object.fromEntries(entries) : null;
};


exports.logActivity = ({ entityType, entityId, action, details, metadata, user, userId, transaction: txOpt }, transactionArg) => {
  if (!entityType || !entityId || !action) return null;
  const tx = transactionArg !== undefined ? transactionArg : txOpt;
  const resolvedUserId = userId || user?.id || null;
  const actor = !userId && user?.name ? ` by ${user.name}` : "";
  const formattedDetails = details
    ? `${String(details)}${actor}`.slice(0, 500)
    : (actor ? `${action}${actor}`.slice(0, 500) : null);

  return ActivityLog.create(
    {
      entityType,
      entityId,
      action,
      details: formattedDetails,
      performedBy: resolvedUserId,
      metadata: clean(metadata),
    },
    { transaction: tx }
  );
};

/* ---------------- reads ---------------- */

const LIST_ATTRIBUTES = ["id", "entityType", "entityId", "action", "details", "metadata", "performedBy", "createdAt"];

const parseMetadata = (value) => {
  if (!value || typeof value === "object") return value || null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

// where: activity_log filter; labels: (row) => entity label for rows of related entities
const listRows = async (where, { limit, offset, isAll }, label = () => null) => {
  const { rows, count } = await ActivityLog.findAndCountAll({
    where,
    attributes: LIST_ATTRIBUTES,
    include: [{ association: "performer", attributes: ["id", "name"], required: false }],
    order: [["createdAt", "DESC"], ["id", "DESC"]],
    ...(isAll ? {} : { limit, offset }),
  });
  return {
    rows: rows.map((row) => {
      const data = row.toJSON();
      return { ...data, metadata: parseMetadata(data.metadata), entity: label(data) };
    }),
    count,
  };
};

exports.listForProspect = async (prospectId, paging) => {
  const prospect = await Prospect.findByPk(prospectId, { attributes: ["id"] });
  if (!prospect) throw httpError(404, "Prospect not found.");
  return listRows({ entityType: "prospect", entityId: prospectId }, paging);
};

// the client's own rows + the rows of its projects
exports.listForClient = async (clientId, { projectId, ...paging } = {}) => {
  const client = await Client.findByPk(clientId, { attributes: ["id"] });
  if (!client) throw httpError(404, "Client not found.");

  const projects = await Project.findAll({ where: { clientId }, attributes: ["id", "code", "name"] });
  const projectById = new Map(projects.map((project) => [project.id, project]));

  let where;
  if (projectId) {
    if (!projectById.has(Number(projectId))) throw httpError(400, "The selected project does not belong to this client.");
    where = { entityType: "project", entityId: Number(projectId) };
  } else {
    const or = [{ entityType: "client", entityId: clientId }];
    if (projects.length) or.push({ entityType: "project", entityId: { [Op.in]: [...projectById.keys()] } });
    where = { [Op.or]: or };
  }

  return listRows(where, paging, (row) => {
    if (row.entityType !== "project") return null;
    const project = projectById.get(row.entityId);
    return project ? { type: "project", id: project.id, code: project.code, name: project.name } : null;
  });
};

exports.listForProject = async (projectId, paging) => {
  const project = await Project.findByPk(projectId, { attributes: ["id"] });
  if (!project) throw httpError(404, "Project not found.");
  return listRows({ entityType: "project", entityId: projectId }, paging);
};

exports.httpError = httpError;
