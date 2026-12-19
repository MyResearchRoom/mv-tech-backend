const { Model, DataTypes } = require('sequelize');

const money = () => ({ type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });

// One work order line given to a contractor.
//   woRate       client installation rate of the work order line (reference, never printed for the contractor)
//   rate         contractor installation rate; amount = quantity × rate
//   gstRate      GST % on the contractor's work; gstAmount = amount × GST % / 100
//   totalAmount  amount + gstAmount
module.exports = (sequelize) => {
    class ContractorWorkOrderItem extends Model {
        static associate(models) {
            ContractorWorkOrderItem.belongsTo(models.ContractorWorkOrder, { foreignKey: 'contractorWorkOrderId', as: 'contractorWorkOrder' });
            ContractorWorkOrderItem.belongsTo(models.WorkOrderItem, { foreignKey: 'workOrderItemId', as: 'workOrderItem' });
        }
    }

    ContractorWorkOrderItem.init(
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            contractorWorkOrderId: { type: DataTypes.INTEGER, allowNull: false },
            workOrderItemId: { type: DataTypes.INTEGER, allowNull: false },

            itemCode: { type: DataTypes.STRING(50), allowNull: true },
            description: { type: DataTypes.STRING(500), allowNull: false },
            hsnSac: { type: DataTypes.STRING(20), allowNull: true },
            unit: { type: DataTypes.STRING(50), allowNull: true },

            quantity: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
            woRate: money(),
            rate: money(),
            amount: money(),
            gstRate: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
            gstAmount: money(),
            totalAmount: money(),

            sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        },
        {
            sequelize,
            modelName: 'ContractorWorkOrderItem',
            tableName: 'contractor_work_order_items',
            timestamps: true,
            indexes: [
                { fields: ['contractorWorkOrderId', 'sortOrder'], name: 'idx_cwo_items_order' },
                { fields: ['workOrderItemId'], name: 'idx_cwo_items_wo_item' },
            ],
        }
    );

    return ContractorWorkOrderItem;
};
