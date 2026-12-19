const { Op } = require("sequelize");
const { MASTER_TYPE_CODES } = require("./constants");

const MASTER_FIELDS = {
  Prospect: [
    { idField: "prospectTypeId", textField: "prospectType", typeCode: MASTER_TYPE_CODES.PROSPECT_TYPE, as: "prospectTypeMaster" },
    { idField: "builderProjectTypeId", textField: "builderProjectType", typeCode: MASTER_TYPE_CODES.BUILDER_PROJECT_TYPE, as: "builderProjectTypeMaster" },
  ],
  ProspectProject: [
    { idField: "projectTypeId", textField: "projectType", typeCode: MASTER_TYPE_CODES.PROJECT_TYPE, as: "projectTypeMaster" },
    { idField: "projectStatusId", textField: "projectStatus", typeCode: MASTER_TYPE_CODES.PROJECT_STATUS, as: "projectStatusMaster" },
  ],
  ProspectTower: [
    { idField: "occupancyId", textField: "occupancy", typeCode: MASTER_TYPE_CODES.TOWER_OCCUPANCY, as: "occupancyMaster" },
    { idField: "statusId", textField: "status", typeCode: MASTER_TYPE_CODES.TOWER_STATUS, as: "statusMaster" },
  ],
  ProspectTowerFloor: [
    { idField: "floorTypeId", textField: "floorType", typeCode: MASTER_TYPE_CODES.FLOOR_TYPE, as: "floorTypeMaster" },
    // lower floors (floorZone LOWER) point floorTypeId to a LOWER_FLOOR_TYPE value instead.
    // Listed so a rename updates floorType and a value in use can't be deleted.
    // prospectTowerService resolves floor types itself (not with resolveMasterFields / masterIncludes).
    { idField: "floorTypeId", textField: "floorType", typeCode: MASTER_TYPE_CODES.LOWER_FLOOR_TYPE, as: "floorTypeMaster" },
  ],
  InventoryItem: [
    { idField: "itemCompanyId", textField: "company", typeCode: MASTER_TYPE_CODES.ITEM_COMPANY, as: "itemCompanyMaster" },
    { idField: "categoryId", textField: "category", typeCode: MASTER_TYPE_CODES.ITEM_CATEGORY, as: "categoryMaster" },
    { idField: "itemGroupId", textField: "itemGroup", typeCode: MASTER_TYPE_CODES.ITEM_GROUP, as: "itemGroupMaster" },
    { idField: "itemTypeId", textField: "itemType", typeCode: MASTER_TYPE_CODES.ITEM_TYPE, as: "itemTypeMaster" },
    { idField: "unitId", textField: "unit", typeCode: MASTER_TYPE_CODES.ITEM_UNIT, as: "unitMaster" },
  ],
  Company: [
    { idField: "companyTypeId", textField: "companyType", typeCode: MASTER_TYPE_CODES.COMPANY_TYPE, as: "companyTypeMaster" },
  ],
  CompanyGstRegistration: [
    { idField: "gstRegistrationTypeId", textField: "gstRegistrationType", typeCode: MASTER_TYPE_CODES.GST_REGISTRATION_TYPE, as: "gstRegistrationTypeMaster" },
    { idField: "defaultGstConfigurationId", textField: "defaultGstConfiguration", typeCode: MASTER_TYPE_CODES.GST_DEFAULT_CONFIGURATION, as: "defaultGstConfigurationMaster" },
  ],
  SalesOrder: [
    { idField: "billTypeId", textField: "billType", typeCode: MASTER_TYPE_CODES.BILL_TYPE, as: "billTypeMaster" },
  ],
  DesignDrawing: [
    { idField: "drawingTypeId", textField: "drawingType", typeCode: MASTER_TYPE_CODES.DRAWING_TYPE, as: "drawingTypeMaster" },
    { idField: "levelTypeId", textField: "levelType", typeCode: MASTER_TYPE_CODES.DRAWING_LEVEL_TYPE, as: "levelTypeMaster" },
  ],
};

// Tables that point to a master value but have no copied text column.
// Only used to stop a master value from being deleted while it is in use.
const MASTER_USAGE_ONLY = {
  UnitTypeRoom: [{ idField: "roomTypeId", typeCode: MASTER_TYPE_CODES.ROOM_TYPE }],
  ProspectUnitRoom: [{ idField: "roomTypeId", typeCode: MASTER_TYPE_CODES.ROOM_TYPE }],
  // quotations keep their own copy of the name (warrantyStartsFrom), so a rename doesn't change them
  Quotation: [{ idField: "warrantyStartsFromId", typeCode: MASTER_TYPE_CODES.WARRANTY_STARTS_FROM }],
  DirectQuotation: [{ idField: "warrantyStartsFromId", typeCode: MASTER_TYPE_CODES.WARRANTY_STARTS_FROM }],
  // client documents show the master name (joined), so a rename shows everywhere
  ClientDocument: [
    { idField: "sourceId", typeCode: MASTER_TYPE_CODES.CLIENT_DOCUMENT_SOURCE },
    { idField: "documentTypeId", typeCode: MASTER_TYPE_CODES.CLIENT_DOCUMENT_TYPE },
  ],
};

const masterIdFields = (modelName) =>MASTER_FIELDS[modelName].map((f) => f.idField);

const badRequest = (message) =>
  Object.assign(new Error(message), { status: 400, statusCode: 400 });

const isBlank = (value) => value === null || value === "";


const resolveMasterFields = async (modelName, data, { transaction } = {}) => {
  if (!data || typeof data !== "object") return data;


  const db = require("../models");
  const model = db[modelName];
  const fields = MASTER_FIELDS[modelName].filter((f) =>
    Object.prototype.hasOwnProperty.call(data, f.idField));
  if (!fields.length) return data;

  const ids = [];
  for (const field of fields) {
    if (isBlank(data[field.idField])) continue;
    const id = Number(data[field.idField]);
    if (!Number.isSafeInteger(id) || id < 1) {
      throw badRequest(`${field.idField} must be a positive integer.`);
    }
    data[field.idField] = id;
    ids.push(id);
  }

  const rows = ids.length
    ? await db.MasterDropdownValue.findAll({
      where: { id: { [Op.in]: [...new Set(ids)] } },
      attributes: ["id", "typeCode", "name"],
      transaction,
    })
    : [];
  const byId = new Map(rows.map((row) => [row.id, row]));

  for (const field of fields) {
    const textAttr = model.rawAttributes[field.textField];

    if (isBlank(data[field.idField])) {
      data[field.idField] = null;
      
      const textSent = Object.prototype.hasOwnProperty.call(data, field.textField);
      if (textAttr.allowNull !== false && !textSent) data[field.textField] = null;
      continue;
    }

    const master = byId.get(data[field.idField]);
    if (!master || master.typeCode !== field.typeCode) {
      throw badRequest(`${field.idField} is not a valid ${field.typeCode} value.`);
    }

    const maxLength = textAttr.type?.options?.length || textAttr.type?._length;
    if (maxLength && master.name.length > maxLength) {
      throw badRequest(
        `"${master.name}" is too long for ${field.textField} (max ${maxLength} characters).`
      );
    }
    data[field.textField] = master.name;
  }

  return data;
};

const masterIncludes = (modelName) =>
  MASTER_FIELDS[modelName].map((f) => ({
    association: f.as,
    attributes: ["id", "typeCode", "name"],
    required: false,
  }));

const masterUsageByTypeCode = () => {
  const usage = {};
  for (const source of [MASTER_FIELDS, MASTER_USAGE_ONLY]) {
    for (const [modelName, fields] of Object.entries(source)) {
      for (const f of fields) {
        (usage[f.typeCode] = usage[f.typeCode] || []).push([modelName, f.idField]);
      }
    }
  }
  return usage;
};

module.exports = {
  MASTER_FIELDS,
  masterIdFields,
  resolveMasterFields,
  masterIncludes,
  masterUsageByTypeCode,
};
