const { Model, DataTypes } = require('sequelize');

const money = () => ({ type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });

// One installation line of a work order: a sales order material line with the quantity on this work order.
//   rate / amount: installation rate (default: the sales order line's labour rate, from the quotation); amount = qty × rate
//   gstRate / gstAmount: installation GST % (default: the sales order line's labour GST %); GST = amount × % / 100
module.exports = (sequelize) => {
    class WorkOrderItem extends Model {
        static associate(models) {
            WorkOrderItem.belongsTo(models.WorkOrder, { foreignKey: 'workOrderId', as: 'workOrder' });
            WorkOrderItem.belongsTo(models.SalesOrderItem, { foreignKey: 'salesOrderItemId', as: 'salesOrderItem' });
            WorkOrderItem.hasMany(models.ContractorWorkOrderItem, { foreignKey: 'workOrderItemId', as: 'contractorItems' });
        }
    }

    WorkOrderItem.init(
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            workOrderId: { type: DataTypes.INTEGER, allowNull: false },
            salesOrderItemId: { type: DataTypes.INTEGER, allowNull: false },

            itemCode: { type: DataTypes.STRING(50), allowNull: true },
            description: { type: DataTypes.STRING(500), allowNull: false },
            hsnSac: { type: DataTypes.STRING(20), allowNull: true },
            unit: { type: DataTypes.STRING(50), allowNull: true },

            soQuantity: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
            quantity: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
            rate: money(),
            amount: money(),
            gstRate: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
            gstAmount: money(),

            sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        },
        {
            sequelize,
            modelName: 'WorkOrderItem',
            tableName: 'work_order_items',
            timestamps: true,
            indexes: [
                { fields: ['workOrderId', 'sortOrder'], name: 'idx_work_order_items_wo' },
                { fields: ['salesOrderItemId'], name: 'idx_work_order_items_so_item' },
            ],
        }
    );

    return WorkOrderItem;
};
