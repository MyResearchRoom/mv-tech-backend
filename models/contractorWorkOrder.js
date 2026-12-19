const { Model, DataTypes } = require('sequelize');

const STATUSES = ['DRAFT', 'SUBMITTED', 'ISSUED', 'CANCELLED'];
const money = () => ({ type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });

// Part of an issued work order given to an outside contractor, to help the installation company finish on time.
// The contractor's details come from the contractor master (contractorId). Lines: contractor_work_order_items.
// coNumber: CWO/00001/26-27 (one running number per Indian financial year).
// DRAFT → SUBMITTED → ISSUED (admin; rejected → back to DRAFT), or CANCELLED (its quantities go back to the work order).
module.exports = (sequelize) => {
    class ContractorWorkOrder extends Model {
        static associate(models) {
            ContractorWorkOrder.belongsTo(models.WorkOrder, { foreignKey: 'workOrderId', as: 'workOrder' });
            ContractorWorkOrder.belongsTo(models.Contractor, { foreignKey: 'contractorId', as: 'contractor' });
            ContractorWorkOrder.hasMany(models.ContractorWorkOrderItem, { foreignKey: 'contractorWorkOrderId', as: 'items', onDelete: 'CASCADE' });
            ContractorWorkOrder.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
            ContractorWorkOrder.belongsTo(models.User, { foreignKey: 'updatedBy', as: 'updater' });
            ContractorWorkOrder.belongsTo(models.User, { foreignKey: 'approvedBy', as: 'approver' });
        }
    }

    ContractorWorkOrder.init(
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            coNumber: { type: DataTypes.STRING(30), allowNull: true, unique: true },
            workOrderId: { type: DataTypes.INTEGER, allowNull: false },
            contractorId: { type: DataTypes.INTEGER, allowNull: false },
            status: { type: DataTypes.ENUM(...STATUSES), allowNull: false, defaultValue: 'DRAFT' },

            coDate: { type: DataTypes.DATEONLY, allowNull: true },
            startDate: { type: DataTypes.DATEONLY, allowNull: true },
            completionDate: { type: DataTypes.DATEONLY, allowNull: true },

            paymentTerms: { type: DataTypes.TEXT, allowNull: true },
            scopeOfWork: { type: DataTypes.TEXT, allowNull: true },
            terms: { type: DataTypes.TEXT, allowNull: true },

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
            modelName: 'ContractorWorkOrder',
            tableName: 'contractor_work_orders',
            timestamps: true,
        }
    );

    ContractorWorkOrder.STATUSES = STATUSES;
    // statuses whose quantities are taken from the work order
    ContractorWorkOrder.LIVE_STATUSES = ['DRAFT', 'SUBMITTED', 'ISSUED'];

    return ContractorWorkOrder;
};
