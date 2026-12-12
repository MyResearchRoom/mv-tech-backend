const { Model, DataTypes } = require('sequelize');

// Numbered term & condition of a quotation.
module.exports = (sequelize) => {
    class QuotationTerm extends Model {
        static associate(models) {
            QuotationTerm.belongsTo(models.Quotation, { foreignKey: 'quotationId', as: 'quotation' });
        }
    }

    QuotationTerm.init(
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            quotationId: { type: DataTypes.INTEGER, allowNull: false },
            termNo: { type: DataTypes.INTEGER, allowNull: false },
            termText: { type: DataTypes.TEXT, allowNull: false },
        },
        {
            sequelize,
            modelName: 'QuotationTerm',
            tableName: 'quotation_terms',
            timestamps: true,
            indexes: [{ fields: ['quotationId', 'termNo'], name: 'idx_quotation_terms_quotation' }],
        }
    );

    return QuotationTerm;
};
