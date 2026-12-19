const { Model, DataTypes } = require('sequelize');

// Term & condition line of a direct quotation.
module.exports = (sequelize) => {
    class DirectQuotationTerm extends Model {
        static associate(models) {
            DirectQuotationTerm.belongsTo(models.DirectQuotation, { foreignKey: 'quotationId', as: 'quotation' });
        }
    }

    DirectQuotationTerm.init(
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            quotationId: { type: DataTypes.INTEGER, allowNull: false },
            termNo: { type: DataTypes.INTEGER, allowNull: false },
            termText: { type: DataTypes.TEXT, allowNull: false },
        },
        {
            sequelize,
            modelName: 'DirectQuotationTerm',
            tableName: 'direct_quotation_terms',
            timestamps: true,
            indexes: [{ fields: ['quotationId'], name: 'idx_direct_quotation_terms_quotation' }],
        }
    );

    return DirectQuotationTerm;
};
