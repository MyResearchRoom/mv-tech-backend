'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class DebitNoteItem extends Model {
    static associate(models) {
      DebitNoteItem.belongsTo(models.DebitNote, { foreignKey: 'debit_note_id', as: 'debitNote' });
      DebitNoteItem.belongsTo(models.MasterList, { foreignKey: 'item_id', as: 'item' });
    }
  }

  DebitNoteItem.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      debitNoteId: { type: DataTypes.INTEGER, allowNull: false, field: 'debit_note_id' },
      itemId: { type: DataTypes.INTEGER, allowNull: false, field: 'item_id' },
      qty: { type: DataTypes.DECIMAL(15, 3), allowNull: false },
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
      modelName: 'DebitNoteItem',
      tableName: 'debit_note_items',
      underscored: true,
      timestamps: true,
    }
  );

  return DebitNoteItem;
};
