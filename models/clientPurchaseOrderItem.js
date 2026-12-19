const { Model, DataTypes } = require('sequelize');

const LINE_TYPES = ['ITEM', 'OTHER_CHARGE'];
const money = () => ({ type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });

// One line of a client PO: copied from the accepted quotation line, with the client's quantity.
module.exports = (sequelize) => {
    class ClientPurchaseOrderItem extends Model {
        static associate(models) {
            ClientPurchaseOrderItem.belongsTo(models.ClientPurchaseOrder, {
                foreignKey: 'purchaseOrderId', as: 'purchaseOrder'
            });
        }
    }

    ClientPurchaseOrderItem.init(
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            purchaseOrderId: { type: DataTypes.INTEGER, allowNull: false },
            quotationItemId: { type: DataTypes.INTEGER, allowNull: true },
            estimationItemId: { type: DataTypes.INTEGER, allowNull: true },
            directQuotationItemId: { type: DataTypes.INTEGER, allowNull: true }, // line of a direct quotation
            lineType: { type: DataTypes.ENUM(...LINE_TYPES), allowNull: false },
            masterListId: { type: DataTypes.INTEGER, allowNull: true },

            itemCode: { type: DataTypes.STRING(50), allowNull: true },
            name: { type: DataTypes.STRING(255), allowNull: false },
            brand: { type: DataTypes.STRING(150), allowNull: true },
            modelNumber: { type: DataTypes.STRING(100), allowNull: true },
            hsnCode: { type: DataTypes.STRING(20), allowNull: true },
            unit: { type: DataTypes.STRING(50), allowNull: true },

            quotedQuantity: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
            quantity: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
            unitPrice: money(),
            gstRate: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
            taxableAmount: money(),
            gstAmount: money(),
            labourInstallationCharge: money(),
            labourInstallationAmount: money(),
            labourInstallationGstPercent: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
            labourInstallationGstAmount: money(),
            totalPrice: money(),

            sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        },
        {
            sequelize,
            modelName: 'ClientPurchaseOrderItem',
            tableName: 'client_purchase_order_items',
            timestamps: true,
            indexes: [{ fields: ['purchaseOrderId', 'sortOrder'], name: 'idx_client_po_items_po' }],
        }
    );

    ClientPurchaseOrderItem.LINE_TYPES = LINE_TYPES;

    return ClientPurchaseOrderItem;
};
