const { Op } = require("sequelize");
const {
  sequelize,
  PurchaseRequisition,
  PurchaseRequisitionItem,
  SalesOrder,
  SalesOrderItem,
  StockBalance,
  StockReservation,
  MasterList,
  Project,
  ActivityLog,
} = require("../models");
const { httpError } = require("../utils/httpError");
const { normalizeRoleName } = require("../middlewares/requireRoles");
const { round3 } = require("../utils/gstCalc");
const documentNumberService = require("./documentNumberService");
const { logActivity } = require("./activityLogService");
const { resolveSupplierProfile } = require("./financeProfileService");

const isAdmin = (user) => normalizeRoleName(user?.roleDetails?.name || user?.role) === "ADMIN";

const PR_INCLUDES = () => [
  { association: "project", attributes: ["id", ["code", "projectCode"], ["name", "projectName"]], required: false },
  { association: "requester", attributes: ["id", "name", "email"], required: false },
  { association: "approver", attributes: ["id", "name", "email"], required: false },
  { association: "creator", attributes: ["id", "name", "email"], required: false },
  {
    association: "items",
    include: [
      {
        association: "item",
        attributes: [
          "id",
          "itemCode",
          "productName",
          "brand",
          "modelNumber",
          "productCategory",
          "unit",
          "hsnCode",
          "gstRate",
          "defaultPurchaseRate",
        ],
      },
      ...(sequelize.models.SalesOrder
        ? [{ association: "salesOrder", attributes: ["id", "soNumber"], required: false }]
        : []),
    ],
  },
];

const listRequisitions = async (
  companyId,
  { searchTerm = "", status, projectId, page = 1, limit = 10, isAll = false } = {}
) => {
  const where = { companyId };
  if (status && status !== "all") where.status = status;
  if (projectId) where.projectId = Number(projectId);
  if (searchTerm) {
    const like = `%${searchTerm}%`;
    where[Op.or] = [{ prNumber: { [Op.like]: like } }, { remarks: { [Op.like]: like } }];
  }

  const opts = {
    where,
    include: [
      { association: "project", attributes: ["id", ["code", "projectCode"], ["name", "projectName"]], required: false },
      { association: "requester", attributes: ["id", "name"], required: false },
      { association: "items", attributes: ["id", "qty", "orderedQty"] },
    ],
    order: [["createdAt", "DESC"], ["id", "DESC"]],
    distinct: true,
  };
  if (!isAll) {
    opts.limit = Number(limit);
    opts.offset = (Number(page) - 1) * Number(limit);
  }

  const [{ rows, count }, countRows] = await Promise.all([
    PurchaseRequisition.findAndCountAll(opts),
    PurchaseRequisition.findAll({
      where: { companyId },
      attributes: ["status", [sequelize.fn("COUNT", sequelize.col("id")), "cnt"]],
      group: ["status"],
      raw: true,
    }),
  ]);

  const statusCounts = countRows.reduce((acc, r) => {
    acc[r.status] = Number(r.cnt);
    return acc;
  }, {});

  return {
    data: rows,
    statusCounts,
    pagination: {
      totalRecords: count,
      totalPages: isAll ? (count > 0 ? 1 : 0) : Math.ceil(count / limit),
      currentPage: isAll ? 1 : page,
      itemsPerPage: isAll ? count : limit,
      isAll,
    },
  };
};

const getRequisitionById = async (companyId, id) => {
  const pr = await PurchaseRequisition.findOne({
    where: { id, companyId },
    include: [
      ...PR_INCLUDES(),
      ...(sequelize.models.PurchaseOrder
        ? [{ association: "purchaseOrders", attributes: ["id", "poNumber", "status", "grandTotal", "orderDate"] }]
        : []),
    ],
  });
  if (!pr) throw httpError(404, "Purchase Requisition not found.");

  const [activities, profile] = await Promise.all([
    ActivityLog.findAll({
      where: { entityType: "purchase_requisition", entityId: pr.id },
      order: [["createdAt", "DESC"]],
    }),
    resolveSupplierProfile(companyId).catch(() => null),
  ]);

  // Company header for the printable "Material Requirement / Request for Quotation" document.
  const companyProfile = profile
    ? {
        name: profile.supplierTradeName || profile.supplierName || "",
        legalName: profile.supplierName || profile.supplierTradeName || "",
        address: profile.supplierAddress || "",
        gstin: profile.supplierGstin || "",
        pan: profile.supplierPan || "",
        stateCode: profile.supplierStateCode || "",
        phone: profile.supplierPhone || "",
        email: profile.supplierEmail || "",
        logoDataUrl: profile.logoDataUrl || null,
      }
    : null;

  return { ...pr.toJSON(), activities, companyProfile };
};

const getPendingItemsByProject = async (companyId, projectId) => {
  const proj = await Project.findOne({ where: { id: projectId, companyId }, attributes: ["id"] });
  if (!proj) throw httpError(404, "Selected project not found for this company.");

  const allProjectPrs = await PurchaseRequisition.findAll({
    where: { companyId, projectId, status: { [Op.ne]: "CANCELLED" } },
    include: [
      {
        association: "items",
        include: [
          {
            association: "item",
            attributes: ["id", "itemCode", "productName", "brand", "unit", "hsnCode", "gstRate", "defaultPurchaseRate"],
          },
        ],
      },
    ],
    order: [["createdAt", "ASC"], ["id", "ASC"]],
  });

  const approvedPrList = allProjectPrs.filter((pr) => pr.status === "APPROVED");
  const unapprovedPrs = allProjectPrs
    .filter((pr) => ["DRAFT", "PENDING_APPROVAL"].includes(pr.status))
    .map((pr) => ({ id: pr.id, prNumber: pr.prNumber, status: pr.status }));
  const orderedPrs = allProjectPrs
    .filter((pr) => pr.status === "ORDERED")
    .map((pr) => ({ id: pr.id, prNumber: pr.prNumber, status: pr.status }));

  const items = [];
  const prNumbers = [];
  const approvedPrs = [];
  let earliestRequiredByDate = null;

  for (const pr of approvedPrList) {
    let remainingLineCount = 0;
    for (const line of pr.items || []) {
      const remainingQty = round3(Number(line.qty) - Number(line.orderedQty || 0));
      if (remainingQty <= 0) continue;
      remainingLineCount += 1;
      items.push({
        prId: pr.id,
        prNumber: pr.prNumber,
        requiredByDate: pr.requiredByDate || null,
        prItemId: line.id,
        itemId: line.itemId,
        qty: Number(line.qty),
        orderedQty: Number(line.orderedQty || 0),
        remainingQty,
        unit: line.unit || line.item?.unit || null,
        notes: line.notes || null,
        item: line.item || null,
      });
    }
    if (remainingLineCount > 0) {
      prNumbers.push(pr.prNumber);
      approvedPrs.push({
        id: pr.id,
        prNumber: pr.prNumber,
        requiredByDate: pr.requiredByDate || null,
        remainingLineCount,
      });
      if (pr.requiredByDate && (!earliestRequiredByDate || pr.requiredByDate < earliestRequiredByDate)) {
        earliestRequiredByDate = pr.requiredByDate;
      }
    } else {
      orderedPrs.push({ id: pr.id, prNumber: pr.prNumber, status: pr.status });
    }
  }

  return {
    projectId: Number(projectId),
    prIds: [...new Set(items.map((i) => i.prId))],
    prNumbers,
    approvedPrs,
    unapprovedPrs,
    orderedPrs,
    earliestRequiredByDate,
    unapprovedCount: unapprovedPrs.length,
    items,
  };
};

const validateItems = async (items, transaction) => {
  if (!Array.isArray(items) || items.length === 0) {
    throw httpError(400, "Add at least one item to the requisition.");
  }
  const itemIds = [...new Set(items.map((i) => Number(i.itemId)))];
  const masterItems = await MasterList.findAll({
    where: { id: { [Op.in]: itemIds } },
    attributes: ["id", "productName", "unit"],
    transaction,
  });
  const byId = new Map(masterItems.map((m) => [m.id, m]));

  const seen = new Set();
  return items.map((line) => {
    const itemId = Number(line.itemId);
    const salesOrderId = line.salesOrderId ? Number(line.salesOrderId) : null;
    const salesOrderItemId = line.salesOrderItemId ? Number(line.salesOrderItemId) : null;
    const dedupeKey = salesOrderItemId ? `so:${salesOrderItemId}` : `item:${itemId}`;
    if (seen.has(dedupeKey)) {
      throw httpError(400, "Duplicate items are not allowed in the same requisition.");
    }
    seen.add(dedupeKey);
    const master = byId.get(itemId);
    if (!master) throw httpError(400, `Item #${itemId} not found in Item Master.`);
    const qty = round3(line.qty);
    if (!(qty > 0)) throw httpError(400, `Quantity for "${master.productName}" must be greater than zero.`);

    return {
      itemId,
      salesOrderId,
      salesOrderItemId,
      qty,
      unit: line.unit ? String(line.unit).trim() : master.unit || null,
      notes: line.notes ? String(line.notes).trim() : null,
      orderedQty: 0,
    };
  });
};

const createRequisition = async (companyId, data, user) =>
  sequelize.transaction(async (transaction) => {
    if (data.projectId) {
      const proj = await Project.findOne({ where: { id: data.projectId, companyId }, transaction });
      if (!proj) throw httpError(400, "Selected project does not belong to this company.");
    }

    const lines = await validateItems(data.items, transaction);
    const prNumber = await documentNumberService.next("PR", companyId, transaction);

    const pr = await PurchaseRequisition.create(
      {
        companyId,
        prNumber,
        projectId: data.projectId || null,
        requestedBy: user.id,
        requiredByDate: data.requiredByDate || null,
        status: "DRAFT",
        remarks: data.remarks ? String(data.remarks).trim() : null,
        createdBy: user.id,
        updatedBy: user.id,
      },
      { transaction }
    );

    await PurchaseRequisitionItem.bulkCreate(
      lines.map((l) => ({ ...l, prId: pr.id })),
      { transaction }
    );

    await logActivity({
      entityType: "purchase_requisition",
      entityId: pr.id,
      action: "CREATED",
      details: `Requisition ${prNumber} created with ${lines.length} item(s)`,
      user,
      transaction,
    });

    return pr.id;
  });

// Only these statuses may be edited (REJECTED / APPROVED / ORDERED / CANCELLED are locked).
const EDITABLE_PR_STATUSES = ["DRAFT", "PENDING_APPROVAL"];

const updateRequisition = async (companyId, id, data, user) =>
  sequelize.transaction(async (transaction) => {
    const pr = await PurchaseRequisition.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!pr) throw httpError(404, "Purchase Requisition not found.");

    if (!EDITABLE_PR_STATUSES.includes(pr.status)) {
      throw httpError(
        409,
        `Requisition ${pr.prNumber} is ${pr.status.replace(/_/g, " ")} and can no longer be edited. Only DRAFT or PENDING APPROVAL requisitions can be edited.`
      );
    }

    if (data.projectId !== undefined) {
      if (data.projectId) {
        const proj = await Project.findOne({ where: { id: data.projectId, companyId }, transaction });
        if (!proj) throw httpError(400, "Selected project does not belong to this company.");
      }
      pr.projectId = data.projectId || null;
    }
    if (data.requiredByDate !== undefined) pr.requiredByDate = data.requiredByDate || null;
    if (data.remarks !== undefined) pr.remarks = data.remarks ? String(data.remarks).trim() : null;

    if (Array.isArray(data.items)) {
      const lines = await validateItems(data.items, transaction);
      const existingItems = await PurchaseRequisitionItem.findAll({
        where: { prId: pr.id },
        include: [{ association: "item", attributes: ["productName"] }],
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      const existingByItemId = new Map(existingItems.map((row) => [Number(row.itemId), row]));
      const incomingByItemId = new Map(lines.map((l) => [Number(l.itemId), l]));

      // Protect already-ordered quantities so PO references stay consistent
      for (const existing of existingItems) {
        const ordQty = round3(existing.orderedQty || 0);
        if (ordQty > 0) {
          const incoming = incomingByItemId.get(Number(existing.itemId));
          if (!incoming) {
            throw httpError(
              409,
              `Cannot remove "${existing.item?.productName || `Item #${existing.itemId}`}" because ${ordQty} is already ordered on a PO.`
            );
          }
          if (incoming.qty < ordQty) {
            throw httpError(
              409,
              `Quantity for "${existing.item?.productName || `Item #${existing.itemId}`}" cannot be less than already ordered quantity (${ordQty}).`
            );
          }
        }
      }

      const toDeleteIds = existingItems
        .filter((row) => !incomingByItemId.has(Number(row.itemId)))
        .map((row) => row.id);
      if (toDeleteIds.length > 0) {
        await PurchaseRequisitionItem.destroy({ where: { id: { [Op.in]: toDeleteIds } }, transaction });
      }

      const toInsert = [];
      for (const line of lines) {
        const existing = existingByItemId.get(Number(line.itemId));
        if (existing) {
          existing.qty = line.qty;
          existing.unit = line.unit;
          existing.notes = line.notes;
          existing.salesOrderId = line.salesOrderId;
          existing.salesOrderItemId = line.salesOrderItemId;
          await existing.save({ transaction });
        } else {
          toInsert.push({ ...line, prId: pr.id });
        }
      }
      if (toInsert.length > 0) {
        await PurchaseRequisitionItem.bulkCreate(toInsert, { transaction });
      }

      if (pr.status === "ORDERED" || pr.status === "APPROVED") {
        const finalItems = await PurchaseRequisitionItem.findAll({ where: { prId: pr.id }, transaction });
        const anyOrdered = finalItems.some((i) => Number(i.orderedQty || 0) > 0);
        const allOrdered = finalItems.length > 0 && finalItems.every((i) => round3(Number(i.qty) - Number(i.orderedQty || 0)) <= 0);
        if (allOrdered && anyOrdered) pr.status = "ORDERED";
        else if (pr.status === "ORDERED") pr.status = "APPROVED";
      }
    }

    pr.updatedBy = user.id;
    await pr.save({ transaction });

    await logActivity({
      entityType: "purchase_requisition",
      entityId: pr.id,
      action: "UPDATED",
      details: `Requisition ${pr.prNumber} updated`,
      user,
      transaction,
    });

    return pr.id;
  });

const submitRequisition = async (companyId, id, user) =>
  sequelize.transaction(async (transaction) => {
    const pr = await PurchaseRequisition.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!pr) throw httpError(404, "Purchase Requisition not found.");
    if (pr.status !== "DRAFT") {
      throw httpError(409, `Cannot submit requisition in ${pr.status} status.`);
    }

    const itemCount = await PurchaseRequisitionItem.count({ where: { prId: pr.id }, transaction });
    if (itemCount === 0) throw httpError(400, "Cannot submit an empty requisition.");

    pr.status = "PENDING_APPROVAL";
    pr.updatedBy = user.id;
    await pr.save({ transaction });

    await logActivity({
      entityType: "purchase_requisition",
      entityId: pr.id,
      action: "SUBMITTED",
      details: `Requisition ${pr.prNumber} submitted for approval`,
      user,
      transaction,
    });

    return pr.id;
  });

const approveRequisition = async (companyId, id, user) =>
  sequelize.transaction(async (transaction) => {
    const pr = await PurchaseRequisition.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!pr) throw httpError(404, "Purchase Requisition not found.");
    if (pr.status !== "PENDING_APPROVAL") {
      throw httpError(409, `Only PENDING_APPROVAL requisitions can be approved (current: ${pr.status}).`);
    }
    if (!isAdmin(user) && pr.createdBy === user.id) {
      throw httpError(403, "You cannot approve your own requisition.");
    }

    pr.status = "APPROVED";
    pr.approvedBy = user.id;
    pr.approvedAt = new Date();
    pr.rejectionReason = null;
    pr.updatedBy = user.id;
    await pr.save({ transaction });

    await logActivity({
      entityType: "purchase_requisition",
      entityId: pr.id,
      action: "APPROVED",
      details: `Requisition ${pr.prNumber} approved`,
      user,
      transaction,
    });

    return pr.id;
  });

const rejectRequisition = async (companyId, id, reason, user) =>
  sequelize.transaction(async (transaction) => {
    const pr = await PurchaseRequisition.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!pr) throw httpError(404, "Purchase Requisition not found.");
    if (pr.status !== "PENDING_APPROVAL") {
      throw httpError(409, `Only PENDING_APPROVAL requisitions can be rejected.`);
    }
    if (!reason || !String(reason).trim()) {
      throw httpError(400, "Rejection reason is required.");
    }

    pr.status = "REJECTED";
    pr.rejectionReason = String(reason).trim().slice(0, 500);
    pr.updatedBy = user.id;
    await pr.save({ transaction });

    await logActivity({
      entityType: "purchase_requisition",
      entityId: pr.id,
      action: "REJECTED",
      details: `Requisition ${pr.prNumber} rejected: ${pr.rejectionReason}`,
      user,
      transaction,
    });

    return pr.id;
  });

const cancelRequisition = async (companyId, id, reason, user) =>
  sequelize.transaction(async (transaction) => {
    const pr = await PurchaseRequisition.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!pr) throw httpError(404, "Purchase Requisition not found.");
    if (!["DRAFT", "PENDING_APPROVAL", "APPROVED"].includes(pr.status)) {
      throw httpError(409, `Cannot cancel requisition in ${pr.status} status.`);
    }

    const items = await PurchaseRequisitionItem.findAll({ where: { prId: pr.id }, transaction });
    if (items.some((i) => Number(i.orderedQty) > 0)) {
      throw httpError(409, "Requisition cannot be cancelled because items have already been ordered.");
    }

    pr.status = "CANCELLED";
    if (reason) pr.rejectionReason = String(reason).trim().slice(0, 500);
    pr.updatedBy = user.id;
    await pr.save({ transaction });

    await logActivity({
      entityType: "purchase_requisition",
      entityId: pr.id,
      action: "CANCELLED",
      details: `Requisition ${pr.prNumber} cancelled${reason ? `: ${reason}` : ""}`,
      user,
      transaction,
    });

    return pr.id;
  });

// Only these statuses may be deleted (PENDING_APPROVAL / APPROVED / ORDERED / CANCELLED are kept).
const DELETABLE_PR_STATUSES = ["DRAFT", "REJECTED"];

const deleteRequisition = async (companyId, id, user) =>
  sequelize.transaction(async (transaction) => {
    const pr = await PurchaseRequisition.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!pr) throw httpError(404, "Purchase Requisition not found.");

    if (!DELETABLE_PR_STATUSES.includes(pr.status)) {
      throw httpError(
        409,
        `Requisition ${pr.prNumber} is ${pr.status.replace(/_/g, " ")} and cannot be deleted. Only DRAFT or REJECTED requisitions can be deleted.`
      );
    }

    const prItems = await PurchaseRequisitionItem.findAll({
      where: { prId: pr.id },
      attributes: ["id"],
      transaction,
    });
    const prItemIds = prItems.map((i) => i.id);

    if (sequelize.models.PurchaseOrder) {
      await sequelize.models.PurchaseOrder.update(
        { prId: null },
        { where: { prId: pr.id, companyId }, transaction }
      );
    }
    if (prItemIds.length > 0 && sequelize.models.PurchaseOrderItem) {
      await sequelize.models.PurchaseOrderItem.update(
        { prItemId: null },
        { where: { prItemId: { [Op.in]: prItemIds } }, transaction }
      );
    }

    const prNumber = pr.prNumber;
    await PurchaseRequisitionItem.destroy({ where: { prId: pr.id }, transaction });
    await pr.destroy({ transaction });

    await logActivity({
      entityType: "purchase_requisition",
      entityId: id,
      action: "DELETED",
      details: `Requisition ${prNumber} deleted`,
      user,
      transaction,
    });

    return { id, prNumber };
  });

const getSalesOrderPrefill = async (companyId, salesOrderId) => {
  const so = await SalesOrder.findOne({
    where: { id: salesOrderId, companyId },
    include: [
      { association: "project", attributes: ["id", ["code", "projectCode"], ["name", "projectName"]], required: false },
      { association: "client", attributes: ["id", "name"], required: false },
      {
        association: "items",
        where: { lineType: "ITEM" },
        required: false,
      },
    ],
  });
  if (!so) throw httpError(404, "Sales Order not found for this company.");
  if (so.status === "CANCELLED") {
    throw httpError(409, "Cannot create a Purchase Requisition from a cancelled Sales Order.");
  }

  const soItems = so.items || [];
  const soItemIds = soItems.map((i) => i.id);
  const masterItemIds = [...new Set(soItems.map((i) => i.masterListId).filter(Boolean))];

  const masterListMap = new Map();
  if (masterItemIds.length > 0) {
    const masters = await MasterList.findAll({
      where: { id: { [Op.in]: masterItemIds } },
      attributes: ["id", "itemCode", "productName", "brand", "unit", "hsnCode", "gstRate", "defaultPurchaseRate"],
    });
    for (const m of masters) {
      masterListMap.set(Number(m.id), m);
    }
  }

  // Compute already requested qty per salesOrderItemId (excluding REJECTED/CANCELLED PRs)
  const reqMap = new Map();
  if (soItemIds.length > 0) {
    const existingPrLines = await PurchaseRequisitionItem.findAll({
      where: { salesOrderItemId: { [Op.in]: soItemIds } },
      include: [
        {
          association: "requisition",
          attributes: ["id", "status", "companyId"],
          where: { companyId, status: { [Op.notIn]: ["REJECTED", "CANCELLED"] } },
          required: true,
        },
      ],
      attributes: ["salesOrderItemId", "qty"],
    });
    for (const row of existingPrLines) {
      const k = Number(row.salesOrderItemId);
      reqMap.set(k, round3((reqMap.get(k) || 0) + Number(row.qty || 0)));
    }
  }

  // Compute free stock across active non-REJECTED warehouses per master item
  const freeStockMap = new Map();
  if (masterItemIds.length > 0) {
    const [balances, reservations] = await Promise.all([
      StockBalance.findAll({
        where: { companyId, itemId: { [Op.in]: masterItemIds } },
        include: [
          {
            association: "warehouse",
            attributes: ["id", "type", "status"],
            where: { type: { [Op.ne]: "REJECTED" }, status: "ACTIVE" },
            required: true,
          },
        ],
        attributes: ["itemId", "qty"],
      }),
      StockReservation.findAll({
        where: { companyId, itemId: { [Op.in]: masterItemIds }, status: "ACTIVE" },
        include: [
          {
            association: "warehouse",
            attributes: ["id", "type"],
            where: { type: { [Op.ne]: "REJECTED" } },
            required: true,
          },
        ],
        attributes: ["itemId", "qty", "fulfilledQty"],
      }),
    ]);

    const onHandByItem = new Map();
    for (const b of balances) {
      const k = Number(b.itemId);
      onHandByItem.set(k, round3((onHandByItem.get(k) || 0) + Number(b.qty || 0)));
    }

    const reservedByItem = new Map();
    for (const r of reservations) {
      const k = Number(r.itemId);
      const rem = Math.max(0, round3(Number(r.qty || 0) - Number(r.fulfilledQty || 0)));
      reservedByItem.set(k, round3((reservedByItem.get(k) || 0) + rem));
    }

    for (const itemId of masterItemIds) {
      const onHand = onHandByItem.get(Number(itemId)) || 0;
      const reserved = reservedByItem.get(Number(itemId)) || 0;
      freeStockMap.set(Number(itemId), Math.max(0, round3(onHand - reserved)));
    }
  }

  const lines = soItems.map((si) => {
    const itemId = si.masterListId ? Number(si.masterListId) : null;
    const master = itemId ? masterListMap.get(itemId) : null;
    const soQty = round3(si.quantity);
    const alreadyRequestedQty = reqMap.get(si.id) || 0;
    const freeStock = itemId ? (freeStockMap.get(itemId) || 0) : 0;
    const toRequestQty = Math.max(0, round3(soQty - alreadyRequestedQty - freeStock));
    return {
      salesOrderId: so.id,
      salesOrderItemId: si.id,
      itemId,
      itemCode: master?.itemCode || si.itemCode || "",
      description: master?.productName || si.description || "",
      brand: master?.brand || "",
      unit: master?.unit || si.unit || "",
      soQty,
      alreadyRequestedQty,
      freeStock,
      toRequestQty,
    };
  });

  return {
    salesOrder: {
      id: so.id,
      soNumber: so.soNumber,
      status: so.status,
      projectId: so.projectId,
      project: so.project,
      client: so.client,
    },
    items: lines,
  };
};

module.exports = {
  listRequisitions,
  getRequisitionById,
  getPendingItemsByProject,
  getSalesOrderPrefill,
  createRequisition,
  updateRequisition,
  submitRequisition,
  approveRequisition,
  rejectRequisition,
  cancelRequisition,
  deleteRequisition,
};
