const { Model, DataTypes } = require('sequelize');

const LINE_TYPES = ['ITEM', 'INSTALLATION', 'OTHER_CHARGE'];
const money = () => ({ type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });

// One printed line of a sales order. A PO item gives an ITEM line and, when it has a labour
// charge, an INSTALLATION line (SAC 9954, its own GST %). PO other charges are OTHER_CHARGE lines.
module.exports = (sequelize) => {
    class SalesOrderItem extends Model {
        static associate(models) {
            SalesOrderItem.belongsTo(models.SalesOrder, { foreignKey: 'salesOrderId', as: 'salesOrder' });
            SalesOrderItem.hasMany(models.WorkOrderItem, { foreignKey: 'salesOrderItemId', as: 'workOrderItems' });
        }
    }

    SalesOrderItem.init(
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            salesOrderId: { type: DataTypes.INTEGER, allowNull: false },
            purchaseOrderItemId: { type: DataTypes.INTEGER, allowNull: true },
            lineType: { type: DataTypes.ENUM(...LINE_TYPES), allowNull: false },
            masterListId: { type: DataTypes.INTEGER, allowNull: true },

            itemCode: { type: DataTypes.STRING(50), allowNull: true },
            description: { type: DataTypes.STRING(500), allowNull: false },
            hsnSac: { type: DataTypes.STRING(20), allowNull: true },
            unit: { type: DataTypes.STRING(50), allowNull: true },

            quantity: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
            rate: money(),
            gstRate: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
            amount: money(),
            gstAmount: money(),

            sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        },
        {
            sequelize,
            modelName: 'SalesOrderItem',
            tableName: 'sales_order_items',
            timestamps: true,
            indexes: [{ fields: ['salesOrderId', 'sortOrder'], name: 'idx_sales_order_items_so' }],
        }
    );

    SalesOrderItem.LINE_TYPES = LINE_TYPES;

    return SalesOrderItem;
};
