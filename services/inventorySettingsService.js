const { sequelize, InventorySetting } = require("../models");

const getOrCreateSettings = async (companyId, { transaction, lock = false, userId = null } = {}) => {
  const findOpts = {
    where: { companyId },
    transaction,
    ...(lock && transaction ? { lock: transaction.LOCK.UPDATE } : {}),
  };

  let settings = await InventorySetting.findOne(findOpts);
  if (!settings) {
    try {
      settings = await InventorySetting.create(
        {
          companyId,
          overReceiptPercent: 0,
          qtyTolerancePercent: 0,
          priceTolerancePercent: 0,
          allowNegativeStock: false,
          autoReserveProjectStock: true,
          createdBy: userId,
          updatedBy: userId,
        },
        { transaction }
      );
      if (lock && transaction) {
        settings = await InventorySetting.findByPk(settings.id, {
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
      }
    } catch (error) {
      if (error.name === "SequelizeUniqueConstraintError") {
        settings = await InventorySetting.findOne(findOpts);
      } else {
        throw error;
      }
    }
  }
  return settings;
};

const getSettings = (companyId) => getOrCreateSettings(companyId);

const updateSettings = async (companyId, data, user) =>
  sequelize.transaction(async (transaction) => {
    const settings = await getOrCreateSettings(companyId, {
      transaction,
      lock: true,
      userId: user.id,
    });

    const updatable = [
      "overReceiptPercent",
      "qtyTolerancePercent",
      "priceTolerancePercent",
      "allowNegativeStock",
      "autoReserveProjectStock",
    ];
    for (const field of updatable) {
      if (Object.prototype.hasOwnProperty.call(data, field)) {
        settings[field] = data[field];
      }
    }
    settings.updatedBy = user.id;
    await settings.save({ transaction });
    return settings;
  });

module.exports = {
  getOrCreateSettings,
  getSettings,
  updateSettings,
};
