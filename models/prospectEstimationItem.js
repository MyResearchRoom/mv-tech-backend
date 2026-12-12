const { Model, DataTypes } = require('sequelize');

const LINE_TYPES = ['ITEM', 'OTHER_CHARGE'];

// ITEM: one row per master list item of the estimation. quantity = sum of all its room
//       quantities (kept in sync by the service). The user sets unitPrice; GST comes from master_list.
// OTHER_CHARGE: installation, transport ... entered by the user.
// taxableAmount = quantity x unitPrice, gstAmount = taxableAmount x gstRate / 100,
// labourInstallationAmount = quantity x labourInstallationCharge (ITEM rows only),
// labourInstallationGstAmount = labourInstallationAmount x labourInstallationGstPercent / 100,
// totalPrice = taxableAmount + gstAmount + labourInstallationAmount + labourInstallationGstAmount
// (all calculated by the service).
module.exports = (sequelize) => {
    class ProspectEstimationItem extends Model {
        static associate(models) {
            ProspectEstimationItem.belongsTo(models.ProspectEstimation, { foreignKey: 'estimationId', as: 'estimation' });
            ProspectEstimationItem.belongsTo(models.MasterList, { foreignKey: 'masterListId', as: 'masterListItem' });
        }
    }

    ProspectEstimationItem.init(
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            estimationId: { type: DataTypes.INTEGER, allowNull: false },
            lineType: { type: DataTypes.ENUM(...LINE_TYPES), allowNull: false },
            masterListId: { type: DataTypes.INTEGER, allowNull: true },

            itemCode: { type: DataTypes.STRING(50), allowNull: true },
            name: { type: DataTypes.STRING(255), allowNull: false },
            brand: { type: DataTypes.STRING(150), allowNull: true },
            modelNumber: { type: DataTypes.STRING(100), allowNull: true },
            hsnCode: { type: DataTypes.STRING(20), allowNull: true },
            unit: { type: DataTypes.STRING(50), allowNull: true },

            quantity: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
            unitPrice: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
            gstRate: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
            taxableAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
            gstAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
            // labour & installation: one charge per unit, with its own GST %
            labourInstallationCharge: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
            labourInstallationAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
            labourInstallationGstPercent: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
            labourInstallationGstAmount: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
            totalPrice: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },

            remarks: { type: DataTypes.STRING(255), allowNull: true }
        },
        {
            sequelize,
            modelName: 'ProspectEstimationItem',
            tableName: 'prospect_estimation_items',
            timestamps: true,
            indexes: [
                { unique: true, fields: ['estimationId', 'masterListId'], name: 'uq_estimation_items_master_list' },
                { fields: ['masterListId'] }
            ]
        }
    );

    ProspectEstimationItem.LINE_TYPES = LINE_TYPES;

    return ProspectEstimationItem;
};
