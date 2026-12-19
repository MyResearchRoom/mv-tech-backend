'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class StockLedgerEntry extends Model {
    static associate(models) {
      StockLedgerEntry.belongsTo(models.Company, { foreignKey: 'company_id', as: 'company' });
      StockLedgerEntry.belongsTo(models.MasterList, { foreignKey: 'item_id', as: 'item' });
      StockLedgerEntry.belongsTo(models.Warehouse, { foreignKey: 'warehouse_id', as: 'warehouse' });
      StockLedgerEntry.belongsTo(models.Project, { foreignKey: 'project_id', as: 'project' });
      StockLedgerEntry.belongsTo(models.User, { foreignKey: 'created_by', as: 'creator' });
    }
  }

  StockLedgerEntry.init(
    {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
      companyId: { type: DataTypes.INTEGER, allowNull: false, field: 'company_id' },
      itemId: { type: DataTypes.INTEGER, allowNull: false, field: 'item_id' },
      warehouseId: { type: DataTypes.INTEGER, allowNull: false, field: 'warehouse_id' },
      postingDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'posting_date' },
      postedAt: { type: DataTypes.DATE, allowNull: false, field: 'posted_at' },
      qtyChange: { type: DataTypes.DECIMAL(15, 3), allowNull: false, field: 'qty_change' },
      balanceQtyAfter: { type: DataTypes.DECIMAL(15, 3), allowNull: false, field: 'balance_qty_after' },
      incomingRate: { type: DataTypes.DECIMAL(15, 4), allowNull: false, defaultValue: 0, field: 'incoming_rate' },
      valuationRate: { type: DataTypes.DECIMAL(15, 4), allowNull: false, defaultValue: 0, field: 'valuation_rate' },
      stockValueChange: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, field: 'stock_value_change' },
      voucherType: {
        type: DataTypes.ENUM('GRN', 'PURCHASE_RETURN', 'MATERIAL_ISSUE', 'OPENING', 'ADJUSTMENT'),
        allowNull: false,
        field: 'voucher_type',
      },
      voucherId: { type: DataTypes.INTEGER, allowNull: false, field: 'voucher_id' },
      voucherItemId: { type: DataTypes.INTEGER, allowNull: true, field: 'voucher_item_id' },
      voucherNo: { type: DataTypes.STRING(40), allowNull: true, field: 'voucher_no' },
      isCancellation: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_cancellation' },
      projectId: { type: DataTypes.INTEGER, allowNull: true, field: 'project_id' },
      remarks: { type: DataTypes.TEXT, allowNull: true },
      createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by' },
    },
    {
      sequelize,
      modelName: 'StockLedgerEntry',
      tableName: 'stock_ledger_entries',
      underscored: true,
      timestamps: true,
      updatedAt: false,
    }
  );

  return StockLedgerEntry;
};
