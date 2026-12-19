'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PurchaseOrderItem extends Model {
    static associate(models) {
      PurchaseOrderItem.belongsTo(models.PurchaseOrder, { foreignKey: 'po_id', as: 'purchaseOrder' });
      PurchaseOrderItem.belongsTo(models.MasterList, { foreignKey: 'item_id', as: 'item' });
      PurchaseOrderItem.belongsTo(models.PurchaseRequisitionItem, { foreignKey: 'pr_item_id', as: 'prItem' });
    }
  }

  PurchaseOrderItem.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      poId: { type: DataTypes.INTEGER, allowNull: false, field: 'po_id' },
      itemId: { type: DataTypes.INTEGER, allowNull: false, field: 'item_id' },
      prItemId: { type: DataTypes.INTEGER, allowNull: true, field: 'pr_item_id' },
      description: { type: DataTypes.STRING(255), allowNull: false },
      hsn: { type: DataTypes.STRING(20), allowNull: true },
      unit: { type: DataTypes.STRING(50), allowNull: true },
      orderedQty: { type: DataTypes.DECIMAL(15, 3), allowNull: false, field: 'ordered_qty' },
      rate: { type: DataTypes.DECIMAL(15, 4), allowNull: false },
      discountPercent: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0, field: 'discount_percent' },
      gstRate: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0, field: 'gst_rate' },
      taxableAmount: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'taxable_amount' },
      cgstAmount: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'cgst_amount' },
      sgstAmount: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'sgst_amount' },
      igstAmount: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'igst_amount' },
      lineTotal: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'line_total' },
      receivedQty: { type: DataTypes.DECIMAL(15, 3), allowNull: false, defaultValue: 0, field: 'received_qty' },
      acceptedQty: { type: DataTypes.DECIMAL(15, 3), allowNull: false, defaultValue: 0, field: 'accepted_qty' },
      rejectedQty: { type: DataTypes.DECIMAL(15, 3), allowNull: false, defaultValue: 0, field: 'rejected_qty' },
      returnedQty: { type: DataTypes.DECIMAL(15, 3), allowNull: false, defaultValue: 0, field: 'returned_qty' },
      closedShortQty: { type: DataTypes.DECIMAL(15, 3), allowNull: false, defaultValue: 0, field: 'closed_short_qty' },
      billedQty: { type: DataTypes.DECIMAL(15, 3), allowNull: false, defaultValue: 0, field: 'billed_qty' },
    },
    {
      sequelize,
      modelName: 'PurchaseOrderItem',
      tableName: 'purchase_order_items',
      underscored: true,
      timestamps: true,
    }
  );

  return PurchaseOrderItem;
};
