const { Model, DataTypes } = require('sequelize');

const SCOPE_TYPES = ['INCLUSION', 'EXCLUSION'];

// Scope inclusion / exclusion of a direct quotation (master_dropdown_values option, name copied).
module.exports = (sequelize) => {
    class DirectQuotationScope extends Model {
        static associate(models) {
            DirectQuotationScope.belongsTo(models.DirectQuotation, { foreignKey: 'quotationId', as: 'quotation' });
            DirectQuotationScope.belongsTo(models.MasterDropdownValue, { foreignKey: 'masterDropdownId', as: 'option' });
        }
    }

    DirectQuotationScope.init(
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
            modelName: 'DirectQuotationScope',
            tableName: 'direct_quotation_scopes',
            timestamps: true,
            indexes: [{ fields: ['quotationId'], name: 'idx_direct_quotation_scopes_quotation' }],
        }
    );

    return DirectQuotationScope;
};
