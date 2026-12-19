'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PurchaseReturn extends Model {
    static associate(models) {
      PurchaseReturn.belongsTo(models.Company, { foreignKey: 'company_id', as: 'company' });
      PurchaseReturn.belongsTo(models.Grn, { foreignKey: 'grn_id', as: 'grn' });
      PurchaseReturn.belongsTo(models.Supplier, { foreignKey: 'supplier_id', as: 'supplier' });
      PurchaseReturn.belongsTo(models.Warehouse, { foreignKey: 'warehouse_id', as: 'warehouse' });
      PurchaseReturn.belongsTo(models.DebitNote, { foreignKey: 'debit_note_id', as: 'debitNote' });
      PurchaseReturn.belongsTo(models.User, { foreignKey: 'created_by', as: 'creator' });
      PurchaseReturn.belongsTo(models.User, { foreignKey: 'updated_by', as: 'updater' });
      PurchaseReturn.hasMany(models.PurchaseReturnItem, {
        foreignKey: 'return_id',
        as: 'items',
        onDelete: 'CASCADE',
      });
    }
  }

  PurchaseReturn.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      companyId: { type: DataTypes.INTEGER, allowNull: false, field: 'company_id' },
      returnNumber: { type: DataTypes.STRING(40), allowNull: false, field: 'return_number' },
      grnId: { type: DataTypes.INTEGER, allowNull: false, field: 'grn_id' },
      supplierId: { type: DataTypes.INTEGER, allowNull: false, field: 'supplier_id' },
      returnDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'return_date' },
      warehouseId: { type: DataTypes.INTEGER, allowNull: false, field: 'warehouse_id' },
      reason: { type: DataTypes.STRING(500), allowNull: false },
      transporterVehicle: { type: DataTypes.STRING(100), allowNull: true, field: 'transporter_vehicle' },
      status: { type: DataTypes.ENUM('DRAFT', 'SUBMITTED', 'CANCELLED'), allowNull: false, defaultValue: 'DRAFT' },
      debitNoteId: { type: DataTypes.INTEGER, allowNull: true, field: 'debit_note_id' },
      submittedAt: { type: DataTypes.DATE, allowNull: true, field: 'submitted_at' },
      cancelledAt: { type: DataTypes.DATE, allowNull: true, field: 'cancelled_at' },
      cancelReason: { type: DataTypes.STRING(500), allowNull: true, field: 'cancel_reason' },
      createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
      updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
    },
    {
      sequelize,
      modelName: 'PurchaseReturn',
      tableName: 'purchase_returns',
      underscored: true,
      timestamps: true,
    }
  );

  return PurchaseReturn;
};
