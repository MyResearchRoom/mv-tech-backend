const { Model, DataTypes } = require('sequelize');

// A file of a client (Clients screen > Documents tab): uploaded there, or the client's PO
// document uploaded with a purchase order (purchaseOrderId, one per PO).
// sourceId / documentTypeId -> master_dropdown_values (CLIENT_DOCUMENT_SOURCE / CLIENT_DOCUMENT_TYPE).
module.exports = (sequelize) => {
    class ClientDocument extends Model {
        static associate(models) {
            ClientDocument.belongsTo(models.Company, { foreignKey: 'companyId', as: 'company' });
            ClientDocument.belongsTo(models.Client, { foreignKey: 'clientId', as: 'client' });
            ClientDocument.belongsTo(models.Project, { foreignKey: 'projectId', as: 'project' });
            ClientDocument.belongsTo(models.ClientPurchaseOrder, { foreignKey: 'purchaseOrderId', as: 'purchaseOrder' });
            ClientDocument.belongsTo(models.SalesOrder, { foreignKey: 'salesOrderId', as: 'salesOrder' });
            ClientDocument.belongsTo(models.WorkOrder, { foreignKey: 'workOrderId', as: 'workOrder' });
            ClientDocument.belongsTo(models.MasterDropdownValue, { foreignKey: 'sourceId', as: 'source' });
            ClientDocument.belongsTo(models.MasterDropdownValue, { foreignKey: 'documentTypeId', as: 'documentType' });
            ClientDocument.belongsTo(models.User, { foreignKey: 'uploadedBy', as: 'uploader' });
        }
    }

    ClientDocument.init(
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            companyId: { type: DataTypes.INTEGER, allowNull: true },
            clientId: { type: DataTypes.INTEGER, allowNull: false },
            projectId: { type: DataTypes.INTEGER, allowNull: true },
            purchaseOrderId: { type: DataTypes.INTEGER, allowNull: true, unique: true }, // older POs only
            salesOrderId: { type: DataTypes.INTEGER, allowNull: true, unique: true }, // the client's PO document of a sales order
            workOrderId: { type: DataTypes.INTEGER, allowNull: true, unique: true }, // the client's WO document of a work order
            sourceId: { type: DataTypes.INTEGER, allowNull: false },
            documentTypeId: { type: DataTypes.INTEGER, allowNull: false },
            documentDate: { type: DataTypes.DATEONLY, allowNull: true },
            fileName: { type: DataTypes.STRING(255), allowNull: false },
            contentType: { type: DataTypes.STRING(100), allowNull: true },
            fileSize: { type: DataTypes.INTEGER, allowNull: true },
            file: { type: DataTypes.BLOB('long'), allowNull: false },
            remarks: { type: DataTypes.STRING(255), allowNull: true },
            uploadedBy: { type: DataTypes.INTEGER, allowNull: true },
        },
        {
            sequelize,
            modelName: 'ClientDocument',
            tableName: 'client_documents',
            timestamps: true,
            // the file is loaded only by the download endpoint (ClientDocument.unscoped())
            defaultScope: { attributes: { exclude: ['file'] } },
            indexes: [
                { fields: ['clientId', 'createdAt'], name: 'idx_client_documents_client' },
                { fields: ['projectId'], name: 'idx_client_documents_project' },
                { fields: ['purchaseOrderId'], unique: true, name: 'uq_client_documents_purchase_order' },
                { fields: ['salesOrderId'], unique: true, name: 'uq_client_documents_sales_order' },
                { fields: ['workOrderId'], unique: true, name: 'uq_client_documents_work_order' },
            ],
        }
    );

    return ClientDocument;
};
