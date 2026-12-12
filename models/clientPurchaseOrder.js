const { Model, DataTypes } = require('sequelize');

const money = () => ({ type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });

const QUOTATION_SOURCES = ['PROJECT', 'DIRECT'];

// The client's purchase order against an accepted quotation (one per quotation). Rates come
// from the quotation; only quantities may differ.
//   PROJECT: a project's accepted quotation (quotationId, projectId)
//   DIRECT:  an accepted direct quotation of the Quotations page (directQuotationId, no project)
module.exports = (sequelize) => {
    class ClientPurchaseOrder extends Model {
        static associate(models) {
            ClientPurchaseOrder.belongsTo(models.Company, { foreignKey: 'companyId', as: 'company' });
            ClientPurchaseOrder.belongsTo(models.Client, { foreignKey: 'clientId', as: 'client' });
            ClientPurchaseOrder.belongsTo(models.Project, { foreignKey: 'projectId', as: 'project' });
            ClientPurchaseOrder.belongsTo(models.Quotation, { foreignKey: 'quotationId', as: 'quotation' });
            ClientPurchaseOrder.belongsTo(models.DirectQuotation, { foreignKey: 'directQuotationId', as: 'directQuotation' });
            ClientPurchaseOrder.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
            ClientPurchaseOrder.belongsTo(models.User, { foreignKey: 'updatedBy', as: 'updater' });
            ClientPurchaseOrder.hasMany(models.ClientPurchaseOrderItem, {
                foreignKey: 'purchaseOrderId', as: 'items', onDelete: 'CASCADE'
            });
            // the client's PO file, kept in client_documents (shown in the client's Documents tab)
            ClientPurchaseOrder.hasOne(models.ClientDocument, {
                foreignKey: 'purchaseOrderId', as: 'poDocument', onDelete: 'CASCADE'
            });
        }
    }

    ClientPurchaseOrder.init(
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            poCode: { type: DataTypes.STRING(30), allowNull: false, unique: true },
            companyId: { type: DataTypes.INTEGER, allowNull: true },
            clientId: { type: DataTypes.INTEGER, allowNull: false },
            quotationSource: { type: DataTypes.ENUM(...QUOTATION_SOURCES), allowNull: false, defaultValue: 'PROJECT' },
            projectId: { type: DataTypes.INTEGER, allowNull: true }, // PROJECT only
            quotationId: { type: DataTypes.INTEGER, allowNull: true, unique: true }, // PROJECT only
            directQuotationId: { type: DataTypes.INTEGER, allowNull: true, unique: true }, // DIRECT only

            // the client's own PO number (optional, unique per client)
            clientPoNumber: { type: DataTypes.STRING(100), allowNull: true },

            clientPoDate: { type: DataTypes.DATEONLY, allowNull: false },
            receivedOn: { type: DataTypes.DATEONLY, allowNull: true },
            deliveryLocation: { type: DataTypes.STRING(500), allowNull: true },
            remarks: { type: DataTypes.TEXT, allowNull: true },

            subTotal: money(),
            gstTotal: money(),
            labourTotal: money(),
            discountAmount: money(),
            grandTotal: money(),
            quotationTotal: money(),

            // the client's PO document: client_documents.purchaseOrderId (association poDocument)

            createdBy: { type: DataTypes.INTEGER, allowNull: true },
            updatedBy: { type: DataTypes.INTEGER, allowNull: true },
        },
        {
            sequelize,
            modelName: 'ClientPurchaseOrder',
            tableName: 'client_purchase_orders',
            timestamps: true,
            indexes: [
                { fields: ['clientId'], name: 'idx_client_po_client' },
                { fields: ['projectId'], name: 'idx_client_po_project' },
                { fields: ['clientId', 'clientPoNumber'], unique: true, name: 'uq_client_po_client_number' },
            ],
        }
    );

    ClientPurchaseOrder.QUOTATION_SOURCES = QUOTATION_SOURCES;

    return ClientPurchaseOrder;
};
