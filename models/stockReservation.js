'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class StockReservation extends Model {
    static associate(models) {
      StockReservation.belongsTo(models.Company, { foreignKey: 'company_id', as: 'company' });
      StockReservation.belongsTo(models.MasterList, { foreignKey: 'item_id', as: 'item' });
      StockReservation.belongsTo(models.Warehouse, { foreignKey: 'warehouse_id', as: 'warehouse' });
      StockReservation.belongsTo(models.Project, { foreignKey: 'project_id', as: 'project' });
      if (models.Grn) {
        StockReservation.belongsTo(models.Grn, { foreignKey: 'source_grn_id', as: 'sourceGrn' });
      }
      StockReservation.belongsTo(models.User, { foreignKey: 'created_by', as: 'creator' });
      StockReservation.belongsTo(models.User, { foreignKey: 'updated_by', as: 'updater' });
    }
  }

  StockReservation.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      companyId: { type: DataTypes.INTEGER, allowNull: false, field: 'company_id' },
      itemId: { type: DataTypes.INTEGER, allowNull: false, field: 'item_id' },
      warehouseId: { type: DataTypes.INTEGER, allowNull: false, field: 'warehouse_id' },
      projectId: { type: DataTypes.INTEGER, allowNull: false, field: 'project_id' },
      sourceGrnId: { type: DataTypes.INTEGER, allowNull: true, field: 'source_grn_id' },
      qty: { type: DataTypes.DECIMAL(15, 3), allowNull: false },
      fulfilledQty: { type: DataTypes.DECIMAL(15, 3), allowNull: false, defaultValue: 0, field: 'fulfilled_qty' },
      status: { type: DataTypes.ENUM('ACTIVE', 'RELEASED', 'FULFILLED'), allowNull: false, defaultValue: 'ACTIVE' },
      remarks: { type: DataTypes.TEXT, allowNull: true },
      createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
      updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
    },
    {
      sequelize,
      modelName: 'StockReservation',
      tableName: 'stock_reservations',
      underscored: true,
      timestamps: true,
    }
  );

  return StockReservation;
};
