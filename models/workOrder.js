const { Model, DataTypes } = require('sequelize');

const STATUSES = ['DRAFT', 'ISSUED', 'IN_PROGRESS', 'COMPLETED', 'CLOSED', 'CANCELLED'];
const ISSUED_TO_TYPES = ['INTERNAL', 'INSTALLATION_CONTRACTOR', 'SUPPLY_INSTALL_CONTRACTOR'];
const money = () => ({ type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });

// Installation work of a project, given to our own team (INTERNAL) or to another company
// (INSTALLATION_CONTRACTOR / SUPPLY_INSTALL_CONTRACTOR), against a confirmed sales order.
module.exports = (sequelize) => {
    class WorkOrder extends Model {
        static associate(models) {
            WorkOrder.belongsTo(models.Company, { foreignKey: 'companyId', as: 'company' });
            WorkOrder.belongsTo(models.Client, { foreignKey: 'clientId', as: 'client' });
            WorkOrder.belongsTo(models.Project, { foreignKey: 'projectId', as: 'project' });
            WorkOrder.belongsTo(models.SalesOrder, { foreignKey: 'salesOrderId', as: 'salesOrder' });
            WorkOrder.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
            WorkOrder.belongsTo(models.User, { foreignKey: 'updatedBy', as: 'updater' });
            WorkOrder.hasMany(models.WorkOrderItem, { foreignKey: 'workOrderId', as: 'items', onDelete: 'CASCADE' });
        }
    }

    WorkOrder.init(
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            woNumber: { type: DataTypes.STRING(30), allowNull: false, unique: true },
            status: { type: DataTypes.ENUM(...STATUSES), allowNull: false, defaultValue: 'DRAFT' },
            issuedToType: { type: DataTypes.ENUM(...ISSUED_TO_TYPES), allowNull: false },

            companyId: { type: DataTypes.INTEGER, allowNull: true },
            clientId: { type: DataTypes.INTEGER, allowNull: true },
            projectId: { type: DataTypes.INTEGER, allowNull: false },
            salesOrderId: { type: DataTypes.INTEGER, allowNull: false },

            woDate: { type: DataTypes.DATEONLY, allowNull: false },
            startDate: { type: DataTypes.DATEONLY, allowNull: false },
            completionDate: { type: DataTypes.DATEONLY, allowNull: false },
            workLocation: { type: DataTypes.STRING(500), allowNull: false },
            siteContactName: { type: DataTypes.STRING(150), allowNull: true },
            siteContactPhone: { type: DataTypes.STRING(20), allowNull: true },
            scopeOfWork: { type: DataTypes.TEXT, allowNull: true },

            teamName: { type: DataTypes.STRING(150), allowNull: true },
            supervisorName: { type: DataTypes.STRING(150), allowNull: true },
            supervisorPhone: { type: DataTypes.STRING(20), allowNull: true },

            contractorName: { type: DataTypes.STRING(255), allowNull: true },
            contractorAddress: { type: DataTypes.TEXT, allowNull: true },
            contactPerson: { type: DataTypes.STRING(150), allowNull: true },
            contractorPhone: { type: DataTypes.STRING(20), allowNull: true },
            contractorEmail: { type: DataTypes.STRING(150), allowNull: true },
            contractorGstin: { type: DataTypes.STRING(15), allowNull: true },
            contractorPan: { type: DataTypes.STRING(10), allowNull: true },
            gstRate: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
            retentionPercent: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
            paymentTerms: { type: DataTypes.TEXT, allowNull: true },
            penaltyClause: { type: DataTypes.TEXT, allowNull: true },

            terms: { type: DataTypes.TEXT, allowNull: true },

            subTotal: money(),
            gstAmount: money(),
            grandTotal: money(),
            retentionAmount: money(),

            progressNote: { type: DataTypes.STRING(500), allowNull: true },
            issuedAt: { type: DataTypes.DATE, allowNull: true },
            startedAt: { type: DataTypes.DATE, allowNull: true },
            completedAt: { type: DataTypes.DATE, allowNull: true },
            closedAt: { type: DataTypes.DATE, allowNull: true },
            cancelledAt: { type: DataTypes.DATE, allowNull: true },
            cancelReason: { type: DataTypes.STRING(500), allowNull: true },

            createdBy: { type: DataTypes.INTEGER, allowNull: true },
            updatedBy: { type: DataTypes.INTEGER, allowNull: true },
        },
        {
            sequelize,
            modelName: 'WorkOrder',
            tableName: 'work_orders',
            timestamps: true,
            indexes: [
                { fields: ['projectId'], name: 'idx_work_orders_project' },
                { fields: ['salesOrderId'], name: 'idx_work_orders_so' },
                { fields: ['status'], name: 'idx_work_orders_status' },
            ],
        }
    );

    WorkOrder.STATUSES = STATUSES;
    WorkOrder.ISSUED_TO_TYPES = ISSUED_TO_TYPES;
    // statuses whose quantities count against the sales order
    WorkOrder.LIVE_STATUSES = ['DRAFT', 'ISSUED', 'IN_PROGRESS', 'COMPLETED', 'CLOSED'];

    return WorkOrder;
};
