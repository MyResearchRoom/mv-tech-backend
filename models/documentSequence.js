'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class DocumentSequence extends Model {
    static associate(models) {
      DocumentSequence.belongsTo(models.Company, { foreignKey: 'company_id', as: 'company' });
    }
  }

  DocumentSequence.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      companyId: { type: DataTypes.INTEGER, allowNull: false, field: 'company_id' },
      docType: { type: DataTypes.STRING(20), allowNull: false, field: 'doc_type' },
      financialYear: { type: DataTypes.STRING(10), allowNull: false, field: 'financial_year' },
      lastNumber: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'last_number' },
    },
    {
      sequelize,
      modelName: 'DocumentSequence',
      tableName: 'document_sequences',
      underscored: true,
      timestamps: true,
    }
  );

  return DocumentSequence;
};
