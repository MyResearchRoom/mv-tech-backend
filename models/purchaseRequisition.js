'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PurchaseRequisition extends Model {
    static associate(models) {
      PurchaseRequisition.belongsTo(models.Company, { foreignKey: 'company_id', as: 'company' });
      PurchaseRequisition.belongsTo(models.Project, { foreignKey: 'project_id', as: 'project' });
      PurchaseRequisition.belongsTo(models.User, { foreignKey: 'requested_by', as: 'requester' });
      PurchaseRequisition.belongsTo(models.User, { foreignKey: 'approved_by', as: 'approver' });
      PurchaseRequisition.belongsTo(models.User, { foreignKey: 'created_by', as: 'creator' });
      PurchaseRequisition.belongsTo(models.User, { foreignKey: 'updated_by', as: 'updater' });
      PurchaseRequisition.hasMany(models.PurchaseRequisitionItem, {
        foreignKey: 'pr_id',
        as: 'items',
        onDelete: 'CASCADE',
      });
      if (models.PurchaseOrder) {
        PurchaseRequisition.hasMany(models.PurchaseOrder, { foreignKey: 'pr_id', as: 'purchaseOrders' });
      }
    }
  }

  PurchaseRequisition.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      companyId: { type: DataTypes.INTEGER, allowNull: false, field: 'company_id' },
      prNumber: { type: DataTypes.STRING(40), allowNull: false, field: 'pr_number' },
      projectId: { type: DataTypes.INTEGER, allowNull: true, field: 'project_id' },
      requestedBy: { type: DataTypes.INTEGER, allowNull: false, field: 'requested_by' },
      requiredByDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'required_by_date' },
      status: {
        type: DataTypes.ENUM('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'ORDERED', 'CANCELLED'),
        allowNull: false,
        defaultValue: 'DRAFT',
      },
      remarks: { type: DataTypes.TEXT, allowNull: true },
      approvedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'approved_by' },
      approvedAt: { type: DataTypes.DATE, allowNull: true, field: 'approved_at' },
      rejectionReason: { type: DataTypes.STRING(500), allowNull: true, field: 'rejection_reason' },
      createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
      updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
    },
    {
      sequelize,
      modelName: 'PurchaseRequisition',
      tableName: 'purchase_requisitions',
      underscored: true,
      timestamps: true,
    }
  );

  return PurchaseRequisition;
};
