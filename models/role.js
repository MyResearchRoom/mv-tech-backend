const { Model, DataTypes } = require('sequelize');

module.exports = (sequelize) => {
    class Role extends Model {
        static associate(models) {
            Role.hasMany(models.User, {
                foreignKey: 'roleId',
                as: 'users',
            });
        }
    }

    Role.init(
        {
            id: {
                type: DataTypes.INTEGER,
                primaryKey: true,
                autoIncrement: true,
                allowNull: false
            },
            name: {
                type: DataTypes.STRING(50),
                allowNull: false,
                unique: true,
            },
        },
        {
            sequelize,
            modelName: "Role",
            tableName: "roles",
            timestamps: true
        }
    );

    return Role;
}