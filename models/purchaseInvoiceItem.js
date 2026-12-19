'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PurchaseInvoiceItem extends Model {
    static associate(models) {
      PurchaseInvoiceItem.belongsTo(models.PurchaseInvoice, { foreignKey: 'invoice_id', as: 'invoice' });
      PurchaseInvoiceItem.belongsTo(models.GrnItem, { foreignKey: 'grn_item_id', as: 'grnItem' });
      PurchaseInvoiceItem.belongsTo(models.PurchaseOrderItem, { foreignKey: 'po_item_id', as: 'poItem' });
      PurchaseInvoiceItem.belongsTo(models.MasterList, { foreignKey: 'item_id', as: 'item' });
    }
  }

  PurchaseInvoiceItem.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      invoiceId: { type: DataTypes.INTEGER, allowNull: false, field: 'invoice_id' },
      grnItemId: { type: DataTypes.INTEGER, allowNull: true, field: 'grn_item_id' },
      poItemId: { type: DataTypes.INTEGER, allowNull: true, field: 'po_item_id' },
      itemId: { type: DataTypes.INTEGER, allowNull: false, field: 'item_id' },
      billedQty: { type: DataTypes.DECIMAL(15, 3), allowNull: false, field: 'billed_qty' },
      rate: { type: DataTypes.DECIMAL(15, 4), allowNull: false },
      gstRate: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0, field: 'gst_rate' },
      taxableAmount: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'taxable_amount' },
      cgstAmount: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'cgst_amount' },
      sgstAmount: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'sgst_amount' },
      igstAmount: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'igst_amount' },
      lineTotal: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'line_total' },
    },
    {
      sequelize,
      modelName: 'PurchaseInvoiceItem',
      tableName: 'purchase_invoice_items',
      underscored: true,
      timestamps: true,
    }
  );

  return PurchaseInvoiceItem;
};
