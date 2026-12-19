const { Model, DataTypes } = require('sequelize');

// One row per physical room of a flat ("Bedroom 1", "Study", "Kitchen" ...)
module.exports = (sequelize) => {
    class ProspectUnitRoom extends Model {
        static associate(models) {
            ProspectUnitRoom.belongsTo(models.ProspectUnit, {
                foreignKey: 'unitId', as: 'unit'
            });

            // master_dropdown_values row with typeCode ROOM_TYPE
            ProspectUnitRoom.belongsTo(models.MasterDropdownValue, {
                foreignKey: 'roomTypeId', as: 'roomType'
            });
        }
    }

    ProspectUnitRoom.init(
        {
            id: {
                type: DataTypes.INTEGER,
                primaryKey: true,
                autoIncrement: true,
                allowNull: false
            },
            unitId: {
                type: DataTypes.INTEGER,
                allowNull: false
            },
            roomTypeId: {
                type: DataTypes.INTEGER,
                allowNull: false
            },
            name: {
                type: DataTypes.STRING(100),
                allowNull: false
            },
            // floor of a duplex / triplex the room is on (1 for normal flats)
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
            modelName: 'ProspectUnitRoom',
            tableName: 'prospect_unit_rooms',
            timestamps: true,
            indexes: [
                { fields: ['unitId'], name: 'idx_prospect_unit_rooms_unit' },
                { fields: ['roomTypeId'], name: 'idx_prospect_unit_rooms_room_type' }
            ]
        }
    );

    return ProspectUnitRoom;
};
