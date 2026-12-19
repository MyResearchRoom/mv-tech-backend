const { Model, DataTypes } = require('sequelize');

const LINE_TYPES = ['ITEM', 'OTHER_CHARGE'];

// Line of a direct quotation. ITEM: Item Master product (name, HSN, unit, GST % copied);
// OTHER_CHARGE: typed in (transport, testing ...). Amounts are calculated by the controller.
module.exports = (sequelize) => {
    class DirectQuotationItem extends Model {
        static associate(models) {
            DirectQuotationItem.belongsTo(models.DirectQuotation, { foreignKey: 'quotationId', as: 'quotation' });
            DirectQuotationItem.belongsTo(models.MasterList, { foreignKey: 'masterListId', as: 'masterItem' });
        }
    }

    // a new object per field: Sequelize writes the column name onto it, so a shared object maps every field to one column
    const money = () => ({ type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });

    DirectQuotationItem.init(
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            quotationId: { type: DataTypes.INTEGER, allowNull: false },
            lineType: { type: DataTypes.ENUM(...LINE_TYPES), allowNull: false, defaultValue: 'ITEM' },
            masterListId: { type: DataTypes.INTEGER, allowNull: true },
            itemCode: { type: DataTypes.STRING(50), allowNull: true },
            name: { type: DataTypes.STRING(255), allowNull: false },
            brand: { type: DataTypes.STRING(150), allowNull: true },
            modelNumber: { type: DataTypes.STRING(150), allowNull: true },
            hsnCode: { type: DataTypes.STRING(20), allowNull: true },
            unit: { type: DataTypes.STRING(50), allowNull: true },
            quantity: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
            unitPrice: money(),
            gstRate: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
            taxableAmount: money(),
            cgstAmount: money(),
            sgstAmount: money(),
            igstAmount: money(),
            gstAmount: money(),
            totalPrice: money(),
            sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        },
        {
            sequelize,
            modelName: 'DirectQuotationItem',
            tableName: 'direct_quotation_items',
            timestamps: true,
            indexes: [{ fields: ['quotationId'], name: 'idx_direct_quotation_items_quotation' }],
        }
    );

    DirectQuotationItem.LINE_TYPES = LINE_TYPES;
    return DirectQuotationItem;
};
