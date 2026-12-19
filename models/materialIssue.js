'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class MaterialIssue extends Model {
    static associate(models) {
      MaterialIssue.belongsTo(models.Company, { foreignKey: 'company_id', as: 'company' });
      MaterialIssue.belongsTo(models.Project, { foreignKey: 'project_id', as: 'project' });
      MaterialIssue.belongsTo(models.Warehouse, { foreignKey: 'warehouse_id', as: 'warehouse' });
      MaterialIssue.belongsTo(models.User, { foreignKey: 'created_by', as: 'creator' });
      MaterialIssue.belongsTo(models.User, { foreignKey: 'updated_by', as: 'updater' });
      MaterialIssue.hasMany(models.MaterialIssueItem, {
        foreignKey: 'material_issue_id',
        as: 'items',
        onDelete: 'CASCADE',
      });
    }
  }

  MaterialIssue.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      companyId: { type: DataTypes.INTEGER, allowNull: false, field: 'company_id' },
      issueNumber: { type: DataTypes.STRING(40), allowNull: false, field: 'issue_number' },
      projectId: { type: DataTypes.INTEGER, allowNull: false, field: 'project_id' },
      warehouseId: { type: DataTypes.INTEGER, allowNull: false, field: 'warehouse_id' },
      issueDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'issue_date' },
      challanNo: { type: DataTypes.STRING(60), allowNull: true, field: 'challan_no' },
      challanDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'challan_date' },
      issuedTo: { type: DataTypes.STRING(150), allowNull: true, field: 'issued_to' },
      remarks: { type: DataTypes.TEXT, allowNull: true },
      status: {
        type: DataTypes.ENUM('DRAFT', 'SUBMITTED', 'CANCELLED'),
        allowNull: false,
        defaultValue: 'DRAFT',
      },
      cancelReason: { type: DataTypes.STRING(500), allowNull: true, field: 'cancel_reason' },
      createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
      updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
    },
    {
      sequelize,
      modelName: 'MaterialIssue',
      tableName: 'material_issues',
      underscored: true,
      timestamps: true,
      indexes: [
        { fields: ['companyId', 'issueNumber'], unique: true, name: 'uq_material_issues_company_no' },
        { fields: ['companyId', 'status'], name: 'idx_material_issues_company_status' },
        { fields: ['companyId', 'challanNo'], name: 'idx_material_issues_company_challan' },
        { fields: ['projectId'], name: 'idx_material_issues_project' },
      ],
    }
  );

  return MaterialIssue;
};
