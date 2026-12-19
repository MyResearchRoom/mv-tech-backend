const { Model, DataTypes } = require('sequelize');

const QUOTATION_STATUSES = ['DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'SUPERSEDED', 'EXPIRED', 'CANCELLED'];
const PERIOD_UNITS = ['DAYS', 'WEEKS', 'MONTHS', 'YEARS'];

const money = () => ({ type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });

module.exports = (sequelize) => {
    class Quotation extends Model {
        static associate(models) {
            Quotation.belongsTo(models.Prospect, { foreignKey: 'prospectId', as: 'prospect' });
            Quotation.belongsTo(models.ProspectProject, { foreignKey: 'prospectProjectId', as: 'prospectProject' });
            Quotation.belongsTo(models.ProspectTower, { foreignKey: 'towerId', as: 'tower' });
            Quotation.belongsTo(models.ProspectEstimation, { foreignKey: 'estimationId', as: 'estimation' });
            Quotation.belongsTo(models.Company, { foreignKey: 'companyId', as: 'company' });
            // "Warranty starts from" option (master_dropdown_values, typeCode WARRANTY_STARTS_FROM)
            Quotation.belongsTo(models.MasterDropdownValue, {
                foreignKey: 'warrantyStartsFromId', as: 'warrantyStartsFromMaster', constraints: false,
            });

            Quotation.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
            Quotation.belongsTo(models.User, { foreignKey: 'sentBy', as: 'sender' });
            Quotation.belongsTo(models.User, { foreignKey: 'acceptedBy', as: 'accepter' });
            Quotation.belongsTo(models.User, { foreignKey: 'rejectedBy', as: 'rejecter' });

            // R2 points to R1, R3 to R2 ...
            Quotation.belongsTo(Quotation, { foreignKey: 'previousQuotationId', as: 'previousRevision' });

            Quotation.hasMany(models.QuotationPaymentTerm, {
                foreignKey: 'quotationId', as: 'paymentTerms', onDelete: 'CASCADE',
            });
            Quotation.hasMany(models.QuotationScope, {
                foreignKey: 'quotationId', as: 'scopes', onDelete: 'CASCADE',
            });
            Quotation.hasMany(models.QuotationTerm, {
                foreignKey: 'quotationId', as: 'terms', onDelete: 'CASCADE',
            });
            Quotation.hasMany(models.QuotationItem, {
                foreignKey: 'quotationId', as: 'items', onDelete: 'CASCADE',
            });
            // floors of the tower this revision covers (none = every floor)
            Quotation.hasMany(models.QuotationFloor, {
                foreignKey: 'quotationId', as: 'floors', onDelete: 'CASCADE',
            });
            // the project this accepted quotation became on conversion
            Quotation.hasOne(models.Project, {
                foreignKey: 'sourceQuotationId', as: 'convertedProject', constraints: false,
            });
        }
    }

    Quotation.init(
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },

            quotationNo: { type: DataTypes.STRING(50), allowNull: false },
            revision: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
            quotationCode: { type: DataTypes.STRING(60), allowNull: false, unique: true },
            previousQuotationId: { type: DataTypes.INTEGER, allowNull: true },

            prospectId: { type: DataTypes.INTEGER, allowNull: false },
            prospectProjectId: { type: DataTypes.INTEGER, allowNull: false },
            towerId: { type: DataTypes.INTEGER, allowNull: false },
            estimationId: { type: DataTypes.INTEGER, allowNull: false },
            companyId: { type: DataTypes.INTEGER, allowNull: true },

            title: { type: DataTypes.STRING(255), allowNull: false },
            status: {
                type: DataTypes.ENUM(...QUOTATION_STATUSES),
                allowNull: false,
                defaultValue: 'DRAFT',
            },
            quotationDate: { type: DataTypes.DATEONLY, allowNull: false },
            validUntil: { type: DataTypes.DATEONLY, allowNull: false },

            // copied from the estimation
            estimationCode: { type: DataTypes.STRING(50), allowNull: false },
            estimationVersion: { type: DataTypes.INTEGER, allowNull: false },
            estimationTotal: money(),

            subTotal: money(),
            gstTotal: money(),
            labourTotal: money(),
            discountAmount: money(),
            grandTotal: money(),

            deliveryPeriodValue: { type: DataTypes.INTEGER, allowNull: true },
            deliveryPeriodUnit: { type: DataTypes.ENUM(...PERIOD_UNITS), allowNull: true },
            deliveryLocation: { type: DataTypes.STRING(500), allowNull: true },
            mobilisationDays: { type: DataTypes.INTEGER, allowNull: true },
            executionPeriodValue: { type: DataTypes.INTEGER, allowNull: true },
            executionPeriodUnit: { type: DataTypes.ENUM(...PERIOD_UNITS), allowNull: true },
            warrantyMonths: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
            warrantyStartsFromId: { type: DataTypes.INTEGER, allowNull: true },
            // name of the option, copied so the quotation doesn't change when the option is renamed / deleted
            warrantyStartsFrom: { type: DataTypes.STRING(150), allowNull: true },
            defectLiabilityMonths: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },

            sentAt: { type: DataTypes.DATE, allowNull: true },
            sentBy: { type: DataTypes.INTEGER, allowNull: true },
            acceptedAt: { type: DataTypes.DATE, allowNull: true },
            acceptedBy: { type: DataTypes.INTEGER, allowNull: true },
            rejectedAt: { type: DataTypes.DATE, allowNull: true },
            rejectedBy: { type: DataTypes.INTEGER, allowNull: true },
            rejectedReason: { type: DataTypes.STRING(500), allowNull: true },
            remarks: { type: DataTypes.TEXT, allowNull: true },
            createdBy: { type: DataTypes.INTEGER, allowNull: true },
        },
        {
            sequelize,
            modelName: 'Quotation',
            tableName: 'quotations',
            timestamps: true,
            indexes: [
                { unique: true, fields: ['quotationNo', 'revision'], name: 'uq_quotations_no_revision' },
                { fields: ['towerId', 'status'], name: 'idx_quotations_tower_status' },
                { fields: ['prospectId'], name: 'idx_quotations_prospect' },
                { fields: ['estimationId'], name: 'idx_quotations_estimation' },
                { fields: ['companyId', 'status'], name: 'idx_quotations_company_status' },
            ],
        }
    );

    Quotation.STATUSES = QUOTATION_STATUSES;
    Quotation.PERIOD_UNITS = PERIOD_UNITS;

    return Quotation;
};
