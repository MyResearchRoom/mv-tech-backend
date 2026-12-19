const { Op, literal } = require("sequelize");
const { matchedData } = require("express-validator");
const { sequelize, MasterList, MasterListPhoto } = require("../models");
const { validateQueryParams } = require("../utils/validateQueryParams");
const { toDataUrl } = require("../utils/getBase64File");
const { MAX_ITEM_PHOTOS } = require("../middlewares/upload");
const {
  MASTER_LIST_UPDATABLE_FIELDS,
  MASTER_LIST_NUMBER_FIELDS,
  MASTER_LIST_DIRECT_FIELDS,
} = require("../middlewares/masterListValidation");
const { parseMasterListWorkbook, buildMasterListTemplate } = require("../utils/masterListExcel");

const { masterListKey } = require("../utils/masterListKey");

const ITEM_CODE_PREFIX = "Item-";
const MAX_CREATE_ATTEMPTS = 3;

const CREATED_BY_INCLUDE = {
  association: "createdByUser",
  attributes: ["id", "name", "email"],
  required: false,
};

const PHOTO_ADDED_BY_INCLUDE = {
  association: "addedByUser",
  attributes: ["id", "name", "email"],
  required: false,
};

const PHOTO_META_INCLUDE = {
  association: "photos",
  attributes: ["id", "photoContentType", "addedBy", "createdAt", "updatedAt"],
  include: [PHOTO_ADDED_BY_INCLUDE],
  required: false,
  separate: true,
  order: [["id", "ASC"]],
};

const PHOTO_FULL_INCLUDE = {
  ...PHOTO_META_INCLUDE,
  attributes: ["id", "photo", "photoContentType", "addedBy", "createdAt", "updatedAt"],
};

const httpError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);


const clean = (value) => {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === "string") return value.trim() || null;
  return value;
};

const describeItem = ({ productName, brand, modelNumber }) =>
  [productName, brand, modelNumber && `model ${modelNumber}`].filter(Boolean).join(", ");

// An item is unique by product name + brand + model number (utils/masterListKey.js).
const assertItemIsNew = async (itemKey, { exceptId, transaction } = {}) => {
  const existing = await MasterList.findOne({
    where: { itemKey, ...(exceptId ? { id: { [Op.ne]: exceptId } } : {}) },
    attributes: ["itemCode", "productName", "brand", "modelNumber"],
    transaction,
  });
  if (!existing) return;
  throw httpError(
    409,
    `This item already exists as ${existing.itemCode} (${describeItem(existing)}). ` +
      (exceptId
        ? "Use a different product name, brand or model number."
        : "Edit that item, or enter a different model number if it is another model.")
  );
};

const isDuplicateItemError = (error) =>
  error.name === "SequelizeUniqueConstraintError" &&
  /item_?key/i.test(`${(error.errors || []).map((e) => e.path).join()} ${error.parent?.sqlMessage || ""}`);

const DUPLICATE_ITEM_MESSAGE = "An item with the same product name, brand and model number was just added. Refresh the list and check it.";

const serializeMasterList = (record) => {
  const data = record.toJSON();
  delete data.itemKey;
  if (Array.isArray(data.photos)) {
    data.photos = data.photos.map((photo) =>
      photo.photo === undefined
        ? photo
        : { ...photo, photo: toDataUrl(photo.photo, photo.photoContentType) }
    );
  }
  return data;
};

const savePhotos = (masterListId, files, userId, transaction) =>
  MasterListPhoto.bulkCreate(
    files.map((file) => ({
      masterListId,
      photo: file.buffer,
      photoContentType: file.mimetype,
      addedBy: userId,
    })),
    { transaction }
  );


const formatItemCode = (number) => `${ITEM_CODE_PREFIX}${String(number).padStart(2, "0")}`;

const getNextItemNumber = async (transaction) => {
  const last = await MasterList.findOne({
    attributes: ["id", "itemCode"],
    where: { itemCode: { [Op.regexp]: `^${ITEM_CODE_PREFIX}[0-9]+$` } },
    order: [[literal(`CAST(SUBSTRING(\`itemCode\`, ${ITEM_CODE_PREFIX.length + 1}) AS UNSIGNED)`), "DESC"]],
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  return last ? Number(last.itemCode.slice(ITEM_CODE_PREFIX.length)) + 1 : 1;
};

const generateItemCode = async (transaction) => formatItemCode(await getNextItemNumber(transaction));

const isRetryableCreateError = (error) =>
  (error.name === "SequelizeUniqueConstraintError" &&
    (error.errors || []).some((e) => e.path === "itemCode" || /itemCode/i.test(e.path || ""))) ||
  error.parent?.code === "ER_LOCK_DEADLOCK";

exports.addMasterList = async (req, res) => {
  const input = matchedData(req, { locations: ["body"] });

  try {
    let record;
    
    for (let attempt = 1; ; attempt += 1) {
      try {
        record = await sequelize.transaction(async (transaction) => {
          const itemKey = masterListKey(input);
          await assertItemIsNew(itemKey, { transaction });
          const itemCode = await generateItemCode(transaction);

          const created = await MasterList.create(
            {
              itemCode,
              itemKey,
              productName: input.productName.trim(),
              brand: input.brand.trim(),
              hsnCode: clean(input.hsnCode) ?? null,
              productCategory: clean(input.productCategory) ?? null,
              gstRate: input.gstRate ?? null,
              unit: clean(input.unit) ?? null,
              itemGroup: clean(input.itemGroup) ?? null,
              itemType: clean(input.itemType) ?? null,
              modelNumber: clean(input.modelNumber) ?? null,
              isStockItem: input.isStockItem !== undefined ? Boolean(input.isStockItem) : true,
              reorderLevel: input.reorderLevel ?? 0,
              reorderQty: input.reorderQty ?? null,
              defaultPurchaseRate: input.defaultPurchaseRate ?? null,
              valuationMethod: input.valuationMethod || "WEIGHTED_AVG",
              labourAndInstallationCharges: input.labourAndInstallationCharges ?? 0,
              gstForLabourAndInstallationCharges: input.gstForLabourAndInstallationCharges ?? 0,
              createdBy: req.user.id,
            },
            { transaction }
          );

       
          if (req.files && req.files.length > 0) {
            await savePhotos(created.id, req.files, req.user.id, transaction);
          }

          return created;
        });
        break;
      } catch (error) {
        if (attempt < MAX_CREATE_ATTEMPTS && isRetryableCreateError(error)) continue;
        throw error;
      }
    }

    return res.status(201).json({
      success: true,
      message: "Master list item created successfully.",
      data: serializeMasterList(record),
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }

    if (error.name === "SequelizeUniqueConstraintError") {
      return res.status(409).json({
        success: false,
        message: isDuplicateItemError(error) ? DUPLICATE_ITEM_MESSAGE : "Item code conflict. Please try again.",
      });
    }

    if (error.name === "SequelizeValidationError") {
      return res.status(400).json({
        success: false,
        message: "Master list details are invalid.",
        errors: error.errors.map((e) => e.message),
      });
    }

    console.error("Add Master List Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to create master list item.",
    });
  }
};


exports.bulkAddMasterList = async (req, res) => {
  try {
    const { rows, errors } = await parseMasterListWorkbook(req.file.buffer);

    if (errors.length > 0) {
      return res.status(400).json({
        success: false,
        message: `${errors.length} row(s) have errors. Nothing was saved. Fix them and upload again.`,
        errors,
      });
    }

    if (rows.length === 0) {
      return res.status(400).json({
        success: false,
        message: "The Excel file has no data rows.",
      });
    }

    // Rows that repeat an earlier row of the file, or an item that already exists, are skipped.
    let created;
    let skipped;
    for (let attempt = 1; ; attempt += 1) {
      try {
        created = await sequelize.transaction(async (transaction) => {
          const keyed = rows.map((row) => ({ ...row, itemKey: masterListKey(row.data) }));
          const existing = await MasterList.findAll({
            where: { itemKey: [...new Set(keyed.map((row) => row.itemKey))] },
            attributes: ["itemKey", "itemCode"],
            transaction,
          });
          const codeByKey = new Map(existing.map((item) => [item.itemKey, item.itemCode]));
          const firstRowByKey = new Map();
          const newRows = [];
          skipped = [];
          keyed.forEach((row) => {
            const name = describeItem(row.data);
            if (codeByKey.has(row.itemKey)) {
              skipped.push({ row: row.rowNumber, errors: [`${name} already exists as ${codeByKey.get(row.itemKey)}.`] });
            } else if (firstRowByKey.has(row.itemKey)) {
              skipped.push({ row: row.rowNumber, errors: [`${name} is the same item as row ${firstRowByKey.get(row.itemKey)}.`] });
            } else {
              firstRowByKey.set(row.itemKey, row.rowNumber);
              newRows.push(row);
            }
          });
          if (!newRows.length) return [];

          let next = await getNextItemNumber(transaction);
          const records = newRows.map(({ data, itemKey, rowNumber }) => ({
            rowNumber, // for the response only
            itemKey,
            itemCode: formatItemCode(next++),
            productName: data.productName,
            brand: data.brand,
            hsnCode: data.hsnCode ?? null,
            productCategory: data.productCategory ?? null,
            gstRate: data.gstRate ?? null,
            unit: data.unit ?? null,
            itemGroup: data.itemGroup ?? null,
            itemType: data.itemType ?? null,
            modelNumber: data.modelNumber ?? null,
            isStockItem: data.isStockItem ?? true,
            reorderLevel: data.reorderLevel ?? 0,
            reorderQty: data.reorderQty ?? null,
            defaultPurchaseRate: data.defaultPurchaseRate ?? null,
            valuationMethod: data.valuationMethod || "WEIGHTED_AVG",
            labourAndInstallationCharges: data.labourAndInstallationCharges ?? 0,
            gstForLabourAndInstallationCharges: data.gstForLabourAndInstallationCharges ?? 0,
            createdBy: req.user.id,
          }));
          await MasterList.bulkCreate(records.map(({ rowNumber, ...record }) => record), { transaction, validate: true });
          return records;
        });
        break;
      } catch (error) {
        if (attempt < MAX_CREATE_ATTEMPTS && isRetryableCreateError(error)) continue;
        throw error;
      }
    }

    if (!created.length) {
      return res.status(409).json({
        success: false,
        message: "Nothing was added: every item in this file already exists in the Item Master.",
        errors: skipped,
      });
    }

    return res.status(201).json({
      success: true,
      message:
        `${created.length} master list item(s) imported successfully.` +
        (skipped.length ? ` ${skipped.length} row(s) skipped because the item already exists.` : ""),
      data: {
        importedCount: created.length,
        skippedCount: skipped.length,
        skipped,
        firstItemCode: created[0].itemCode,
        lastItemCode: created[created.length - 1].itemCode,
        items: created.map((record) => ({
          row: record.rowNumber,
          itemCode: record.itemCode,
          productName: record.productName,
          brand: record.brand,
        })),
      },
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }

    if (error.name === "SequelizeUniqueConstraintError") {
      return res.status(409).json({
        success: false,
        message: isDuplicateItemError(error) ? DUPLICATE_ITEM_MESSAGE : "Item code conflict. Please try again.",
      });
    }

    if (error.name === "AggregateError" || error.name === "SequelizeValidationError") {
      return res.status(400).json({
        success: false,
        message: "Some rows in the Excel file are invalid. Nothing was saved.",
      });
    }

    console.error("Bulk Add Master List Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to import master list.",
    });
  }
};

exports.downloadMasterListTemplate = async (req, res) => {
  try {
    const buffer = await buildMasterListTemplate();
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader("Content-Disposition", 'attachment; filename="master-list-template.xlsx"');
    return res.status(200).send(Buffer.from(buffer));
  } catch (error) {
    console.error("Download Master List Template Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to generate the template.",
    });
  }
};

exports.getAllMasterList = async (req, res) => {
  try {
    const { page, limit, offset, searchTerm, isAll } = validateQueryParams(req.query);
    const filters = matchedData(req, { locations: ["query"] });
    const where = { duplicateOfId: null }; // old duplicates stay hidden

    if (searchTerm) {
      const like = `%${searchTerm}%`;
      where[Op.or] = [
        { itemCode: { [Op.like]: like } },
        { productName: { [Op.like]: like } },
        { brand: { [Op.like]: like } },
        { hsnCode: { [Op.like]: like } },
        { productCategory: { [Op.like]: like } },
        { unit: { [Op.like]: like } },
        { itemGroup: { [Op.like]: like } },
        { itemType: { [Op.like]: like } },
        { modelNumber: { [Op.like]: like } },
      ];
    }

    ["brand", "productCategory", "itemGroup", "itemType", "unit"].forEach((field) => {
      if (filters[field]) where[field] = filters[field];
    });

    const queryOptions = {
      where,
      include: [CREATED_BY_INCLUDE, PHOTO_META_INCLUDE],
      order: [["createdAt", "DESC"], ["id", "DESC"]],
      distinct: true,
    };

    if (!isAll) {
      queryOptions.limit = limit;
      queryOptions.offset = offset;
    }

    const { rows, count } = await MasterList.findAndCountAll(queryOptions);

    return res.status(200).json({
      success: true,
      message: "Master list fetched successfully.",
      data: rows.map(serializeMasterList),
      pagination: {
        totalRecords: count,
        totalPages: isAll ? (count > 0 ? 1 : 0) : Math.ceil(count / limit),
        currentPage: isAll ? 1 : page,
        itemsPerPage: isAll ? count : limit,
        isAll,
      },
    });
  } catch (error) {
    console.error("Get All Master List Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to get master list.",
    });
  }
};

exports.getMasterListById = async (req, res) => {
  try {
    const record = await MasterList.findByPk(req.params.id, {
      include: [CREATED_BY_INCLUDE, PHOTO_FULL_INCLUDE],
    });

    if (!record) {
      return res.status(404).json({
        success: false,
        message: "Master list item not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Master list item fetched successfully.",
      data: serializeMasterList(record),
    });
  } catch (error) {
    console.error("Get Master List By ID Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to get master list item.",
    });
  }
};

exports.updateMasterList = async (req, res) => {
  try {
    const updates = matchedData(req, { locations: ["body"] });
    const newPhotos = req.files || [];
    const removePhotoIds = updates.removePhotoIds || [];

    const record = await sequelize.transaction(async (transaction) => {
      const item = await MasterList.findByPk(req.params.id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!item) return null;

      MASTER_LIST_UPDATABLE_FIELDS.forEach((field) => {
        if (!has(updates, field)) return;
        if (field === "productName" || field === "brand") item[field] = updates[field].trim();
        // numbers are already parsed by the validation (labour fields: empty -> 0)
        else if (MASTER_LIST_NUMBER_FIELDS.includes(field) || MASTER_LIST_DIRECT_FIELDS.includes(field)) {
          item[field] = updates[field];
        }
        else item[field] = clean(updates[field]);
      });
      // a hidden duplicate has no key of its own
      if (!item.duplicateOfId) {
        const itemKey = masterListKey(item);
        if (itemKey !== item.itemKey) {
          await assertItemIsNew(itemKey, { exceptId: item.id, transaction });
          item.itemKey = itemKey;
        }
      }
      await item.save({ transaction });

      if (removePhotoIds.length > 0) {
        const owned = await MasterListPhoto.findAll({
          attributes: ["id"],
          where: { id: removePhotoIds, masterListId: item.id },
          transaction,
        });
        if (owned.length !== removePhotoIds.length) {
          const ownedIds = owned.map((p) => p.id);
          const missing = removePhotoIds.filter((id) => !ownedIds.includes(id));
          throw httpError(400, `Photo ID(s) ${missing.join(", ")} do not belong to this item.`);
        }
        await MasterListPhoto.destroy({
          where: { id: removePhotoIds, masterListId: item.id },
          transaction,
        });
      }

      if (newPhotos.length > 0) {
        const existing = await MasterListPhoto.count({
          where: { masterListId: item.id },
          transaction,
        });
        if (existing + newPhotos.length > MAX_ITEM_PHOTOS) {
          throw httpError(
            400,
            `An item can have at most ${MAX_ITEM_PHOTOS} photos. It has ${existing}, so you can add ${Math.max(MAX_ITEM_PHOTOS - existing, 0)} more.`
          );
        }
        await savePhotos(item.id, newPhotos, req.user.id, transaction);
      }

      await item.reload({
        include: [CREATED_BY_INCLUDE, PHOTO_META_INCLUDE],
        transaction,
      });
      return item;
    });

    if (!record) {
      return res.status(404).json({
        success: false,
        message: "Master list item not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Master list item updated successfully.",
      data: serializeMasterList(record),
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }

    if (error.name === "SequelizeValidationError") {
      return res.status(400).json({
        success: false,
        message: "Master list details are invalid.",
        errors: error.errors.map((e) => e.message),
      });
    }

    if (isDuplicateItemError(error)) {
      return res.status(409).json({ success: false, message: DUPLICATE_ITEM_MESSAGE });
    }

    console.error("Update Master List Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update master list item.",
    });
  }
};

exports.deleteMasterList = async (req, res) => {
  try {
    const record = await MasterList.findByPk(req.params.id, { attributes: ["id"] });
    if (!record) {
      return res.status(404).json({
        success: false,
        message: "Master list item not found.",
      });
    }

    // photos are removed by ON DELETE CASCADE
    await record.destroy();

    return res.status(200).json({
      success: true,
      message: "Master list item deleted successfully.",
    });
  } catch (error) {
    if (
      error.name === "SequelizeForeignKeyConstraintError" ||
      error.parent?.code === "ER_ROW_IS_REFERENCED_2"
    ) {
      return res.status(409).json({
        success: false,
        message: "Master list item cannot be deleted because it is in use.",
      });
    }

    console.error("Delete Master List Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to delete master list item.",
    });
  }
};

exports.deleteMasterListPhoto = async (req, res) => {
  try {
    const photo = await MasterListPhoto.findByPk(req.params.photoId, { attributes: ["id"] });
    if (!photo) {
      return res.status(404).json({
        success: false,
        message: "Photo not found.",
      });
    }

    await photo.destroy();

    return res.status(200).json({
      success: true,
      message: "Photo deleted successfully.",
    });
  } catch (error) {
    console.error("Delete Master List Photo Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to delete photo.",
    });
  }
};
