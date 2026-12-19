const { Model, DataTypes } = require('sequelize');

module.exports = (sequelize) => {
    class ActivityLog extends Model {
        static associate(models) {
            ActivityLog.belongsTo(models.User, { foreignKey: "performedBy", as: "performer" });
        }
    }

    ActivityLog.init(
        {
            id: {
                type: DataTypes.BIGINT,
                primaryKey: true,
                autoIncrement: true,
                allowNull: false
            },
            entityType: {
                type: DataTypes.ENUM("prospect", "client", "project"),
                allowNull: false
            },
            entityId: {
                type: DataTypes.INTEGER,
                allowNull: false
            },
            action: {
                type: DataTypes.STRING(50),         // ACTIVITY_ACTIONS (utils/constants.js)
                allowNull: false
            },
            details: {
                type: DataTypes.STRING(500),
                allowNull: true
            },
            performedBy: {
                type: DataTypes.INTEGER,            // users.id; null for older rows / system actions
                allowNull: true
            },
            metadata: {
                type: DataTypes.JSON,               // related ids / codes, e.g. { quotationId, quotationCode, towerId }
                allowNull: true
            },
        },
        {
            sequelize,
            modelName: "ActivityLog",
            tableName: "activity_log",
            timestamps: true,
            updatedAt: false,
            indexes: [
                { fields: ['entityType', 'entityId'] },
                { name: 'activity_log_entity_created_at', fields: ['entityType', 'entityId', 'createdAt'] }
            ]
        }
    );

    return ActivityLog;
};
