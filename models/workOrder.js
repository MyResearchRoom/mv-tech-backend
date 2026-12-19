const { Model, DataTypes } = require('sequelize');

const STATUSES = ['DRAFT', 'SUBMITTED', 'ISSUED', 'CANCELLED'];
const money = () => ({ type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });

// The client's installation work order of a project, recorded against a confirmed sales order.
//   companyId              the company that owns the project and the sales order (material)
//   installationCompanyId  the company that installs and bills it; another company = transferred
//                          (the project then also shows in that company's project list)
// Part of the work can be given to contractors after it is issued (contractor_work_orders).
// DRAFT → SUBMITTED → ISSUED (approved by an admin; the flow ends here), or CANCELLED (from DRAFT / SUBMITTED).
module.exports = (sequelize) => {
    class WorkOrder extends Model {
        static associate(models) {
            WorkOrder.belongsTo(models.Company, { foreignKey: 'companyId', as: 'company' });
            WorkOrder.belongsTo(models.Company, { foreignKey: 'installationCompanyId', as: 'installationCompany' });
            WorkOrder.hasOne(models.ClientDocument, { foreignKey: 'workOrderId', as: 'clientWoDocument' });
            WorkOrder.belongsTo(models.Client, { foreignKey: 'clientId', as: 'client' });
            WorkOrder.belongsTo(models.Project, { foreignKey: 'projectId', as: 'project' });
            WorkOrder.belongsTo(models.SalesOrder, { foreignKey: 'salesOrderId', as: 'salesOrder' });
            WorkOrder.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
            WorkOrder.belongsTo(models.User, { foreignKey: 'updatedBy', as: 'updater' });
            WorkOrder.belongsTo(models.User, { foreignKey: 'approvedBy', as: 'approver' });
            WorkOrder.hasMany(models.WorkOrderItem, { foreignKey: 'workOrderId', as: 'items', onDelete: 'CASCADE' });
            WorkOrder.hasMany(models.ContractorWorkOrder, { foreignKey: 'workOrderId', as: 'contractorOrders' });
        }
    }

    WorkOrder.init(
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            woNumber: { type: DataTypes.STRING(30), allowNull: false, unique: true },
            status: { type: DataTypes.ENUM(...STATUSES), allowNull: false, defaultValue: 'DRAFT' },

            companyId: { type: DataTypes.INTEGER, allowNull: true },
            installationCompanyId: { type: DataTypes.INTEGER, allowNull: true },
            clientId: { type: DataTypes.INTEGER, allowNull: true },
            projectId: { type: DataTypes.INTEGER, allowNull: false },
            salesOrderId: { type: DataTypes.INTEGER, allowNull: false },

            clientWoNumber: { type: DataTypes.STRING(100), allowNull: true },
            clientWoDate: { type: DataTypes.DATEONLY, allowNull: true },
            woReceivedOn: { type: DataTypes.DATEONLY, allowNull: true },
            woDate: { type: DataTypes.DATEONLY, allowNull: false },
            completionDate: { type: DataTypes.DATEONLY, allowNull: true },
            paymentTerms: { type: DataTypes.TEXT, allowNull: true },
            scopeOfWork: { type: DataTypes.TEXT, allowNull: true },
            remarks: { type: DataTypes.TEXT, allowNull: true },

            subTotal: money(),
            gstAmount: money(),
            grandTotal: money(),

            submittedAt: { type: DataTypes.DATE, allowNull: true },
            approvedAt: { type: DataTypes.DATE, allowNull: true },
            approvedBy: { type: DataTypes.INTEGER, allowNull: true },
            rejectReason: { type: DataTypes.STRING(500), allowNull: true },
            issuedAt: { type: DataTypes.DATE, allowNull: true },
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
                { fields: ['installationCompanyId'], name: 'idx_work_orders_installation_company' },
            ],
        }
    );

    WorkOrder.STATUSES = STATUSES;
    // statuses whose quantities count against the sales order
    WorkOrder.LIVE_STATUSES = ['DRAFT', 'SUBMITTED', 'ISSUED'];
    // statuses that keep the sales order from being completed (not yet issued)
    WorkOrder.OPEN_STATUSES = ['DRAFT', 'SUBMITTED'];

    return WorkOrder;
};
