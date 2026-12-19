const { Model, DataTypes } = require('sequelize');

// Contractor master (like suppliers): companies we give installation work orders to.
// Managed from Projects → Work Orders → Contractors; picked on an installation contractor work order.
module.exports = (sequelize) => {
    class Contractor extends Model {
        static associate(models) {
            Contractor.belongsTo(models.Company, { foreignKey: 'companyId', as: 'company' });
            Contractor.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
            Contractor.belongsTo(models.User, { foreignKey: 'updatedBy', as: 'updater' });
            Contractor.hasMany(models.ContractorWorkOrder, { foreignKey: 'contractorId', as: 'contractorWorkOrders' });
        }
    }

    Contractor.init(
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            companyId: { type: DataTypes.INTEGER, allowNull: true },
            contractorCode: { type: DataTypes.STRING(20), allowNull: false, unique: true },
            name: { type: DataTypes.STRING(200), allowNull: false },
            contactPerson: { type: DataTypes.STRING(150), allowNull: true },
            phone: { type: DataTypes.STRING(20), allowNull: true },
            email: { type: DataTypes.STRING(150), allowNull: true },
            gstin: { type: DataTypes.STRING(15), allowNull: true },
            stateCode: { type: DataTypes.STRING(5), allowNull: true },
            pan: { type: DataTypes.STRING(10), allowNull: true },
            addressLine1: { type: DataTypes.STRING(255), allowNull: true },
            addressLine2: { type: DataTypes.STRING(255), allowNull: true },
            city: { type: DataTypes.STRING(100), allowNull: true },
            state: { type: DataTypes.STRING(100), allowNull: true },
            pincode: { type: DataTypes.STRING(10), allowNull: true },
            workType: { type: DataTypes.STRING(150), allowNull: true },
            labourLicenceNo: { type: DataTypes.STRING(100), allowNull: true },
            pfNo: { type: DataTypes.STRING(50), allowNull: true },
            esicNo: { type: DataTypes.STRING(50), allowNull: true },
            insuranceValidTill: { type: DataTypes.DATEONLY, allowNull: true },
            paymentTermsDays: { type: DataTypes.INTEGER, allowNull: true },
            status: { type: DataTypes.ENUM('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' },
            remarks: { type: DataTypes.STRING(500), allowNull: true },
            createdBy: { type: DataTypes.INTEGER, allowNull: true },
            updatedBy: { type: DataTypes.INTEGER, allowNull: true },
        },
        {
            sequelize,
            modelName: 'Contractor',
            tableName: 'contractors',
            timestamps: true,
            indexes: [
                { fields: ['companyId', 'status'], name: 'idx_contractors_company_status' },
                { fields: ['name'], name: 'idx_contractors_name' },
            ],
        }
    );

    return Contractor;
};
