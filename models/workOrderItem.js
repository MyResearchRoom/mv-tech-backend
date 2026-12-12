const { Model, DataTypes } = require('sequelize');

const MATERIAL_BY = ['COMPANY', 'CONTRACTOR'];
const money = () => ({ type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });

// One line of a work order: a sales order material line with the quantity given on this work order.
// rate = installRate (+ supplyRate when the contractor supplies the material); 0 for an internal team.
module.exports = (sequelize) => {
    class WorkOrderItem extends Model {
        static associate(models) {
            WorkOrderItem.belongsTo(models.WorkOrder, { foreignKey: 'workOrderId', as: 'workOrder' });
            WorkOrderItem.belongsTo(models.SalesOrderItem, { foreignKey: 'salesOrderItemId', as: 'salesOrderItem' });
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
            executedQty: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
            materialBy: { type: DataTypes.ENUM(...MATERIAL_BY), allowNull: false, defaultValue: 'COMPANY' },
            installRate: money(),
            supplyRate: money(),
            rate: money(),
            amount: money(),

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

    WorkOrderItem.MATERIAL_BY = MATERIAL_BY;

    return WorkOrderItem;
};
