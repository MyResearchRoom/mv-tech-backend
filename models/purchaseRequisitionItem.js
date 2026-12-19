'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PurchaseRequisitionItem extends Model {
    static associate(models) {
      PurchaseRequisitionItem.belongsTo(models.PurchaseRequisition, { foreignKey: 'pr_id', as: 'requisition' });
      PurchaseRequisitionItem.belongsTo(models.MasterList, { foreignKey: 'item_id', as: 'item' });
      if (models.SalesOrder) {
        PurchaseRequisitionItem.belongsTo(models.SalesOrder, { foreignKey: 'sales_order_id', as: 'salesOrder' });
      }
      if (models.SalesOrderItem) {
        PurchaseRequisitionItem.belongsTo(models.SalesOrderItem, { foreignKey: 'sales_order_item_id', as: 'salesOrderItem' });
      }
    }
  }

  PurchaseRequisitionItem.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      prId: { type: DataTypes.INTEGER, allowNull: false, field: 'pr_id' },
      itemId: { type: DataTypes.INTEGER, allowNull: false, field: 'item_id' },
      salesOrderId: { type: DataTypes.INTEGER, allowNull: true, field: 'sales_order_id' },
      salesOrderItemId: { type: DataTypes.INTEGER, allowNull: true, field: 'sales_order_item_id' },
      qty: { type: DataTypes.DECIMAL(15, 3), allowNull: false },
      unit: { type: DataTypes.STRING(50), allowNull: true },
      notes: { type: DataTypes.STRING(255), allowNull: true },
      orderedQty: { type: DataTypes.DECIMAL(15, 3), allowNull: false, defaultValue: 0, field: 'ordered_qty' },
    },
    {
      sequelize,
      modelName: 'PurchaseRequisitionItem',
      tableName: 'purchase_requisition_items',
      underscored: true,
      timestamps: true,
      indexes: [{ fields: ['prId'], name: 'idx_pri_pr' }],
    }
  );

  return PurchaseRequisitionItem;
};
