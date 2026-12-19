const { Op } = require("sequelize");
const {
  sequelize,
  StockReservation,
  StockBalance,
  StockLedgerEntry,
  MaterialIssue,
  MaterialIssueItem,
  MasterList,
  Warehouse,
  Project,
  ActivityLog,
  ExecutionMaterialReceipt,
} = require("../models");
const { httpError } = require("../utils/httpError");
const { round2, round3 } = require("../utils/gstCalc");
const documentNumberService = require("./documentNumberService");
const stockLedgerService = require("./stockLedgerService");
const inventorySettingsService = require("./inventorySettingsService");
const { logActivity } = require("./activityLogService");

const getActiveReservedQty = async ({ companyId, itemId, warehouseId, excludeReservationId = null, transaction }) => {
  const where = { companyId, itemId, warehouseId, status: "ACTIVE" };
  if (excludeReservationId) {
    where.id = { [Op.ne]: excludeReservationId };
  }
  const activeRows = await StockReservation.findAll({
    where,
    attributes: ["qty", "fulfilledQty"],
    transaction,
    lock: transaction ? transaction.LOCK.UPDATE : undefined,
  });
  return round3(
    activeRows.reduce((s, r) => s + Math.max(0, Number(r.qty || 0) - Number(r.fulfilledQty || 0)), 0)
  );
};

// ---------- Reservations ----------

const listReservations = async (
  companyId,
  { searchTerm = "", status, projectId, itemId, warehouseId, page = 1, limit = 10, isAll = false } = {}
) => {
  const where = { companyId };
  if (status && status !== "all") where.status = status;
  if (projectId) where.projectId = Number(projectId);
  if (itemId) where.itemId = Number(itemId);
  if (warehouseId) where.warehouseId = Number(warehouseId);
  if (searchTerm) {
    const like = `%${searchTerm}%`;
    where[Op.or] = [
      { "$item.productName$": { [Op.like]: like } },
      { "$item.itemCode$": { [Op.like]: like } },
      { "$project.name$": { [Op.like]: like } },
      { "$project.code$": { [Op.like]: like } },
      { "$warehouse.name$": { [Op.like]: like } },
    ];
  }

  const opts = {
    where,
    include: [
      { association: "item", attributes: ["id", "itemCode", "productName", "unit"] },
      { association: "warehouse", attributes: ["id", "name", "code", "type"] },
      { association: "project", attributes: ["id", ["code", "projectCode"], ["name", "projectName"], "status"] },
    ],
    order: [["createdAt", "DESC"], ["id", "DESC"]],
    distinct: true,
    subQuery: false,
  };
  if (!isAll) {
    opts.limit = Number(limit);
    opts.offset = (Number(page) - 1) * Number(limit);
  }

  const [{ rows, count }, countRows] = await Promise.all([
    StockReservation.findAndCountAll(opts),
    StockReservation.findAll({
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

const createReservation = async (companyId, data, user) =>
  sequelize.transaction(async (transaction) => {
    const qty = round3(data.qty);
    if (!(qty > 0)) throw httpError(400, "Reservation quantity must be greater than zero.");

    const [project, warehouse, item] = await Promise.all([
      Project.findOne({ where: { id: data.projectId, companyId }, transaction }),
      Warehouse.findOne({ where: { id: data.warehouseId, companyId }, transaction }),
      MasterList.findByPk(data.itemId, { attributes: ["id", "itemCode", "productName", "isStockItem"], transaction }),
    ]);

    if (!project) throw httpError(404, "Project not found in active company.");
    if (!warehouse) throw httpError(404, "Warehouse not found in active company.");
    if (warehouse.status !== "ACTIVE") throw httpError(409, "Cannot reserve stock in an INACTIVE warehouse.");
    if (warehouse.type === "REJECTED") {
      throw httpError(400, "Cannot reserve stock from a REJECTED / quarantine warehouse.");
    }
    if (!item || !item.isStockItem) {
      throw httpError(400, "Selected item is missing or not marked as a stock item.");
    }

    const balance = await StockBalance.findOne({
      where: { companyId, itemId: item.id, warehouseId: warehouse.id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    const onHand = round3(balance?.qty || 0);
    const reserved = await getActiveReservedQty({
      companyId,
      itemId: item.id,
      warehouseId: warehouse.id,
      transaction,
    });
    const available = round3(onHand - reserved);

    if (qty > available + 0.0001) {
      throw httpError(
        409,
        `Insufficient unreserved stock for ${item.productName} in ${warehouse.name}: on-hand ${onHand}, reserved ${reserved}, available ${Math.max(0, available)}.`
      );
    }

    const resRow = await StockReservation.create(
      {
        companyId,
        itemId: item.id,
        warehouseId: warehouse.id,
        projectId: project.id,
        qty,
        fulfilledQty: 0,
        status: "ACTIVE",
        remarks: data.remarks ? String(data.remarks).trim() : null,
        createdBy: user.id,
        updatedBy: user.id,
      },
      { transaction }
    );

    await logActivity({
      entityType: "stock_reservation",
      entityId: resRow.id,
      action: "CREATED",
      details: `Reserved ${qty} x ${item.productName} (${warehouse.code}) for ${project.code || project.name}`,
      user,
      transaction,
    });

    return StockReservation.findOne({
      where: { id: resRow.id, companyId },
      include: [
        { association: "item", attributes: ["id", "itemCode", "productName", "unit"] },
        { association: "warehouse", attributes: ["id", "name", "code", "type"] },
        { association: "project", attributes: ["id", ["code", "projectCode"], ["name", "projectName"], "status"] },
      ],
      transaction,
    });
  });

const releaseReservation = async (companyId, id, user) =>
  sequelize.transaction(async (transaction) => {
    const resRow = await StockReservation.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!resRow) throw httpError(404, "Stock reservation not found.");
    if (resRow.status !== "ACTIVE") {
      throw httpError(409, `Only ACTIVE reservations can be released (current: ${resRow.status}).`);
    }

    resRow.status = "RELEASED";
    resRow.updatedBy = user.id;
    await resRow.save({ transaction });

    await logActivity({
      entityType: "stock_reservation",
      entityId: resRow.id,
      action: "RELEASED",
      details: `Reservation #${resRow.id} released`,
      user,
      transaction,
    });

    return StockReservation.findOne({
      where: { id: resRow.id, companyId },
      include: [
        { association: "item", attributes: ["id", "itemCode", "productName", "unit"] },
        { association: "warehouse", attributes: ["id", "name", "code", "type"] },
        { association: "project", attributes: ["id", ["code", "projectCode"], ["name", "projectName"], "status"] },
      ],
      transaction,
    });
  });

// ---------- Material Issues ----------

const listMaterialIssues = async (
  companyId,
  { searchTerm = "", status, projectId, warehouseId, page = 1, limit = 10, isAll = false } = {}
) => {
  const where = { companyId };
  if (status && status !== "all") where.status = status;
  if (projectId) where.projectId = Number(projectId);
  if (warehouseId) where.warehouseId = Number(warehouseId);
  if (searchTerm) {
    const like = `%${searchTerm}%`;
    where[Op.or] = [
      { issueNumber: { [Op.like]: like } },
      { issuedTo: { [Op.like]: like } },
      { "$project.name$": { [Op.like]: like } },
      { "$project.code$": { [Op.like]: like } },
    ];
  }

  const opts = {
    where,
    include: [
      { association: "project", attributes: ["id", ["code", "projectCode"], ["name", "projectName"], "status"] },
      { association: "warehouse", attributes: ["id", "name", "code", "type"] },
      { association: "items", attributes: ["id", "qty", "rate", "totalValue"] },
    ],
    order: [["createdAt", "DESC"], ["id", "DESC"]],
    distinct: true,
    subQuery: false,
  };
  if (!isAll) {
    opts.limit = Number(limit);
    opts.offset = (Number(page) - 1) * Number(limit);
  }

  const [{ rows, count }, countRows] = await Promise.all([
    MaterialIssue.findAndCountAll(opts),
    MaterialIssue.findAll({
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

const getMaterialIssueById = async (companyId, id) => {
  const issue = await MaterialIssue.findOne({
    where: { id, companyId },
    include: [
      { association: "project", attributes: ["id", ["code", "projectCode"], ["name", "projectName"], "status"] },
      { association: "warehouse" },
      { association: "creator", attributes: ["id", "name", "email"], required: false },
      {
        association: "items",
        include: [
          { association: "item", attributes: ["id", "itemCode", "productName", "unit"] },
          { association: "reservation", attributes: ["id", "qty", "fulfilledQty", "status"], required: false },
        ],
      },
    ],
  });
  if (!issue) throw httpError(404, "Material Issue not found.");

  const [ledgerEntries, activities] = await Promise.all([
    StockLedgerEntry.findAll({
      where: { companyId, voucherType: "MATERIAL_ISSUE", voucherId: issue.id },
      include: [
        { association: "item", attributes: ["id", "itemCode", "productName", "unit"] },
        { association: "warehouse", attributes: ["id", "name", "code", "type"] },
      ],
      order: [["id", "ASC"]],
    }),
    ActivityLog.findAll({
      where: { entityType: "material_issue", entityId: issue.id },
      order: [["createdAt", "DESC"]],
    }),
  ]);

  return { ...issue.toJSON(), ledgerEntries, activities };
};

const createMaterialIssue = async (companyId, data, user) =>
  sequelize.transaction(async (transaction) => {
    const [project, warehouse] = await Promise.all([
      Project.findOne({ where: { id: data.projectId, companyId }, transaction }),
      Warehouse.findOne({ where: { id: data.warehouseId, companyId }, transaction }),
    ]);
    if (!project) throw httpError(404, "Project not found in active company.");
    if (!warehouse) throw httpError(404, "Warehouse not found in active company.");
    if (warehouse.status !== "ACTIVE") throw httpError(409, "Cannot issue stock from an INACTIVE warehouse.");
    if (warehouse.type === "REJECTED") {
      throw httpError(400, "Cannot issue rejected/quarantined stock to a project.");
    }

    if (!Array.isArray(data.items) || data.items.length === 0) {
      throw httpError(400, "Add at least one item to issue.");
    }

    const lines = [];
    for (const row of data.items) {
      const qty = round3(row.qty);
      if (!(qty > 0)) throw httpError(400, "Issue quantity must be greater than zero.");

      let reservation = null;
      if (row.reservationId) {
        reservation = await StockReservation.findOne({
          where: { id: row.reservationId, companyId },
          transaction,
        });
        if (!reservation || reservation.status !== "ACTIVE") {
          throw httpError(409, `Reservation #${row.reservationId} is not ACTIVE.`);
        }
        if (reservation.projectId !== project.id || reservation.warehouseId !== warehouse.id || reservation.itemId !== Number(row.itemId)) {
          throw httpError(400, "Linked reservation does not match item, warehouse, and project.");
        }
        const rem = round3(Number(reservation.qty) - Number(reservation.fulfilledQty));
        if (qty > rem + 0.0001) {
          throw httpError(400, `Issue qty (${qty}) exceeds reservation remaining qty (${rem}).`);
        }
      }

      lines.push({
        itemId: Number(row.itemId),
        reservationId: reservation ? reservation.id : null,
        qty,
        rate: 0,
        totalValue: 0,
      });
    }

    const issueNumber = await documentNumberService.next("MI", companyId, transaction);

    const issue = await MaterialIssue.create(
      {
        companyId,
        issueNumber,
        projectId: project.id,
        warehouseId: warehouse.id,
        issueDate: data.issueDate || documentNumberService.todayIST(),
        issuedTo: data.issuedTo ? String(data.issuedTo).trim().slice(0, 150) : null,
        remarks: data.remarks ? String(data.remarks).trim() : null,
        status: "DRAFT",
        createdBy: user.id,
        updatedBy: user.id,
      },
      { transaction }
    );

    await MaterialIssueItem.bulkCreate(
      lines.map((l) => ({ ...l, materialIssueId: issue.id })),
      { transaction }
    );

    await logActivity({
      entityType: "material_issue",
      entityId: issue.id,
      action: "CREATED",
      details: `Material Issue ${issueNumber} draft created for ${project.code || project.name}`,
      user,
      transaction,
    });

    return issue.id;
  });

const submitMaterialIssue = async (companyId, id, user) =>
  sequelize.transaction(async (transaction) => {
    const issue = await MaterialIssue.findOne({
      where: { id, companyId },
      include: [{ association: "items" }],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!issue) throw httpError(404, "Material Issue not found.");
    if (issue.status !== "DRAFT") {
      throw httpError(409, `Only DRAFT material issues can be submitted (current: ${issue.status}).`);
    }

    const settings = await inventorySettingsService.getOrCreateSettings(companyId, { transaction });
    const allowNegative = Boolean(settings.allowNegativeStock);

    // Check reserved stock protection for unlinked or partially linked lines
    for (const line of issue.items) {
      let reservation = null;
      if (line.reservationId) {
        reservation = await StockReservation.findOne({
          where: { id: line.reservationId, companyId },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (!reservation || reservation.status !== "ACTIVE") {
          throw httpError(409, `Linked reservation #${line.reservationId} is no longer ACTIVE.`);
        }
        const rem = round3(Number(reservation.qty) - Number(reservation.fulfilledQty));
        if (Number(line.qty) > rem + 0.0001) {
          throw httpError(409, `Issue qty (${line.qty}) exceeds reservation remaining (${rem}).`);
        }
      }

      if (!allowNegative) {
        const balance = await StockBalance.findOne({
          where: { companyId, itemId: line.itemId, warehouseId: issue.warehouseId },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        const onHand = round3(balance?.qty || 0);
        const otherReserved = await getActiveReservedQty({
          companyId,
          itemId: line.itemId,
          warehouseId: issue.warehouseId,
          excludeReservationId: reservation ? reservation.id : null,
          transaction,
        });
        const usable = round3(onHand - otherReserved);
        if (Number(line.qty) > usable + 0.0001) {
          throw httpError(
            409,
            `Insufficient unreserved stock for item #${line.itemId}: on-hand ${onHand}, reserved for other projects ${otherReserved}, usable ${Math.max(0, usable)}.`
          );
        }
      }

      if (reservation) {
        const nextFulfilled = round3(Number(reservation.fulfilledQty) + Number(line.qty));
        reservation.fulfilledQty = nextFulfilled;
        if (nextFulfilled >= Number(reservation.qty) - 0.0001) {
          reservation.status = "FULFILLED";
        }
        reservation.updatedBy = user.id;
        await reservation.save({ transaction });
      }
    }

    const ledgerEntries = await stockLedgerService.postEntries({
      companyId,
      transaction,
      createdBy: user.id,
      entries: issue.items.map((line) => ({
        itemId: line.itemId,
        warehouseId: issue.warehouseId,
        postingDate: issue.issueDate,
        qtyChange: -Math.abs(Number(line.qty)),
        voucherType: "MATERIAL_ISSUE",
        voucherId: issue.id,
        voucherItemId: line.id,
        voucherNo: issue.issueNumber,
        projectId: issue.projectId,
        remarks: `Issued to project #${issue.projectId}${issue.issuedTo ? ` (${issue.issuedTo})` : ""}`,
      })),
    });

    const ledgerByLine = new Map(ledgerEntries.map((le) => [le.voucherItemId, le]));
    for (const line of issue.items) {
      const le = ledgerByLine.get(line.id);
      if (le) {
        line.rate = le.incomingRate;
        line.totalValue = round2(Math.abs(Number(le.stockValueChange || 0)));
        await line.save({ transaction });
      }
    }

    issue.status = "SUBMITTED";
    issue.updatedBy = user.id;
    await issue.save({ transaction });

    const { ensureChallanOnIssue } = require("./deliveryChallanService");
    const challanNo = await ensureChallanOnIssue(issue, { companyId, transaction });

    try {
      const { syncIssueToSiteReceipt } = require("./executionMaterialService");
      await syncIssueToSiteReceipt({
        projectId: issue.projectId,
        companyId,
        issueId: issue.id,
        user,
        transaction,
      });
    } catch (err) {
      if (err.code !== "MODULE_NOT_FOUND") throw err;
    }

    await logActivity({
      entityType: "material_issue",
      entityId: issue.id,
      action: "SUBMITTED",
      details: `Material Issue ${issue.issueNumber} submitted, deducted from warehouse stock${challanNo ? ` (Delivery Challan ${challanNo})` : ""}`,
      user,
      transaction,
    });

    return issue.id;
  });

const cancelMaterialIssue = async (companyId, id, reason, user) =>
  sequelize.transaction(async (transaction) => {
    const issue = await MaterialIssue.findOne({
      where: { id, companyId },
      include: [{ association: "items" }],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!issue) throw httpError(404, "Material Issue not found.");
    if (issue.status === "CANCELLED") {
      throw httpError(409, "Material Issue is already cancelled.");
    }

    if (issue.status === "SUBMITTED") {
      if (ExecutionMaterialReceipt) {
        const linkedReceipts = await ExecutionMaterialReceipt.findAll({
          where: {
            projectId: issue.projectId,
            materialIssueId: issue.id,
            status: { [Op.notIn]: ["CANCELLED", "REJECTED"] },
          },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        for (const rc of linkedReceipts) {
          if (rc.status !== "PENDING_CHECK") {
            throw httpError(
              409,
              `Cannot cancel Material Issue: site receipt ${rc.receiptNo} is already ${rc.status}.`
            );
          }
          await rc.update({ status: "CANCELLED" }, { transaction });
        }
      }

      await stockLedgerService.reverseVoucher({
        companyId,
        voucherType: "MATERIAL_ISSUE",
        voucherId: issue.id,
        reversalPostingDate: documentNumberService.todayIST(),
        remarks: `Cancelled ${issue.issueNumber}: ${reason || ""}`.trim(),
        transaction,
        createdBy: user.id,
      });

      for (const line of issue.items) {
        if (line.reservationId) {
          const reservation = await StockReservation.findOne({
            where: { id: line.reservationId, companyId },
            transaction,
            lock: transaction.LOCK.UPDATE,
          });
          if (reservation) {
            reservation.fulfilledQty = Math.max(0, round3(Number(reservation.fulfilledQty) - Number(line.qty)));
            if (reservation.status === "FULFILLED" && reservation.fulfilledQty < Number(reservation.qty)) {
              reservation.status = "ACTIVE";
            }
            reservation.updatedBy = user.id;
            await reservation.save({ transaction });
          }
        }
      }
    }

    issue.status = "CANCELLED";
    issue.cancelReason = reason ? String(reason).trim().slice(0, 500) : "Cancelled";
    issue.updatedBy = user.id;
    await issue.save({ transaction });

    await logActivity({
      entityType: "material_issue",
      entityId: issue.id,
      action: "CANCELLED",
      details: `Material Issue ${issue.issueNumber} cancelled${issue.cancelReason ? `: ${issue.cancelReason}` : ""}`,
      user,
      transaction,
    });

    return issue.id;
  });

module.exports = {
  listReservations,
  createReservation,
  releaseReservation,
  listMaterialIssues,
  getMaterialIssueById,
  createMaterialIssue,
  submitMaterialIssue,
  cancelMaterialIssue,
};
