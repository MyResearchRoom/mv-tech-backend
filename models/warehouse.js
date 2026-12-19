'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class Warehouse extends Model {
    static associate(models) {
      Warehouse.belongsTo(models.Company, { foreignKey: 'company_id', as: 'company' });
      Warehouse.belongsTo(models.Project, { foreignKey: 'project_id', as: 'project' });
      Warehouse.belongsTo(models.User, { foreignKey: 'created_by', as: 'creator' });
      Warehouse.belongsTo(models.User, { foreignKey: 'updated_by', as: 'updater' });
      Warehouse.hasMany(models.StockBalance, { foreignKey: 'warehouse_id', as: 'balances' });
    }
  }

  Warehouse.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      companyId: { type: DataTypes.INTEGER, allowNull: false, field: 'company_id' },
      name: { type: DataTypes.STRING(150), allowNull: false },
      code: { type: DataTypes.STRING(30), allowNull: false },
      type: { type: DataTypes.ENUM('MAIN', 'REJECTED', 'SITE'), allowNull: false, defaultValue: 'MAIN' },
      projectId: { type: DataTypes.INTEGER, allowNull: true, field: 'project_id' },
      address: { type: DataTypes.TEXT, allowNull: true },
      isDefault: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_default' },
      status: { type: DataTypes.ENUM('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' },
      createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
      updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
    },
    {
      sequelize,
      modelName: 'Warehouse',
      tableName: 'warehouses',
      underscored: true,
      timestamps: true,
    }
  );

  return Warehouse;
};
