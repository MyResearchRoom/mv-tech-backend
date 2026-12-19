// One project per tower, holding every accepted quotation of that tower.
//
// A tower can be quoted in parts (floor-wise quotations, see quotationFloorService). Conversion makes
// one project per tower (projects.sourceTowerId is unique) and records the quotation accepted first
// in projects.sourceQuotationId. Every other accepted quotation of the same tower (floors 7-10 after
// floors 1-6, say) belongs to that same project: it gets its own sales order, and work orders are
// raised per sales order. The project's contract value is the total of its accepted quotations.

const { Project, Quotation } = require("../models");

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

/** The project an accepted quotation belongs to: the one made from it, else its tower's project. */
exports.projectForQuotation = async (quotation, { attributes, transaction } = {}) =>
  (await Project.findOne({ where: { sourceQuotationId: quotation.id }, attributes, transaction })) ||
  (quotation.towerId
    ? await Project.findOne({ where: { sourceTowerId: quotation.towerId }, attributes, transaction })
    : null);

/** Is this quotation one of its project's quotations (accepted, and its tower is a project)? */
exports.isProjectQuotation = (quotation, project) =>
  Boolean(project && quotation.status === "ACCEPTED" && Number(project.sourceTowerId) === Number(quotation.towerId));

/** Total of the accepted quotations of a tower. */
exports.acceptedTotal = async (towerId, transaction) =>
  round2(await Quotation.sum("grandTotal", { where: { towerId, status: "ACCEPTED" }, transaction }));

/** Sets the tower's project contract value to the total of its accepted quotations (no project: nothing). */
exports.syncContractValue = async (towerId, transaction) => {
  if (!towerId) return null;
  const project = await Project.findOne({ where: { sourceTowerId: towerId }, attributes: ["id", "contractValue"], transaction });
  if (!project) return null;
  const total = await exports.acceptedTotal(towerId, transaction);
  if (round2(project.contractValue) !== total) await project.update({ contractValue: total }, { transaction });
  return project;
};

/** "All floors" / "Floors G, 1, 2" from a quotation's quotation_floors rows ([] = every floor). */
exports.floorsText = (floors) => {
  const labels = (floors || [])
    .slice()
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
    .map((floor) => floor.floorLabel)
    .filter(Boolean);
  if (!labels.length) return "All floors";
  const shown = labels.length > 10 ? `${labels.slice(0, 10).join(", ")} … (+${labels.length - 10})` : labels.join(", ");
  return `Floor${labels.length === 1 ? "" : "s"} ${shown}`;
};
