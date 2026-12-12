const { Model, DataTypes } = require('sequelize');

const STATUSES = ['DRAFT', 'CONFIRMED', 'COMPLETED', 'CANCELLED'];
const money = () => ({ type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });

// Our sales order (order acceptance) against a client purchase order: one live sales order per PO.
// Lines are copied from the PO when it is created (services/salesOrderService.js).
module.exports = (sequelize) => {
    class SalesOrder extends Model {
        static associate(models) {
            SalesOrder.belongsTo(models.Company, { foreignKey: 'companyId', as: 'company' });
            SalesOrder.belongsTo(models.Client, { foreignKey: 'clientId', as: 'client' });
            SalesOrder.belongsTo(models.Project, { foreignKey: 'projectId', as: 'project' });
            SalesOrder.belongsTo(models.ClientPurchaseOrder, { foreignKey: 'purchaseOrderId', as: 'purchaseOrder' });
            SalesOrder.belongsTo(models.Quotation, { foreignKey: 'quotationId', as: 'quotation' });
            SalesOrder.belongsTo(models.DirectQuotation, { foreignKey: 'directQuotationId', as: 'directQuotation' });
            SalesOrder.belongsTo(models.MasterDropdownValue, { foreignKey: 'billTypeId', as: 'billTypeMaster' });
            SalesOrder.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
            SalesOrder.belongsTo(models.User, { foreignKey: 'updatedBy', as: 'updater' });
            SalesOrder.belongsTo(models.User, { foreignKey: 'confirmedBy', as: 'confirmer' });
            SalesOrder.belongsTo(models.User, { foreignKey: 'cancelledBy', as: 'canceller' });
            SalesOrder.hasMany(models.SalesOrderItem, { foreignKey: 'salesOrderId', as: 'items', onDelete: 'CASCADE' });
            SalesOrder.hasMany(models.WorkOrder, { foreignKey: 'salesOrderId', as: 'workOrders' });
        }
    }

    SalesOrder.init(
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            soNumber: { type: DataTypes.STRING(30), allowNull: false, unique: true },
            status: { type: DataTypes.ENUM(...STATUSES), allowNull: false, defaultValue: 'DRAFT' },

            companyId: { type: DataTypes.INTEGER, allowNull: true },
            clientId: { type: DataTypes.INTEGER, allowNull: false },
            projectId: { type: DataTypes.INTEGER, allowNull: true }, // empty for a direct-quotation PO
            purchaseOrderId: { type: DataTypes.INTEGER, allowNull: false },
            quotationId: { type: DataTypes.INTEGER, allowNull: true },
            directQuotationId: { type: DataTypes.INTEGER, allowNull: true },

            soDate: { type: DataTypes.DATEONLY, allowNull: false },
            // master_dropdown_values (BILL_TYPE); billType is the copied name (utils/masterDropdownFields.js)
            billTypeId: { type: DataTypes.INTEGER, allowNull: true },
            billType: { type: DataTypes.STRING(150), allowNull: true },
            paymentTerm: { type: DataTypes.STRING(255), allowNull: true },
            grLrNo: { type: DataTypes.STRING(100), allowNull: true },
            destination: { type: DataTypes.STRING(150), allowNull: true },

            billingName: { type: DataTypes.STRING(255), allowNull: false },
            billingAddress: { type: DataTypes.TEXT, allowNull: false },
            billingGstin: { type: DataTypes.STRING(15), allowNull: true },
            contactPerson: { type: DataTypes.STRING(150), allowNull: true },
            shippingName: { type: DataTypes.STRING(255), allowNull: true },
            shippingAddress: { type: DataTypes.TEXT, allowNull: false },

            remarks: { type: DataTypes.TEXT, allowNull: true },
            termsAndConditions: { type: DataTypes.TEXT, allowNull: true },

            intraState: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
            subTotal: money(),
            gstTotal: money(),
            cgst: money(),
            sgst: money(),
            igst: money(),
            discountAmount: money(),
            grandTotal: money(),
            poValue: money(),

            confirmedAt: { type: DataTypes.DATE, allowNull: true },
            confirmedBy: { type: DataTypes.INTEGER, allowNull: true },
            completedAt: { type: DataTypes.DATE, allowNull: true },
            cancelledAt: { type: DataTypes.DATE, allowNull: true },
            cancelledBy: { type: DataTypes.INTEGER, allowNull: true },
            cancelReason: { type: DataTypes.STRING(500), allowNull: true },

            createdBy: { type: DataTypes.INTEGER, allowNull: true },
            updatedBy: { type: DataTypes.INTEGER, allowNull: true },
        },
        {
            sequelize,
            modelName: 'SalesOrder',
            tableName: 'sales_orders',
            timestamps: true,
            indexes: [
                { fields: ['clientId'], name: 'idx_sales_orders_client' },
                { fields: ['projectId'], name: 'idx_sales_orders_project' },
                { fields: ['purchaseOrderId'], name: 'idx_sales_orders_po' },
                { fields: ['status'], name: 'idx_sales_orders_status' },
            ],
        }
    );

    SalesOrder.STATUSES = STATUSES;
    // statuses that hold the PO (only one of these per PO)
    SalesOrder.LIVE_STATUSES = ['DRAFT', 'CONFIRMED', 'COMPLETED'];

    return SalesOrder;
};
