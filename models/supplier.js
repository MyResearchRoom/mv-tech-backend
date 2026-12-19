'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class Supplier extends Model {
    static associate(models) {
      Supplier.belongsTo(models.User, { foreignKey: 'created_by', as: 'creator' });
      Supplier.belongsTo(models.User, { foreignKey: 'updated_by', as: 'updater' });
    }
  }

  Supplier.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      supplierCode: { type: DataTypes.STRING(30), allowNull: false, field: 'supplier_code' },
      name: { type: DataTypes.STRING(200), allowNull: false },
      contactPerson: { type: DataTypes.STRING(150), allowNull: true, field: 'contact_person' },
      phone: { type: DataTypes.STRING(20), allowNull: true },
      email: { type: DataTypes.STRING(150), allowNull: true },
      gstin: { type: DataTypes.STRING(15), allowNull: true },
      stateCode: { type: DataTypes.STRING(5), allowNull: true, field: 'state_code' },
      pan: { type: DataTypes.STRING(10), allowNull: true },
      addressLine1: { type: DataTypes.STRING(255), allowNull: true, field: 'address_line1' },
      addressLine2: { type: DataTypes.STRING(255), allowNull: true, field: 'address_line2' },
      city: { type: DataTypes.STRING(100), allowNull: true },
      state: { type: DataTypes.STRING(100), allowNull: true },
      pincode: { type: DataTypes.STRING(10), allowNull: true },
      paymentTermsDays: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 30, field: 'payment_terms_days' },
      status: { type: DataTypes.ENUM('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' },
      createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
      updatedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'updated_by' },
    },
    {
      sequelize,
      modelName: 'Supplier',
      tableName: 'suppliers',
      underscored: true,
      timestamps: true,
    }
  );

  return Supplier;
};
