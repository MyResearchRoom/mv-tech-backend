'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PurchaseOrder extends Model {
    static associate(models) {
      PurchaseOrder.belongsTo(models.Company, { foreignKey: 'company_id', as: 'company' });
      PurchaseOrder.belongsTo(models.Supplier, { foreignKey: 'supplier_id', as: 'supplier' });
      PurchaseOrder.belongsTo(models.PurchaseRequisition, { foreignKey: 'pr_id', as: 'requisition' });
      PurchaseOrder.belongsTo(models.Project, { foreignKey: 'project_id', as: 'project' });
      PurchaseOrder.belongsTo(models.User, { foreignKey: 'approved_by', as: 'approver' });
      PurchaseOrder.belongsTo(models.User, { foreignKey: 'created_by', as: 'creator' });
      PurchaseOrder.belongsTo(models.User, { foreignKey: 'updated_by', as: 'updater' });
      PurchaseOrder.hasMany(models.PurchaseOrderItem, {
        foreignKey: 'po_id',
        as: 'items',
        onDelete: 'CASCADE',
      });
      if (models.Grn) {
        PurchaseOrder.hasMany(models.Grn, { foreignKey: 'po_id', as: 'grns' });
      }
      if (models.PurchaseInvoice) {
        PurchaseOrder.hasMany(models.PurchaseInvoice, { foreignKey: 'po_id', as: 'invoices' });
      }
    }
  }

  PurchaseOrder.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      companyId: { type: DataTypes.INTEGER, allowNull: false, field: 'company_id' },
      poNumber: { type: DataTypes.STRING(40), allowNull: false, field: 'po_number' },
      supplierId: { type: DataTypes.INTEGER, allowNull: false, field: 'supplier_id' },
      prId: { type: DataTypes.INTEGER, allowNull: true, field: 'pr_id' },
      projectId: { type: DataTypes.INTEGER, allowNull: true, field: 'project_id' },
      orderDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'order_date' },
      expectedDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'expected_date' },
      status: {
        type: DataTypes.ENUM(
          'DRAFT',
          'PENDING_APPROVAL',
          'APPROVED',
          'PARTIALLY_RECEIVED',
          'FULLY_RECEIVED',
          'CLOSED',
          'CANCELLED'
        ),
        allowNull: false,
        defaultValue: 'DRAFT',
      },
      paymentTermsDays: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 30, field: 'payment_terms_days' },
      deliveryAddress: { type: DataTypes.TEXT, allowNull: true, field: 'delivery_address' },
      termsText: { type: DataTypes.TEXT, allowNull: true, field: 'terms_text' },
      quotationDocument: { type: DataTypes.BLOB('long'), allowNull: true, field: 'quotation_document' },
      quotationDocumentContentType: {
        type: DataTypes.STRING(100),
        allowNull: true,
        field: 'quotation_document_content_type',
      },
      isIntraState: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_intra_state' },
      subtotal: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
      discountTotal: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'discount_total' },
      taxableTotal: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'taxable_total' },
      cgstTotal: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'cgst_total' },
      sgstTotal: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'sgst_total' },
      igstTotal: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'igst_total' },
      roundOff: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'round_off' },
      grandTotal: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'grand_total' },
      approvedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'approved_by' },
      approvedAt: { type: DataTypes.DATE, allowNull: true, field: 'approved_at' },
      rejectionReason: { type: DataTypes.STRING(500), allowNull: true, field: 'rejection_reason' },
      closeReason: { type: DataTypes.STRING(500), allowNull: true, field: 'close_reason' },
      cancelReason: { type: DataTypes.STRING(500), allowNull: true, field: 'cancel_reason' },
      createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
      updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
    },
    {
      sequelize,
      modelName: 'PurchaseOrder',
      tableName: 'purchase_orders',
      underscored: true,
      timestamps: true,
    }
  );

  return PurchaseOrder;
};
