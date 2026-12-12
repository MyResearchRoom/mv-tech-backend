const { Model, DataTypes } = require('sequelize');

// Payment milestone of a quotation (percents add up to 100).
module.exports = (sequelize) => {
    class QuotationPaymentTerm extends Model {
        static associate(models) {
            QuotationPaymentTerm.belongsTo(models.Quotation, { foreignKey: 'quotationId', as: 'quotation' });
        }
    }

    QuotationPaymentTerm.init(
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            quotationId: { type: DataTypes.INTEGER, allowNull: false },
            milestoneName: { type: DataTypes.STRING(255), allowNull: false },
            percent: { type: DataTypes.DECIMAL(5, 2), allowNull: false },
            amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
            sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        },
        {
            sequelize,
            modelName: 'QuotationPaymentTerm',
            tableName: 'quotation_payment_terms',
            timestamps: true,
            indexes: [{ fields: ['quotationId', 'sortOrder'], name: 'idx_quotation_payment_terms_quotation' }],
        }
    );

    return QuotationPaymentTerm;
};
