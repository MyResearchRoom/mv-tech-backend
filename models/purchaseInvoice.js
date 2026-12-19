'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PurchaseInvoice extends Model {
    static associate(models) {
      PurchaseInvoice.belongsTo(models.Company, { foreignKey: 'company_id', as: 'company' });
      PurchaseInvoice.belongsTo(models.Supplier, { foreignKey: 'supplier_id', as: 'supplier' });
      PurchaseInvoice.belongsTo(models.PurchaseOrder, { foreignKey: 'po_id', as: 'purchaseOrder' });
      PurchaseInvoice.belongsTo(models.User, { foreignKey: 'override_by', as: 'overrider' });
      PurchaseInvoice.belongsTo(models.User, { foreignKey: 'created_by', as: 'creator' });
      PurchaseInvoice.belongsTo(models.User, { foreignKey: 'updated_by', as: 'updater' });
      PurchaseInvoice.hasMany(models.PurchaseInvoiceItem, {
        foreignKey: 'invoice_id',
        as: 'items',
        onDelete: 'CASCADE',
      });
      PurchaseInvoice.hasMany(models.DebitNote, {
        foreignKey: 'purchase_invoice_id',
        as: 'debitNotes',
      });
    }
  }

  PurchaseInvoice.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      companyId: { type: DataTypes.INTEGER, allowNull: false, field: 'company_id' },
      invoiceNumber: { type: DataTypes.STRING(40), allowNull: false, field: 'invoice_number' },
      supplierId: { type: DataTypes.INTEGER, allowNull: false, field: 'supplier_id' },
      poId: { type: DataTypes.INTEGER, allowNull: false, field: 'po_id' },
      supplierInvoiceNo: { type: DataTypes.STRING(80), allowNull: false, field: 'supplier_invoice_no' },
      supplierInvoiceDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'supplier_invoice_date' },
      dueDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'due_date' },
      status: {
        type: DataTypes.ENUM('DRAFT', 'ON_HOLD', 'APPROVED', 'CANCELLED'),
        allowNull: false,
        defaultValue: 'DRAFT',
      },
      matchStatus: {
        type: DataTypes.ENUM('MATCHED', 'MISMATCH', 'NOT_CHECKED'),
        allowNull: false,
        defaultValue: 'NOT_CHECKED',
        field: 'match_status',
      },
      matchNotes: { type: DataTypes.JSON, allowNull: true, field: 'match_notes' },
      overrideBy: { type: DataTypes.INTEGER, allowNull: true, field: 'override_by' },
      overrideReason: { type: DataTypes.STRING(500), allowNull: true, field: 'override_reason' },
      isIntraState: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_intra_state' },
      subtotal: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
      discountTotal: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'discount_total' },
      taxableTotal: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'taxable_total' },
      cgstTotal: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'cgst_total' },
      sgstTotal: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'sgst_total' },
      igstTotal: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'igst_total' },
      roundOff: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'round_off' },
      grandTotal: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'grand_total' },
      paymentStatus: {
        type: DataTypes.ENUM('UNPAID', 'PARTIALLY_PAID', 'PAID'),
        allowNull: false,
        defaultValue: 'UNPAID',
        field: 'payment_status',
      },
      paidAmount: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'paid_amount' },
      cancelReason: { type: DataTypes.STRING(500), allowNull: true, field: 'cancel_reason' },
      document: { type: DataTypes.BLOB('long'), allowNull: true },
      documentContentType: { type: DataTypes.STRING(100), allowNull: true, field: 'document_content_type' },
      createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
      updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
    },
    {
      sequelize,
      modelName: 'PurchaseInvoice',
      tableName: 'purchase_invoices',
      underscored: true,
      timestamps: true,
    }
  );

  return PurchaseInvoice;
};
