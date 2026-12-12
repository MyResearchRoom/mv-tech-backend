const { Model, DataTypes } = require('sequelize');
const { MASTER_TYPE_CODES } = require('../utils/constants');

module.exports = (sequelize) => {
    class MasterDropdownValue extends Model {
        static associate(models) {
            MasterDropdownValue.belongsTo(models.User, {
                foreignKey: 'createdBy', as: 'creator', constraints: false
            });
        }
    }

    MasterDropdownValue.init(
        {
            id: {
                type: DataTypes.INTEGER,
                primaryKey: true,
                autoIncrement: true,
                allowNull: false
            },
            typeCode: {
                type: DataTypes.STRING(50),
                allowNull: false,
                validate: {
                    isIn: {
                        args: [Object.values(MASTER_TYPE_CODES)],
                        msg: 'Invalid typeCode'
                    }
                }
            },
            name: {
                type: DataTypes.STRING(150),
                allowNull: false
            },
            description: {
                type: DataTypes.STRING(255),
                allowNull: true
            },
            // used by code logic (e.g. FLOOR_TYPE BASEMENT): can't be renamed or deleted
            isSystem: {
                type: DataTypes.BOOLEAN,
                allowNull: false,
                defaultValue: false
            },
            //point to user table; 0 = user deleted
            createdBy: {
                type: DataTypes.INTEGER,
                allowNull: false,
                defaultValue: 0
            }
        },
        {
            sequelize,
            modelName: 'MasterDropdownValue',
            tableName: 'master_dropdown_values',
            timestamps: true,
            indexes: [
                { unique: true, fields: ['typeCode', 'name'], name: 'uq_master_dropdown_type_name' }
            ]
        }
    );

    return MasterDropdownValue;
};
