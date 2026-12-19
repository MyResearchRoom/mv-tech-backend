'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class InventorySetting extends Model {
    static associate(models) {
      InventorySetting.belongsTo(models.Company, { foreignKey: 'company_id', as: 'company' });
      InventorySetting.belongsTo(models.User, { foreignKey: 'created_by', as: 'creator' });
      InventorySetting.belongsTo(models.User, { foreignKey: 'updated_by', as: 'updater' });
    }
  }

  InventorySetting.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      companyId: { type: DataTypes.INTEGER, allowNull: false, unique: true, field: 'company_id' },
      overReceiptPercent: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0, field: 'over_receipt_percent' },
      qtyTolerancePercent: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0, field: 'qty_tolerance_percent' },
      priceTolerancePercent: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0, field: 'price_tolerance_percent' },
      allowNegativeStock: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'allow_negative_stock' },
      autoReserveProjectStock: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'auto_reserve_project_stock' },
      createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
      updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
    },
    {
      sequelize,
      modelName: 'InventorySetting',
      tableName: 'inventory_settings',
      underscored: true,
      timestamps: true,
    }
  );

  return InventorySetting;
};
