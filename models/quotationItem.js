const { Model, DataTypes } = require('sequelize');

const LINE_TYPES = ['ITEM', 'OTHER_CHARGE'];

const money = () => ({ type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });


module.exports = (sequelize) => {
    class QuotationItem extends Model {
        static associate(models) {
            QuotationItem.belongsTo(models.Quotation, { foreignKey: 'quotationId', as: 'quotation' });
        }
    }

    QuotationItem.init(
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            quotationId: { type: DataTypes.INTEGER, allowNull: false },
            estimationItemId: { type: DataTypes.INTEGER, allowNull: true },
            lineType: { type: DataTypes.ENUM(...LINE_TYPES), allowNull: false },
            masterListId: { type: DataTypes.INTEGER, allowNull: true },

            itemCode: { type: DataTypes.STRING(50), allowNull: true },
            name: { type: DataTypes.STRING(255), allowNull: false },
            brand: { type: DataTypes.STRING(150), allowNull: true },
            modelNumber: { type: DataTypes.STRING(100), allowNull: true },
            hsnCode: { type: DataTypes.STRING(20), allowNull: true },
            unit: { type: DataTypes.STRING(50), allowNull: true },

            quantity: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
            unitPrice: money(),
            gstRate: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
            taxableAmount: money(),
            gstAmount: money(),
            labourInstallationCharge: money(),
            labourInstallationAmount: money(),
            // GST % on labour & installation (copied from the estimation item)
            labourInstallationGstPercent: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
            labourInstallationGstAmount: money(),
            totalPrice: money(),

            sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        },
        {
            sequelize,
            modelName: 'QuotationItem',
            tableName: 'quotation_items',
            timestamps: true,
            indexes: [{ fields: ['quotationId', 'sortOrder'], name: 'idx_quotation_items_quotation' }],
        }
    );

    QuotationItem.LINE_TYPES = LINE_TYPES;

    return QuotationItem;
};
