const { Model, DataTypes } = require('sequelize');

// Which sidebar screens each employee can open (table: user_module_access).
module.exports = (sequelize) => {
    class UserModuleAccess extends Model {
        static associate(models) {
            UserModuleAccess.belongsTo(models.User, {
                foreignKey: 'userId',
                as: 'employee',
            });

            UserModuleAccess.belongsTo(models.Module, {
                foreignKey: 'moduleId',
                as: 'module',
            });

            UserModuleAccess.belongsTo(models.User, {
                foreignKey: 'assignedBy',
                as: 'assigner',
            });
        }
    }

    UserModuleAccess.init(
        {
            id: {
                type: DataTypes.INTEGER,
                primaryKey: true,
                autoIncrement: true,
                allowNull: false,
            },
            userId: {
                type: DataTypes.INTEGER,
                allowNull: false,
                references: { model: 'users', key: 'id' },
            },
            moduleId: {
                type: DataTypes.INTEGER,
                allowNull: false,
                references: { model: 'modules', key: 'id' },
            },
            assignedBy: {
                type: DataTypes.INTEGER,
                allowNull: true,
                references: { model: 'users', key: 'id' },
            },
        },
        {
            sequelize,
            modelName: 'UserModuleAccess',
            tableName: 'user_module_access',
            timestamps: true,
            indexes: [
                {
                    unique: true,
                    fields: ['userId', 'moduleId'],
                    name: 'uq_user_module_access_user_module',
                },
            ],
        }
    );

    return UserModuleAccess;
};
