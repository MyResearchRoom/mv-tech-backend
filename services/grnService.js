const { Op } = require("sequelize");
const {
  sequelize,
  Grn,
  GrnItem,
  PurchaseOrder,
  PurchaseOrderItem,
  PurchaseRequisition,
  Warehouse,
  MasterList,
  MasterDropdownValue,
  StockLedgerEntry,
  StockReservation,
  ActivityLog,
} = require("../models");
const { httpError } = require("../utils/httpError");
const { toDataUrl } = require("../utils/getBase64File");
const { round3 } = require("../utils/gstCalc");
const { MASTER_TYPE_CODES } = require("../utils/constants");
const documentNumberService = require("./documentNumberService");
const warehouseService = require("./warehouseService");
const inventorySettingsService = require("./inventorySettingsService");
const stockLedgerService = require("./stockLedgerService");
const purchaseOrderService = require("./purchaseOrderService");
const { logActivity } = require("./activityLogService");
const { resolveSupplierProfile } = require("./financeProfileService");

const listGrns = async (
  companyId,
  { searchTerm = "", status, poId, fromDate, toDate, page = 1, limit = 10, isAll = false } = {}
) => {
  const where = { companyId };
  if (status && status !== "all") where.status = status;
  if (poId) where.poId = Number(poId);
  if (fromDate || toDate) {
    where.postingDate = {};
    if (fromDate) where.postingDate[Op.gte] = fromDate;
    if (toDate) where.postingDate[Op.lte] = toDate;
  }
  if (searchTerm) {
    const like = `%${searchTerm}%`;
    where[Op.or] = [
      { grnNumber: { [Op.like]: like } },
      { supplierChallanNo: { [Op.like]: like } },
      { "$purchaseOrder.po_number$": { [Op.like]: like } },
      { "$supplier.name$": { [Op.like]: like } },
    ];
  }

  const opts = {
    where,
    attributes: { exclude: ["document"] },
    include: [
      { association: "purchaseOrder", attributes: ["id", "poNumber", "status"], required: true },
      { association: "supplier", attributes: ["id", "supplierCode", "name"], required: true },
      { association: "acceptedWarehouse", attributes: ["id", "name", "code", "type"] },
      { association: "rejectedWarehouse", attributes: ["id", "name", "code", "type"] },
      { association: "items", attributes: ["id", "receivedQty", "acceptedQty", "rejectedQty", "rate"] },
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
    Grn.findAndCountAll(opts),
    Grn.findAll({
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

const getGrnById = async (companyId, id) => {
  const includes = [
    {
      association: "purchaseOrder",
      include: [
        { association: "requisition", attributes: ["id", "prNumber"] },
        { association: "project", attributes: ["id", ["code", "projectCode"], ["name", "projectName"]], required: false },
      ],
    },
    { association: "supplier" },
    { association: "receiver", attributes: ["id", "name", "email"], required: false },
    { association: "creator", attributes: ["id", "name", "email"], required: false },
    { association: "acceptedWarehouse", attributes: ["id", "name", "code", "type"] },
    { association: "rejectedWarehouse", attributes: ["id", "name", "code", "type"] },
    {
      association: "items",
      include: [
        { association: "item", attributes: ["id", "itemCode", "productName", "brand", "unit", "hsnCode"] },
        { association: "poItem" },
        { association: "rejectReasonMaster", attributes: ["id", "name"], required: false },
        { association: "acceptedWarehouse", attributes: ["id", "name", "code", "type"] },
        { association: "rejectedWarehouse", attributes: ["id", "name", "code", "type"] },
      ],
    },
  ];
  if (sequelize.models.PurchaseReturn) {
    includes.push({
      association: "purchaseReturns",
      attributes: ["id", "returnNumber", "returnDate", "status"],
      required: false,
    });
  }
  if (sequelize.models.StockReservation) {
    includes.push({
      association: "reservations",
      include: [
        { association: "warehouse", attributes: ["id", "name", "code", "type"] },
        { association: "project", attributes: ["id", ["code", "projectCode"], ["name", "projectName"]] },
      ],
      required: false,
    });
  }

  const grn = await Grn.findOne({ where: { id, companyId }, include: includes });
  if (!grn) throw httpError(404, "GRN not found.");

  const [ledgerEntries, activities, profile] = await Promise.all([
    StockLedgerEntry.findAll({
      where: { companyId, voucherType: "GRN", voucherId: grn.id },
      include: [
        { association: "item", attributes: ["id", "itemCode", "productName", "unit"] },
        { association: "warehouse", attributes: ["id", "name", "code", "type"] },
      ],
      order: [["id", "ASC"]],
    }),
    ActivityLog.findAll({
      where: { entityType: "grn", entityId: grn.id },
      order: [["createdAt", "DESC"]],
    }),
    resolveSupplierProfile(companyId),
  ]);

  const json = grn.toJSON();
  json.document = toDataUrl(json.document, json.documentContentType);
  json.ledgerEntries = ledgerEntries;
  json.activities = activities;
  json.companyProfile = profile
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
  return json;
};

const getPrefillFromPo = async (companyId, poId) => {
  await warehouseService.ensureDefaultWarehouses(companyId);
  const [{ po, lines }, warehouses, settings, rejectReasons] = await Promise.all([
    purchaseOrderService.getReceivableLines(companyId, poId),
    warehouseService.listWarehouses(companyId, { status: "ACTIVE" }),
    inventorySettingsService.getSettings(companyId),
    MasterDropdownValue.findAll({
      where: { typeCode: MASTER_TYPE_CODES.REJECTION_REASON },
      attributes: ["id", "name"],
      order: [["name", "ASC"]],
    }),
  ]);

  const defaultMain = warehouses.find((w) => w.type === "MAIN" && w.isDefault) || warehouses.find((w) => w.type === "MAIN");
  const defaultRejected =
    warehouses.find((w) => w.type === "REJECTED" && w.isDefault) || warehouses.find((w) => w.type === "REJECTED");

  return {
    po,
    lines,
    warehouses,
    defaultAcceptedWarehouseId: defaultMain?.id || null,
    defaultRejectedWarehouseId: defaultRejected?.id || null,
    settings,
    rejectReasons,
  };
};

const validateWarehouses = async ({
  companyId,
  acceptedWarehouseId,
  rejectedWarehouseId,
  requireRejected = false,
  transaction,
}) => {
  const accWh = await Warehouse.findOne({
    where: { id: acceptedWarehouseId, companyId, status: "ACTIVE" },
    transaction,
  });
  if (!accWh) throw httpError(400, "Accepted warehouse not found or inactive for this company.");
  if (accWh.type === "REJECTED") {
    throw httpError(400, "Accepted goods cannot be placed in a REJECTED/Quarantine warehouse.");
  }

  let rejWh = null;
  if (rejectedWarehouseId) {
    rejWh = await Warehouse.findOne({
      where: { id: rejectedWarehouseId, companyId, status: "ACTIVE" },
      transaction,
    });
    if (!rejWh) throw httpError(400, "Rejected warehouse not found or inactive for this company.");
    if (rejWh.type !== "REJECTED") {
      throw httpError(400, "Rejected goods must be routed to a REJECTED warehouse.");
    }
  } else if (requireRejected) {
    throw httpError(400, "Rejected warehouse is required when rejected quantity > 0.");
  }

  return { accWh, rejWh };
};

const validateAndBuildGrnLines = async ({
  companyId,
  po,
  poItemsById,
  items,
  defaultAcceptedWhId,
  defaultRejectedWhId,
  overReceiptPercent,
  transaction,
}) => {
  if (!Array.isArray(items) || items.length === 0) {
    throw httpError(400, "At least one GRN line is required.");
  }

  const reasonIds = [
    ...new Set(items.map((l) => l.rejectReasonId).filter((v) => v !== null && v !== undefined && v !== "").map(Number)),
  ];
  const reasonRows = reasonIds.length
    ? await MasterDropdownValue.findAll({
        where: { id: { [Op.in]: reasonIds }, typeCode: MASTER_TYPE_CODES.REJECTION_REASON },
        attributes: ["id", "name"],
        transaction,
      })
    : [];
  const validReasonIds = new Set(reasonRows.map((r) => r.id));

  const built = [];
  let totalReceived = 0;

  for (const line of items) {
    const poItem = poItemsById.get(Number(line.poItemId));
    if (!poItem) {
      throw httpError(400, `PO line #${line.poItemId} does not belong to PO ${po.poNumber}.`);
    }

    const receivedQty = round3(line.receivedQty);
    const acceptedQty = round3(line.acceptedQty ?? 0);
    const rejectedQty = round3(line.rejectedQty ?? 0);

    if (receivedQty < 0 || acceptedQty < 0 || rejectedQty < 0) {
      throw httpError(400, "Quantities cannot be negative.");
    }
    const orderedQty = round3(poItem.orderedQty);
    if (rejectedQty > orderedQty + 0.0001) {
      throw httpError(
        400,
        `Rejected qty (${rejectedQty}) cannot be greater than ordered qty (${orderedQty}) for "${poItem.description}".`
      );
    }

    if (Math.abs(round3(acceptedQty + rejectedQty) - receivedQty) > 0.0001) {
      throw httpError(
        400,
        `Accepted (${acceptedQty}) + Rejected (${rejectedQty}) must equal Received (${receivedQty}) for "${poItem.description}".`
      );
    }
    if (receivedQty === 0) continue;

    if (rejectedQty > 0) {
      const reasonId = Number(line.rejectReasonId);
      if (!reasonId || !validReasonIds.has(reasonId)) {
        throw httpError(400, `A valid Rejection Reason is required when rejected qty > 0 for "${poItem.description}".`);
      }
    }

    const maxAllowed = Math.max(
      0,
      round3(
        Number(poItem.orderedQty) * (1 + Number(overReceiptPercent || 0) / 100) -
          Number(poItem.acceptedQty) -
          Number(poItem.closedShortQty)
      )
    );
    if (receivedQty > maxAllowed + 0.0001) {
      throw httpError(
        400,
        `Received qty (${receivedQty}) exceeds allowed max (${maxAllowed}) with over-receipt tolerance (${overReceiptPercent}%) for "${poItem.description}".`
      );
    }

    const lineAccWhId = Number(line.acceptedWarehouseId || defaultAcceptedWhId);
    const lineRejWhId = line.rejectedWarehouseId
      ? Number(line.rejectedWarehouseId)
      : defaultRejectedWhId
        ? Number(defaultRejectedWhId)
        : null;
    await validateWarehouses({
      companyId,
      acceptedWarehouseId: lineAccWhId,
      rejectedWarehouseId: lineRejWhId,
      requireRejected: rejectedQty > 0,
      transaction,
    });

    totalReceived = round3(totalReceived + receivedQty);
    built.push({
      poItemId: poItem.id,
      itemId: poItem.itemId,
      orderedQty: poItem.orderedQty,
      previouslyReceived: poItem.acceptedQty,
      receivedQty,
      acceptedQty,
      rejectedQty,
      rejectReasonId: rejectedQty > 0 ? Number(line.rejectReasonId) : null,
      rejectRemarks: line.rejectRemarks ? String(line.rejectRemarks).trim().slice(0, 255) : null,
      rate: poItem.rate,
      acceptedWarehouseId: lineAccWhId,
      rejectedWarehouseId: lineRejWhId,
    });
  }

  if (totalReceived <= 0 || built.length === 0) {
    throw httpError(400, "At least one line must have received quantity greater than zero.");
  }

  return built;
};

const checkDuplicateChallan = async ({ companyId, supplierId, supplierChallanNo, excludeGrnId = null, transaction }) => {
  const where = {
    companyId,
    supplierId,
    supplierChallanNo: String(supplierChallanNo).trim(),
    status: { [Op.ne]: "CANCELLED" },
    ...(excludeGrnId ? { id: { [Op.ne]: excludeGrnId } } : {}),
  };
  const existing = await Grn.findOne({ where, attributes: ["id", "grnNumber"], transaction });
  if (existing) {
    throw httpError(
      409,
      `Duplicate challan number "${supplierChallanNo}" for this supplier (already used in ${existing.grnNumber}).`
    );
  }
};

const createDraft = async (companyId, data, file, user) =>
  sequelize.transaction(async (transaction) => {
    const po = await PurchaseOrder.findOne({
      where: { id: data.poId, companyId },
      include: [{ association: "items" }],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!po) throw httpError(404, "Purchase Order not found.");
    if (!["APPROVED", "PARTIALLY_RECEIVED"].includes(po.status)) {
      throw httpError(409, `PO ${po.poNumber} is in ${po.status} status and cannot receive goods.`);
    }

    await checkDuplicateChallan({
      companyId,
      supplierId: po.supplierId,
      supplierChallanNo: data.supplierChallanNo,
      transaction,
    });

    await validateWarehouses({
      companyId,
      acceptedWarehouseId: data.acceptedWarehouseId,
      rejectedWarehouseId: data.rejectedWarehouseId || null,
      transaction,
    });

    const settings = await inventorySettingsService.getOrCreateSettings(companyId, { transaction, userId: user.id });
    const poItemsById = new Map(po.items.map((i) => [i.id, i]));

    const lines = await validateAndBuildGrnLines({
      companyId,
      po,
      poItemsById,
      items: data.items,
      defaultAcceptedWhId: data.acceptedWarehouseId,
      defaultRejectedWhId: data.rejectedWarehouseId,
      overReceiptPercent: settings.overReceiptPercent,
      transaction,
    });

    const grnNumber = await documentNumberService.next("GRN", companyId, transaction);

    const grn = await Grn.create(
      {
        companyId,
        grnNumber,
        poId: po.id,
        supplierId: po.supplierId,
        postingDate: data.postingDate || documentNumberService.todayIST(),
        supplierChallanNo: String(data.supplierChallanNo).trim(),
        challanDate: data.challanDate || null,
        vehicleNo: data.vehicleNo ? String(data.vehicleNo).trim() : null,
        receivedBy: data.receivedBy || user.id,
        acceptedWarehouseId: data.acceptedWarehouseId,
        rejectedWarehouseId: data.rejectedWarehouseId ? Number(data.rejectedWarehouseId) : null,
        status: "DRAFT",
        remarks: data.remarks ? String(data.remarks).trim() : null,
        document: file ? file.buffer : null,
        documentContentType: file ? file.mimetype : null,
        createdBy: user.id,
        updatedBy: user.id,
      },
      { transaction }
    );

    await GrnItem.bulkCreate(
      lines.map((l) => ({ ...l, grnId: grn.id })),
      { transaction }
    );

    await logActivity({
      entityType: "grn",
      entityId: grn.id,
      action: "CREATED",
      details: `GRN ${grnNumber} draft created against PO ${po.poNumber}`,
      user,
      transaction,
    });

    return grn.id;
  });

const updateDraft = async (companyId, id, data, file, user) =>
  sequelize.transaction(async (transaction) => {
    const grn = await Grn.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!grn) throw httpError(404, "GRN not found.");
    if (grn.status !== "DRAFT") {
      throw httpError(409, "Only DRAFT GRNs can be edited. Submitted GRNs are immutable.");
    }

    const po = await PurchaseOrder.findOne({
      where: { id: grn.poId, companyId },
      include: [{ association: "items" }],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!po || !["APPROVED", "PARTIALLY_RECEIVED"].includes(po.status)) {
      throw httpError(409, "Associated PO is not open for receiving.");
    }

    const challanNo = data.supplierChallanNo !== undefined ? data.supplierChallanNo : grn.supplierChallanNo;
    await checkDuplicateChallan({
      companyId,
      supplierId: grn.supplierId,
      supplierChallanNo: challanNo,
      excludeGrnId: grn.id,
      transaction,
    });

    const acceptedWhId = data.acceptedWarehouseId ?? grn.acceptedWarehouseId;
    const rejectedWhId =
      data.rejectedWarehouseId !== undefined
        ? data.rejectedWarehouseId
          ? Number(data.rejectedWarehouseId)
          : null
        : grn.rejectedWarehouseId;
    await validateWarehouses({
      companyId,
      acceptedWarehouseId: acceptedWhId,
      rejectedWarehouseId: rejectedWhId,
      transaction,
    });

    grn.postingDate = data.postingDate ?? grn.postingDate;
    grn.supplierChallanNo = String(challanNo).trim();
    if (data.challanDate !== undefined) grn.challanDate = data.challanDate || null;
    if (data.vehicleNo !== undefined) grn.vehicleNo = data.vehicleNo ? String(data.vehicleNo).trim() : null;
    if (data.remarks !== undefined) grn.remarks = data.remarks ? String(data.remarks).trim() : null;
    grn.acceptedWarehouseId = acceptedWhId;
    grn.rejectedWarehouseId = rejectedWhId;
    if (file) {
      grn.document = file.buffer;
      grn.documentContentType = file.mimetype;
    }
    grn.updatedBy = user.id;
    await grn.save({ transaction });

    if (Array.isArray(data.items)) {
      const settings = await inventorySettingsService.getOrCreateSettings(companyId, { transaction, userId: user.id });
      const poItemsById = new Map(po.items.map((i) => [i.id, i]));
      const lines = await validateAndBuildGrnLines({
        companyId,
        po,
        poItemsById,
        items: data.items,
        defaultAcceptedWhId: acceptedWhId,
        defaultRejectedWhId: rejectedWhId,
        overReceiptPercent: settings.overReceiptPercent,
        transaction,
      });
      await GrnItem.destroy({ where: { grnId: grn.id }, transaction });
      await GrnItem.bulkCreate(
        lines.map((l) => ({ ...l, grnId: grn.id })),
        { transaction }
      );
    }

    await logActivity({
      entityType: "grn",
      entityId: grn.id,
      action: "UPDATED",
      details: `GRN ${grn.grnNumber} draft updated`,
      user,
      transaction,
    });

    return grn.id;
  });

const submit = async (companyId, id, user) =>
  sequelize.transaction(async (transaction) => {
    const grn = await Grn.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!grn) throw httpError(404, "GRN not found.");
    if (grn.status !== "DRAFT") {
      throw httpError(409, `GRN ${grn.grnNumber} is already ${grn.status}.`);
    }

    // Lock PO and PO lines first to prevent concurrent over-receipt
    const po = await PurchaseOrder.findOne({
      where: { id: grn.poId, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!po || !["APPROVED", "PARTIALLY_RECEIVED"].includes(po.status)) {
      throw httpError(409, `PO is in ${po?.status || "unknown"} status and cannot accept receipts.`);
    }

    const poItems = await PurchaseOrderItem.findAll({
      where: { poId: po.id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    const poItemsById = new Map(poItems.map((i) => [i.id, i]));

    let effectiveProjectId = po.projectId || null;
    if (!effectiveProjectId && po.prId) {
      const linkedPr = await PurchaseRequisition.findOne({
        where: { id: po.prId, companyId },
        attributes: ["id", "projectId"],
        transaction,
      });
      effectiveProjectId = linkedPr?.projectId || null;
    }

    await checkDuplicateChallan({
      companyId,
      supplierId: grn.supplierId,
      supplierChallanNo: grn.supplierChallanNo,
      excludeGrnId: grn.id,
      transaction,
    });

    await validateWarehouses({
      companyId,
      acceptedWarehouseId: grn.acceptedWarehouseId,
      rejectedWarehouseId: grn.rejectedWarehouseId,
      transaction,
    });

    const grnItems = await GrnItem.findAll({
      where: { grnId: grn.id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (grnItems.length === 0) {
      throw httpError(400, "Cannot submit a GRN with no line items.");
    }

    const settings = await inventorySettingsService.getOrCreateSettings(companyId, { transaction, userId: user.id });

    // Re-validate every line under row lock
    const ledgerEntries = [];
    for (const line of grnItems) {
      const poItem = poItemsById.get(line.poItemId);
      if (!poItem) throw httpError(400, `PO line #${line.poItemId} no longer exists.`);

      const receivedQty = round3(line.receivedQty);
      const acceptedQty = round3(line.acceptedQty);
      const rejectedQty = round3(line.rejectedQty);

      const orderedQty = round3(poItem.orderedQty);
      if (rejectedQty > orderedQty + 0.0001) {
        throw httpError(
          409,
          `Rejected qty (${rejectedQty}) cannot be greater than ordered qty (${orderedQty}) for "${poItem.description}".`
        );
      }
      if (receivedQty <= 0 || Math.abs(round3(acceptedQty + rejectedQty) - receivedQty) > 0.0001) {
        throw httpError(400, "Invalid accepted/rejected split on GRN line.");
      }
      if (rejectedQty > 0 && !line.rejectReasonId) {
        throw httpError(400, "Rejection reason is required when rejected qty > 0.");
      }

      const maxAllowed = Math.max(
        0,
        round3(
          Number(poItem.orderedQty) * (1 + Number(settings.overReceiptPercent || 0) / 100) -
            Number(poItem.acceptedQty) -
            Number(poItem.closedShortQty)
        )
      );
      if (receivedQty > maxAllowed + 0.0001) {
        throw httpError(
          409,
          `Received qty (${receivedQty}) exceeds allowed max (${maxAllowed}) with over-receipt tolerance (${settings.overReceiptPercent}%) for "${poItem.description}".`
        );
      }

      await validateWarehouses({
        companyId,
        acceptedWarehouseId: line.acceptedWarehouseId,
        rejectedWarehouseId: line.rejectedWarehouseId,
        requireRejected: rejectedQty > 0,
        transaction,
      });

      if (acceptedQty > 0) {
        ledgerEntries.push({
          itemId: line.itemId,
          warehouseId: line.acceptedWarehouseId,
          postingDate: grn.postingDate,
          qtyChange: acceptedQty,
          incomingRate: Number(line.rate),
          voucherType: "GRN",
          voucherId: grn.id,
          voucherItemId: line.id,
          voucherNo: grn.grnNumber,
          projectId: effectiveProjectId,
          remarks: `Accepted via ${grn.grnNumber} (PO ${po.poNumber})`,
        });
      }

      if (rejectedQty > 0) {
        ledgerEntries.push({
          itemId: line.itemId,
          warehouseId: line.rejectedWarehouseId,
          postingDate: grn.postingDate,
          qtyChange: rejectedQty,
          incomingRate: Number(line.rate),
          voucherType: "GRN",
          voucherId: grn.id,
          voucherItemId: line.id,
          voucherNo: grn.grnNumber,
          projectId: effectiveProjectId,
          remarks: `Rejected / Quarantined via ${grn.grnNumber}${line.rejectRemarks ? `: ${line.rejectRemarks}` : ""}`,
        });
      }

      line.previouslyReceived = poItem.acceptedQty;
      await line.save({ transaction });

      poItem.receivedQty = round3(Number(poItem.receivedQty) + receivedQty);
      poItem.acceptedQty = round3(Number(poItem.acceptedQty) + acceptedQty);
      poItem.rejectedQty = round3(Number(poItem.rejectedQty) + rejectedQty);
      await poItem.save({ transaction });
    }

    await stockLedgerService.postEntries({
      companyId,
      entries: ledgerEntries,
      transaction,
      createdBy: user.id,
    });

    // Auto-reserve accepted stock for the linked project so it reflects in Reservations & Stock Overview
    if (effectiveProjectId && settings.autoReserveProjectStock !== false && StockReservation) {
      const acceptedByWhAndItem = new Map();
      for (const line of grnItems) {
        const accQty = round3(line.acceptedQty);
        if (!(accQty > 0)) continue;
        const key = `${line.acceptedWarehouseId}:${line.itemId}`;
        acceptedByWhAndItem.set(key, {
          warehouseId: line.acceptedWarehouseId,
          itemId: line.itemId,
          qty: round3((acceptedByWhAndItem.get(key)?.qty || 0) + accQty),
        });
      }

      if (acceptedByWhAndItem.size > 0) {
        const itemIds = [...new Set([...acceptedByWhAndItem.values()].map((v) => v.itemId))];
        const stockItems = await MasterList.findAll({
          where: { id: { [Op.in]: itemIds }, isStockItem: true },
          attributes: ["id", "productName"],
          transaction,
        });
        const stockItemMap = new Map(stockItems.map((m) => [m.id, m]));

        for (const entry of acceptedByWhAndItem.values()) {
          const masterItem = stockItemMap.get(entry.itemId);
          if (!masterItem) continue;
          const reservation = await StockReservation.create(
            {
              companyId,
              itemId: entry.itemId,
              warehouseId: entry.warehouseId,
              projectId: effectiveProjectId,
              sourceGrnId: grn.id,
              qty: entry.qty,
              fulfilledQty: 0,
              status: "ACTIVE",
              remarks: `Auto-reserved from ${grn.grnNumber} (PO ${po.poNumber})`,
              createdBy: user.id,
              updatedBy: user.id,
            },
            { transaction }
          );
          await logActivity({
            entityType: "stock_reservation",
            entityId: reservation.id,
            action: "CREATED",
            details: `Auto-reserved ${entry.qty} x ${masterItem.productName} from ${grn.grnNumber} for project #${effectiveProjectId}`,
            user,
            transaction,
          });
        }
      }
    }

    await purchaseOrderService.recalculateStatus(po, transaction);

    grn.status = "SUBMITTED";
    grn.submittedAt = new Date();
    grn.updatedBy = user.id;
    await grn.save({ transaction });

    await logActivity({
      entityType: "grn",
      entityId: grn.id,
      action: "SUBMITTED",
      details: `GRN ${grn.grnNumber} submitted; posted ${ledgerEntries.length} ledger entry(ies)`,
      user,
      transaction,
    });

    return grn.id;
  });

const cancel = async (companyId, id, reason, user) =>
  sequelize.transaction(async (transaction) => {
    const grn = await Grn.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!grn) throw httpError(404, "GRN not found.");
    if (grn.status !== "SUBMITTED") {
      throw httpError(409, "Only SUBMITTED GRNs can be cancelled.");
    }

    // Block if referenced by non-cancelled purchase return
    if (sequelize.models.PurchaseReturn) {
      const returnsCount = await sequelize.models.PurchaseReturn.count({
        where: { grnId: grn.id, status: { [Op.ne]: "CANCELLED" } },
        transaction,
      });
      if (returnsCount > 0) {
        throw httpError(409, "Cannot cancel GRN because active purchase return(s) reference this GRN.");
      }
    }

    const grnItems = await GrnItem.findAll({
      where: { grnId: grn.id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (grnItems.some((i) => Number(i.returnedFromAcceptedQty) > 0 || Number(i.returnedFromRejectedQty) > 0)) {
      throw httpError(409, "Cannot cancel GRN because goods from this GRN have already been returned.");
    }
    if (grnItems.some((i) => Number(i.billedQty) > 0)) {
      throw httpError(409, "Cannot cancel GRN because it has already been billed on an approved Supplier Invoice.");
    }

    // Also block if any non-cancelled (including DRAFT / ON_HOLD) invoice item points at any grn_item of this GRN
    if (sequelize.models.PurchaseInvoiceItem && sequelize.models.PurchaseInvoice) {
      const grnItemIds = grnItems.map((i) => i.id);
      if (grnItemIds.length > 0) {
        const linkedInvoiceItems = await sequelize.models.PurchaseInvoiceItem.count({
          where: { grnItemId: { [Op.in]: grnItemIds } },
          include: [
            {
              association: "invoice",
              where: { status: { [Op.ne]: "CANCELLED" } },
              required: true,
            },
          ],
          transaction,
        });
        if (linkedInvoiceItems > 0) {
          throw httpError(409, "Cannot cancel GRN because a non-cancelled Supplier Invoice references it.");
        }
      }
    }

    const po = await PurchaseOrder.findOne({
      where: { id: grn.poId, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    const poItems = await PurchaseOrderItem.findAll({
      where: { poId: po.id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    const poItemsById = new Map(poItems.map((i) => [i.id, i]));

    // Release unfulfilled auto-reservations created by this GRN (or block cancel if already issued)
    if (StockReservation) {
      const autoReservations = await StockReservation.findAll({
        where: {
          companyId,
          [Op.or]: [
            { sourceGrnId: grn.id },
            { remarks: { [Op.like]: `Auto-reserved from ${grn.grnNumber} (%` } },
          ],
          status: { [Op.ne]: "RELEASED" },
        },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (autoReservations.some((r) => Number(r.fulfilledQty || 0) > 0)) {
        throw httpError(
          409,
          "Cannot cancel GRN because project-reserved stock from this GRN has already been issued via Material Issue."
        );
      }
      for (const r of autoReservations) {
        r.status = "RELEASED";
        r.remarks = `${r.remarks} — Released on cancellation of ${grn.grnNumber}`;
        r.updatedBy = user.id;
        await r.save({ transaction });
      }
    }

    // Reverse ledger entries (will throw 409 if stock is no longer available and negative stock is disabled)
    await stockLedgerService.reverseVoucher({
      companyId,
      voucherType: "GRN",
      voucherId: grn.id,
      reversalPostingDate: documentNumberService.todayIST(),
      remarks: `GRN ${grn.grnNumber} cancelled${reason ? `: ${reason}` : ""}`,
      transaction,
      createdBy: user.id,
    });

    for (const line of grnItems) {
      const poItem = poItemsById.get(line.poItemId);
      if (poItem) {
        poItem.receivedQty = Math.max(0, round3(Number(poItem.receivedQty) - Number(line.receivedQty)));
        poItem.acceptedQty = Math.max(0, round3(Number(poItem.acceptedQty) - Number(line.acceptedQty)));
        poItem.rejectedQty = Math.max(0, round3(Number(poItem.rejectedQty) - Number(line.rejectedQty)));
        await poItem.save({ transaction });
      }
    }

    await purchaseOrderService.recalculateStatus(po, transaction);

    grn.status = "CANCELLED";
    grn.cancelledAt = new Date();
    grn.cancelReason = reason ? String(reason).trim().slice(0, 500) : "Cancelled by Admin";
    grn.updatedBy = user.id;
    await grn.save({ transaction });

    await logActivity({
      entityType: "grn",
      entityId: grn.id,
      action: "CANCELLED",
      details: `GRN ${grn.grnNumber} cancelled: ${grn.cancelReason}`,
      user,
      transaction,
    });

    return grn.id;
  });

module.exports = {
  listGrns,
  getGrnById,
  getPrefillFromPo,
  createDraft,
  updateDraft,
  submit,
  cancel,
};
