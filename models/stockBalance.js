'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class StockBalance extends Model {
    static associate(models) {
      StockBalance.belongsTo(models.Company, { foreignKey: 'company_id', as: 'company' });
      StockBalance.belongsTo(models.MasterList, { foreignKey: 'item_id', as: 'item' });
      StockBalance.belongsTo(models.Warehouse, { foreignKey: 'warehouse_id', as: 'warehouse' });
    }
  }

  StockBalance.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      companyId: { type: DataTypes.INTEGER, allowNull: false, field: 'company_id' },
      itemId: { type: DataTypes.INTEGER, allowNull: false, field: 'item_id' },
      warehouseId: { type: DataTypes.INTEGER, allowNull: false, field: 'warehouse_id' },
      qty: { type: DataTypes.DECIMAL(15, 3), allowNull: false, defaultValue: 0 },
      avgRate: { type: DataTypes.DECIMAL(15, 4), allowNull: false, defaultValue: 0, field: 'avg_rate' },
      stockValue: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'stock_value' },
    },
    {
      sequelize,
      modelName: 'StockBalance',
      tableName: 'stock_balances',
      underscored: true,
      timestamps: true,
    }
  );

  return StockBalance;
};
