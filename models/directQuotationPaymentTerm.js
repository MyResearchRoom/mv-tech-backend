const { Model, DataTypes } = require('sequelize');

// Payment milestone of a direct quotation (% of grandTotal; the percentages total 100).
module.exports = (sequelize) => {
    class DirectQuotationPaymentTerm extends Model {
        static associate(models) {
            DirectQuotationPaymentTerm.belongsTo(models.DirectQuotation, { foreignKey: 'quotationId', as: 'quotation' });
        }
    }

    DirectQuotationPaymentTerm.init(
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
            modelName: 'DirectQuotationPaymentTerm',
            tableName: 'direct_quotation_payment_terms',
            timestamps: true,
            indexes: [{ fields: ['quotationId'], name: 'idx_direct_quotation_payment_terms_quotation' }],
        }
    );

    return DirectQuotationPaymentTerm;
};
