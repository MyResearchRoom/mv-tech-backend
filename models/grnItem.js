'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class GrnItem extends Model {
    static associate(models) {
      GrnItem.belongsTo(models.Grn, { foreignKey: 'grn_id', as: 'grn' });
      GrnItem.belongsTo(models.PurchaseOrderItem, { foreignKey: 'po_item_id', as: 'poItem' });
      GrnItem.belongsTo(models.MasterList, { foreignKey: 'item_id', as: 'item' });
      GrnItem.belongsTo(models.MasterDropdownValue, { foreignKey: 'reject_reason_id', as: 'rejectReasonMaster' });
      GrnItem.belongsTo(models.Warehouse, { foreignKey: 'accepted_warehouse_id', as: 'acceptedWarehouse' });
      GrnItem.belongsTo(models.Warehouse, { foreignKey: 'rejected_warehouse_id', as: 'rejectedWarehouse' });
    }
  }

  GrnItem.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      grnId: { type: DataTypes.INTEGER, allowNull: false, field: 'grn_id' },
      poItemId: { type: DataTypes.INTEGER, allowNull: false, field: 'po_item_id' },
      itemId: { type: DataTypes.INTEGER, allowNull: false, field: 'item_id' },
      orderedQty: { type: DataTypes.DECIMAL(15, 3), allowNull: false, field: 'ordered_qty' },
      previouslyReceived: { type: DataTypes.DECIMAL(15, 3), allowNull: false, defaultValue: 0, field: 'previously_received' },
      receivedQty: { type: DataTypes.DECIMAL(15, 3), allowNull: false, field: 'received_qty' },
      acceptedQty: { type: DataTypes.DECIMAL(15, 3), allowNull: false, field: 'accepted_qty' },
      rejectedQty: { type: DataTypes.DECIMAL(15, 3), allowNull: false, defaultValue: 0, field: 'rejected_qty' },
      rejectReasonId: { type: DataTypes.INTEGER, allowNull: true, field: 'reject_reason_id' },
      rejectRemarks: { type: DataTypes.STRING(255), allowNull: true, field: 'reject_remarks' },
      rate: { type: DataTypes.DECIMAL(15, 4), allowNull: false },
      acceptedWarehouseId: { type: DataTypes.INTEGER, allowNull: false, field: 'accepted_warehouse_id' },
      rejectedWarehouseId: { type: DataTypes.INTEGER, allowNull: true, field: 'rejected_warehouse_id' },
      returnedFromAcceptedQty: { type: DataTypes.DECIMAL(15, 3), allowNull: false, defaultValue: 0, field: 'returned_from_accepted_qty' },
      returnedFromRejectedQty: { type: DataTypes.DECIMAL(15, 3), allowNull: false, defaultValue: 0, field: 'returned_from_rejected_qty' },
      billedQty: { type: DataTypes.DECIMAL(15, 3), allowNull: false, defaultValue: 0, field: 'billed_qty' },
    },
    {
      sequelize,
      modelName: 'GrnItem',
      tableName: 'grn_items',
      underscored: true,
      timestamps: true,
    }
  );

  return GrnItem;
};
