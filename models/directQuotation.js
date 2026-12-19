const { Model, DataTypes } = require('sequelize');

const STATUSES = ['DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'SUPERSEDED', 'EXPIRED', 'CANCELLED'];
const TAX_TYPES = ['INTRA_STATE', 'INTER_STATE'];
const PERIOD_UNITS = ['DAYS', 'WEEKS', 'MONTHS', 'YEARS'];

// Quotation made directly for a client (new or existing) from Item Master items: no prospect,
// no BOQ. Separate from Quotation (prospect quotations). See controllers/directQuotationController.js.
module.exports = (sequelize) => {
    class DirectQuotation extends Model {
        static associate(models) {
            DirectQuotation.belongsTo(models.Company, { foreignKey: 'companyId', as: 'company' });
            DirectQuotation.belongsTo(models.Client, { foreignKey: 'clientId', as: 'client' });
            DirectQuotation.belongsTo(models.DirectQuotation, {
                foreignKey: 'previousQuotationId', as: 'previousQuotation'
            });
            DirectQuotation.belongsTo(models.MasterDropdownValue, {
                foreignKey: 'warrantyStartsFromId', as: 'warrantyStartsFromMaster'
            });

            DirectQuotation.hasMany(models.DirectQuotationItem, { foreignKey: 'quotationId', as: 'items' });
            DirectQuotation.hasMany(models.DirectQuotationPaymentTerm, { foreignKey: 'quotationId', as: 'paymentTerms' });
            DirectQuotation.hasMany(models.DirectQuotationScope, { foreignKey: 'quotationId', as: 'scopes' });
            DirectQuotation.hasMany(models.DirectQuotationTerm, { foreignKey: 'quotationId', as: 'terms' });
            // the client's purchase order against this quotation (accepted quotations only, at most one)
            DirectQuotation.hasOne(models.ClientPurchaseOrder, { foreignKey: 'directQuotationId', as: 'purchaseOrder' });
            // its sales orders (one live at a time; include with where: { status: SalesOrder.LIVE_STATUSES })
            DirectQuotation.hasOne(models.SalesOrder, { foreignKey: 'directQuotationId', as: 'salesOrder' });

            DirectQuotation.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
            DirectQuotation.belongsTo(models.User, { foreignKey: 'sentBy', as: 'sender' });
            DirectQuotation.belongsTo(models.User, { foreignKey: 'acceptedBy', as: 'accepter' });
            DirectQuotation.belongsTo(models.User, { foreignKey: 'rejectedBy', as: 'rejecter' });
        }
    }

    // a new object per field: Sequelize writes the column name onto it, so a shared object maps every field to one column
    const money = () => ({ type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });

    DirectQuotation.init(
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            quotationNo: { type: DataTypes.STRING(50), allowNull: false },
            revision: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
            quotationCode: { type: DataTypes.STRING(60), allowNull: false, unique: true },
            previousQuotationId: { type: DataTypes.INTEGER, allowNull: true },

            companyId: { type: DataTypes.INTEGER, allowNull: false },
            clientId: { type: DataTypes.INTEGER, allowNull: false },

            // client details as quoted
            clientName: { type: DataTypes.STRING(200), allowNull: false },
            clientLegalName: { type: DataTypes.STRING(200), allowNull: true },
            clientContactPerson: { type: DataTypes.STRING(100), allowNull: true },
            clientMobile: { type: DataTypes.STRING(20), allowNull: true },
            clientEmail: { type: DataTypes.STRING(150), allowNull: true },
            clientGstin: { type: DataTypes.STRING(15), allowNull: true },
            clientGstStatus: { type: DataTypes.STRING(50), allowNull: true },
            clientStateCode: { type: DataTypes.STRING(2), allowNull: true },
            clientBillingAddress: { type: DataTypes.TEXT, allowNull: true },
            siteAddress: { type: DataTypes.TEXT, allowNull: true },

            title: { type: DataTypes.STRING(255), allowNull: false },
            status: { type: DataTypes.ENUM(...STATUSES), allowNull: false, defaultValue: 'DRAFT' },
            quotationDate: { type: DataTypes.DATEONLY, allowNull: false },
            validUntil: { type: DataTypes.DATEONLY, allowNull: false },

            companyStateCode: { type: DataTypes.STRING(2), allowNull: true },
            taxType: { type: DataTypes.ENUM(...TAX_TYPES), allowNull: false, defaultValue: 'INTRA_STATE' },

            subTotal: money(),
            cgstTotal: money(),
            sgstTotal: money(),
            igstTotal: money(),
            gstTotal: money(),
            grandTotal: money(),

            deliveryPeriodValue: { type: DataTypes.INTEGER, allowNull: true },
            deliveryPeriodUnit: { type: DataTypes.ENUM(...PERIOD_UNITS), allowNull: true },
            deliveryLocation: { type: DataTypes.STRING(500), allowNull: true },
            mobilisationDays: { type: DataTypes.INTEGER, allowNull: true },
            executionPeriodValue: { type: DataTypes.INTEGER, allowNull: true },
            executionPeriodUnit: { type: DataTypes.ENUM(...PERIOD_UNITS), allowNull: true },
            warrantyMonths: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
            warrantyStartsFromId: { type: DataTypes.INTEGER, allowNull: true },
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
            modelName: 'DirectQuotation',
            tableName: 'direct_quotations',
            timestamps: true,
            indexes: [
                { unique: true, fields: ['quotationNo', 'revision'], name: 'uq_direct_quotations_no_revision' },
                { fields: ['companyId', 'status'], name: 'idx_direct_quotations_company_status' },
                { fields: ['clientId'], name: 'idx_direct_quotations_client' },
                { fields: ['companyId', 'quotationDate'], name: 'idx_direct_quotations_company_date' },
            ],
        }
    );

    DirectQuotation.STATUSES = STATUSES;
    DirectQuotation.TAX_TYPES = TAX_TYPES;
    DirectQuotation.PERIOD_UNITS = PERIOD_UNITS;
    return DirectQuotation;
};
