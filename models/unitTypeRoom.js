const { Model, DataTypes } = require('sequelize');

// Default room layout of a unit type. Copied into prospect_unit_rooms when a flat is created.
module.exports = (sequelize) => {
    class UnitTypeRoom extends Model {
        static associate(models) {
            UnitTypeRoom.belongsTo(models.UnitType, {
                foreignKey: 'unitTypeId', as: 'unitType'
            });

            // master_dropdown_values row with typeCode ROOM_TYPE
            UnitTypeRoom.belongsTo(models.MasterDropdownValue, {
                foreignKey: 'roomTypeId', as: 'roomType'
            });
        }
    }

    UnitTypeRoom.init(
        {
            id: {
                type: DataTypes.INTEGER,
                primaryKey: true,
                autoIncrement: true,
                allowNull: false
            },
            unitTypeId: {
                type: DataTypes.INTEGER,
                allowNull: false
            },
            roomTypeId: {
                type: DataTypes.INTEGER,
                allowNull: false
            },
            roomCount: {
                type: DataTypes.TINYINT.UNSIGNED,
                allowNull: false,
                defaultValue: 1
            },
            // floor of a duplex / triplex the rooms are on (1 for normal flats)
            levelNo: {
                type: DataTypes.TINYINT.UNSIGNED,
                allowNull: false,
                defaultValue: 1
            },
            sortOrder: {
                type: DataTypes.SMALLINT.UNSIGNED,
                allowNull: false,
                defaultValue: 0
            }
        },
        {
            sequelize,
            modelName: 'UnitTypeRoom',
            tableName: 'unit_type_rooms',
            timestamps: true,
            indexes: [
                { unique: true, fields: ['unitTypeId', 'roomTypeId', 'levelNo'], name: 'uq_unit_type_rooms_type_room_level' }
            ]
        }
    );

    return UnitTypeRoom;
};
