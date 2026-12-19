'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class DebitNote extends Model {
    static associate(models) {
      DebitNote.belongsTo(models.Company, { foreignKey: 'company_id', as: 'company' });
      DebitNote.belongsTo(models.PurchaseInvoice, { foreignKey: 'purchase_invoice_id', as: 'purchaseInvoice' });
      DebitNote.belongsTo(models.PurchaseReturn, { foreignKey: 'purchase_return_id', as: 'purchaseReturn' });
      DebitNote.belongsTo(models.Supplier, { foreignKey: 'supplier_id', as: 'supplier' });
      DebitNote.belongsTo(models.User, { foreignKey: 'created_by', as: 'creator' });
      DebitNote.belongsTo(models.User, { foreignKey: 'updated_by', as: 'updater' });
      DebitNote.hasMany(models.DebitNoteItem, {
        foreignKey: 'debit_note_id',
        as: 'items',
        onDelete: 'CASCADE',
      });
    }
  }

  DebitNote.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      companyId: { type: DataTypes.INTEGER, allowNull: false, field: 'company_id' },
      dnNumber: { type: DataTypes.STRING(40), allowNull: false, field: 'dn_number' },
      purchaseInvoiceId: { type: DataTypes.INTEGER, allowNull: false, field: 'purchase_invoice_id' },
      purchaseReturnId: { type: DataTypes.INTEGER, allowNull: true, field: 'purchase_return_id' },
      supplierId: { type: DataTypes.INTEGER, allowNull: false, field: 'supplier_id' },
      date: { type: DataTypes.DATEONLY, allowNull: false },
      reason: { type: DataTypes.STRING(500), allowNull: false },
      isIntraState: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_intra_state' },
      taxableTotal: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'taxable_total' },
      cgstTotal: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'cgst_total' },
      sgstTotal: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'sgst_total' },
      igstTotal: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'igst_total' },
      roundOff: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'round_off' },
      total: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
      status: { type: DataTypes.ENUM('DRAFT', 'SUBMITTED', 'CANCELLED'), allowNull: false, defaultValue: 'DRAFT' },
      cancelReason: { type: DataTypes.STRING(500), allowNull: true, field: 'cancel_reason' },
      createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
      updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
    },
    {
      sequelize,
      modelName: 'DebitNote',
      tableName: 'debit_notes',
      underscored: true,
      timestamps: true,
    }
  );

  return DebitNote;
};
