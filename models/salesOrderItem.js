const { Model, DataTypes } = require('sequelize');

const LINE_TYPES = ['ITEM', 'INSTALLATION', 'OTHER_CHARGE'];
const money = () => ({ type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });

// One printed line of a sales order (material only). A PO item gives an ITEM line; its labour
// charge is kept on the same line for reference (labour* columns). PO other charges are
// OTHER_CHARGE lines. INSTALLATION lines exist only on sales orders made before this change.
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
            purchaseOrderItemId: { type: DataTypes.INTEGER, allowNull: true }, // older sales orders only
            // the quotation line it came from: project quotation line / its BOQ line, or direct quotation line
            quotationItemId: { type: DataTypes.INTEGER, allowNull: true },
            estimationItemId: { type: DataTypes.INTEGER, allowNull: true },
            directQuotationItemId: { type: DataTypes.INTEGER, allowNull: true },
            lineType: { type: DataTypes.ENUM(...LINE_TYPES), allowNull: false },
            masterListId: { type: DataTypes.INTEGER, allowNull: true },

            itemCode: { type: DataTypes.STRING(50), allowNull: true },
            name: { type: DataTypes.STRING(255), allowNull: true },
            brand: { type: DataTypes.STRING(150), allowNull: true },
            modelNumber: { type: DataTypes.STRING(100), allowNull: true },
            description: { type: DataTypes.STRING(500), allowNull: false },
            hsnSac: { type: DataTypes.STRING(20), allowNull: true },
            unit: { type: DataTypes.STRING(50), allowNull: true },

            quotedQuantity: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
            quantity: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 }, // the client's ordered quantity
            rate: money(),
            gstRate: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
            amount: money(),
            gstAmount: money(),

            // labour & installation of an ITEM line: reference only (not in the sales order total),
            // used by the work order. Older sales orders have an INSTALLATION line instead.
            labourRate: money(),
            labourGstRate: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
            labourAmount: money(),
            labourGstAmount: money(),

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
