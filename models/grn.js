'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class Grn extends Model {
    static associate(models) {
      Grn.belongsTo(models.Company, { foreignKey: 'company_id', as: 'company' });
      Grn.belongsTo(models.PurchaseOrder, { foreignKey: 'po_id', as: 'purchaseOrder' });
      Grn.belongsTo(models.Supplier, { foreignKey: 'supplier_id', as: 'supplier' });
      Grn.belongsTo(models.User, { foreignKey: 'received_by', as: 'receiver' });
      Grn.belongsTo(models.Warehouse, { foreignKey: 'accepted_warehouse_id', as: 'acceptedWarehouse' });
      Grn.belongsTo(models.Warehouse, { foreignKey: 'rejected_warehouse_id', as: 'rejectedWarehouse' });
      Grn.belongsTo(models.User, { foreignKey: 'created_by', as: 'creator' });
      Grn.belongsTo(models.User, { foreignKey: 'updated_by', as: 'updater' });
      Grn.hasMany(models.GrnItem, { foreignKey: 'grn_id', as: 'items', onDelete: 'CASCADE' });
      if (models.PurchaseReturn) {
        Grn.hasMany(models.PurchaseReturn, { foreignKey: 'grn_id', as: 'purchaseReturns' });
      }
      if (models.StockReservation) {
        Grn.hasMany(models.StockReservation, { foreignKey: 'source_grn_id', as: 'reservations' });
      }
    }
  }

  Grn.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      companyId: { type: DataTypes.INTEGER, allowNull: false, field: 'company_id' },
      grnNumber: { type: DataTypes.STRING(40), allowNull: false, field: 'grn_number' },
      poId: { type: DataTypes.INTEGER, allowNull: false, field: 'po_id' },
      supplierId: { type: DataTypes.INTEGER, allowNull: false, field: 'supplier_id' },
      postingDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'posting_date' },
      supplierChallanNo: { type: DataTypes.STRING(80), allowNull: false, field: 'supplier_challan_no' },
      challanDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'challan_date' },
      vehicleNo: { type: DataTypes.STRING(40), allowNull: true, field: 'vehicle_no' },
      receivedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'received_by' },
      acceptedWarehouseId: { type: DataTypes.INTEGER, allowNull: false, field: 'accepted_warehouse_id' },
      rejectedWarehouseId: { type: DataTypes.INTEGER, allowNull: true, field: 'rejected_warehouse_id' },
      status: { type: DataTypes.ENUM('DRAFT', 'SUBMITTED', 'CANCELLED'), allowNull: false, defaultValue: 'DRAFT' },
      remarks: { type: DataTypes.TEXT, allowNull: true },
      submittedAt: { type: DataTypes.DATE, allowNull: true, field: 'submitted_at' },
      cancelledAt: { type: DataTypes.DATE, allowNull: true, field: 'cancelled_at' },
      cancelReason: { type: DataTypes.STRING(500), allowNull: true, field: 'cancel_reason' },
      document: { type: DataTypes.BLOB('long'), allowNull: true },
      documentContentType: { type: DataTypes.STRING(100), allowNull: true, field: 'document_content_type' },
      createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
      updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
    },
    {
      sequelize,
      modelName: 'Grn',
      tableName: 'grns',
      underscored: true,
      timestamps: true,
    }
  );

  return Grn;
};
