const { Model, DataTypes } = require('sequelize');

const SCOPE_TYPES = ['INCLUSION', 'EXCLUSION'];

// Scope inclusion / exclusion of a quotation (option from master_dropdown_values, name copied).
module.exports = (sequelize) => {
    class QuotationScope extends Model {
        static associate(models) {
            QuotationScope.belongsTo(models.Quotation, { foreignKey: 'quotationId', as: 'quotation' });
            QuotationScope.belongsTo(models.MasterDropdownValue, { foreignKey: 'masterDropdownId', as: 'option' });
        }
    }

    QuotationScope.init(
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            quotationId: { type: DataTypes.INTEGER, allowNull: false },
            scopeType: { type: DataTypes.ENUM(...SCOPE_TYPES), allowNull: false },
            masterDropdownId: { type: DataTypes.INTEGER, allowNull: true },
            name: { type: DataTypes.STRING(255), allowNull: false },
            sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        },
        {
            sequelize,
            modelName: 'QuotationScope',
            tableName: 'quotation_scopes',
            timestamps: true,
            indexes: [
                {
                    unique: true,
                    fields: ['quotationId', 'scopeType', 'masterDropdownId'],
                    name: 'uq_quotation_scopes_option',
                },
            ],
        }
    );

    QuotationScope.SCOPE_TYPES = SCOPE_TYPES;

    return QuotationScope;
};
