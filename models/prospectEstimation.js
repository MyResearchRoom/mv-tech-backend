const { Model, DataTypes } = require('sequelize');

const ESTIMATION_STATUSES = ['DRAFT', 'SENT', 'APPROVED', 'REJECTED', 'SUPERSEDED'];

module.exports = (sequelize) => {
    class ProspectEstimation extends Model {
        static associate(models) {
            ProspectEstimation.belongsTo(models.Prospect, { foreignKey: 'prospectId', as: 'prospect' });
            ProspectEstimation.belongsTo(models.ProspectProject, { foreignKey: 'prospectProjectId', as: 'prospectProject' });
            ProspectEstimation.belongsTo(models.ProspectTower, { foreignKey: 'towerId', as: 'tower' });

            ProspectEstimation.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
            ProspectEstimation.belongsTo(models.User, { foreignKey: 'sentBy', as: 'sender' });
            ProspectEstimation.belongsTo(models.User, { foreignKey: 'approvedBy', as: 'approver' });
            ProspectEstimation.belongsTo(models.User, { foreignKey: 'rejectedBy', as: 'rejecter' });

            // V2 points to V1, V3 to V2 ...
            ProspectEstimation.belongsTo(ProspectEstimation, {
                foreignKey: 'copiedFromEstimationId', as: 'previousVersion'
            });

            ProspectEstimation.hasMany(models.ProspectEstimationItem, {
                foreignKey: 'estimationId', as: 'items', onDelete: 'CASCADE'
            });
            ProspectEstimation.hasMany(models.ProspectEstimationRoomItem, {
                foreignKey: 'estimationId', as: 'roomItems', onDelete: 'CASCADE'
            });
        }
    }

    ProspectEstimation.init(
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            prospectId: { type: DataTypes.INTEGER, allowNull: false },
            prospectProjectId: { type: DataTypes.INTEGER, allowNull: false },
            towerId: { type: DataTypes.INTEGER, allowNull: false },

            // EST-P<projectId>-T<towerId>-V<version>
            estimationCode: { type: DataTypes.STRING(50), allowNull: false, unique: true },
            version: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },

            status: {
                type: DataTypes.ENUM(...ESTIMATION_STATUSES),
                allowNull: false,
                defaultValue: 'DRAFT'
            },
            copiedFromEstimationId: { type: DataTypes.INTEGER, allowNull: true },


            subTotal: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },

            gstTotal: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },

            labourTotal: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },

            grandTotal: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },

            sentAt: { type: DataTypes.DATE, allowNull: true },
            sentBy: { type: DataTypes.INTEGER, allowNull: true },
            approvedAt: { type: DataTypes.DATE, allowNull: true },
            approvedBy: { type: DataTypes.INTEGER, allowNull: true },
            rejectedAt: { type: DataTypes.DATE, allowNull: true },
            rejectedBy: { type: DataTypes.INTEGER, allowNull: true },
            rejectedReason: { type: DataTypes.STRING(500), allowNull: true },
            remarks: { type: DataTypes.TEXT, allowNull: true },
            createdBy: { type: DataTypes.INTEGER, allowNull: true }
        },
        {
            sequelize,
            modelName: 'ProspectEstimation',
            tableName: 'prospect_estimations',
            timestamps: true,
            indexes: [
                { unique: true, fields: ['towerId', 'version'], name: 'uq_prospect_estimations_tower_version' },
                { fields: ['prospectId'] },
                { fields: ['prospectProjectId'] },
                { fields: ['status'] }
            ]
        }
    );

    ProspectEstimation.STATUSES = ESTIMATION_STATUSES;

    return ProspectEstimation;
};
