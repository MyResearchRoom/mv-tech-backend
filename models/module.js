const { Model, DataTypes } = require('sequelize');

// A sidebar screen that can be assigned to employees (table: modules).
module.exports = (sequelize) => {
    class Module extends Model {
        static associate(models) {
            Module.belongsToMany(models.User, {
                through: models.UserModuleAccess,
                foreignKey: 'moduleId',
                otherKey: 'userId',
                as: 'users',
            });

            Module.hasMany(models.UserModuleAccess, {
                foreignKey: 'moduleId',
                as: 'accessRows',
            });
        }
    }

    Module.init(
        {
            id: {
                type: DataTypes.INTEGER,
                primaryKey: true,
                autoIncrement: true,
                allowNull: false,
            },
            // same as the sidebar key in the frontend, e.g. "prospects"
            key: {
                type: DataTypes.STRING(50),
                allowNull: false,
                unique: true,
            },
            name: {
                type: DataTypes.STRING(100),
                allowNull: false,
            },
            path: {
                type: DataTypes.STRING(150),
                allowNull: true,
            },
            sortOrder: {
                type: DataTypes.INTEGER,
                allowNull: false,
                defaultValue: 0,
            },
            // false = every logged-in user always has it (e.g. Dashboard)
            isAssignable: {
                type: DataTypes.BOOLEAN,
                allowNull: false,
                defaultValue: true,
            },
            active: {
                type: DataTypes.BOOLEAN,
                allowNull: false,
                defaultValue: true,
            },
        },
        {
            sequelize,
            modelName: 'Module',
            tableName: 'modules',
            timestamps: true,
        }
    );

    return Module;
};
