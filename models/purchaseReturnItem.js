'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PurchaseReturnItem extends Model {
    static associate(models) {
      PurchaseReturnItem.belongsTo(models.PurchaseReturn, { foreignKey: 'return_id', as: 'purchaseReturn' });
      PurchaseReturnItem.belongsTo(models.GrnItem, { foreignKey: 'grn_item_id', as: 'grnItem' });
      PurchaseReturnItem.belongsTo(models.MasterList, { foreignKey: 'item_id', as: 'item' });
    }
  }

  PurchaseReturnItem.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      returnId: { type: DataTypes.INTEGER, allowNull: false, field: 'return_id' },
      grnItemId: { type: DataTypes.INTEGER, allowNull: false, field: 'grn_item_id' },
      itemId: { type: DataTypes.INTEGER, allowNull: false, field: 'item_id' },
      qty: { type: DataTypes.DECIMAL(15, 3), allowNull: false },
      rate: { type: DataTypes.DECIMAL(15, 4), allowNull: false },
      sourceBucket: { type: DataTypes.ENUM('ACCEPTED', 'REJECTED'), allowNull: false, field: 'source_bucket' },
      replacementExpected: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'replacement_expected' },
    },
    {
      sequelize,
      modelName: 'PurchaseReturnItem',
      tableName: 'purchase_return_items',
      underscored: true,
      timestamps: true,
    }
  );

  return PurchaseReturnItem;
};
