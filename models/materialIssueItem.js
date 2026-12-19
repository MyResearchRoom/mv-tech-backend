'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class MaterialIssueItem extends Model {
    static associate(models) {
      MaterialIssueItem.belongsTo(models.MaterialIssue, { foreignKey: 'material_issue_id', as: 'materialIssue' });
      MaterialIssueItem.belongsTo(models.MasterList, { foreignKey: 'item_id', as: 'item' });
      MaterialIssueItem.belongsTo(models.StockReservation, { foreignKey: 'reservation_id', as: 'reservation' });
    }
  }

  MaterialIssueItem.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      materialIssueId: { type: DataTypes.INTEGER, allowNull: false, field: 'material_issue_id' },
      itemId: { type: DataTypes.INTEGER, allowNull: false, field: 'item_id' },
      reservationId: { type: DataTypes.INTEGER, allowNull: true, field: 'reservation_id' },
      qty: { type: DataTypes.DECIMAL(15, 3), allowNull: false },
      rate: { type: DataTypes.DECIMAL(15, 4), allowNull: false, defaultValue: 0 },
      totalValue: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'total_value' },
    },
    {
      sequelize,
      modelName: 'MaterialIssueItem',
      tableName: 'material_issue_items',
      underscored: true,
      timestamps: false,
    }
  );

  return MaterialIssueItem;
};
