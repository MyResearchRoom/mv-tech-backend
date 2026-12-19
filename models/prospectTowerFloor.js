const { Model, DataTypes } = require('sequelize');

// Default (system) FLOOR_TYPE master values. Users can add more in master_dropdown_values.
const FLOOR_TYPES = [
    'BASEMENT', 'PODIUM', 'GROUND', 'TYPICAL', 'REFUGE', 'TERRACE', 'SERVICE',
    'COMMERCIAL', 'MEZZANINE', 'PARKING', 'AMENITY'
];
const FLOOR_ENTRY_MODES = ['QUICK', 'DETAILED'];
// Place of the floor in the tower, bottom to top:
//   BASEMENT (B1, B2 ...), GROUND (G), LOWER (podium, stilt ... from LOWER_FLOOR_TYPE),
//   UPPER (1, 2, R5 ... from FLOOR_TYPE)
const FLOOR_ZONES = ['BASEMENT', 'GROUND', 'LOWER', 'UPPER'];

module.exports = (sequelize) => {
    class ProspectTowerFloor extends Model {
        static associate(models) {
            ProspectTowerFloor.belongsTo(models.ProspectTower, {
                foreignKey: 'towerId', as: 'tower'
            });

            // units whose entry floor is this floor
            ProspectTowerFloor.hasMany(models.ProspectUnit, {
                foreignKey: 'floorId', as: 'units', onDelete: 'CASCADE'
            });

            // levels of multi-floor units that sit on this floor (e.g. duplex upper level)
            ProspectTowerFloor.hasMany(models.ProspectUnitLevel, {
                foreignKey: 'floorId', as: 'unitLevels', onDelete: 'CASCADE'
            });

            ProspectTowerFloor.belongsTo(models.ProspectTowerFloor, {
                foreignKey: 'copiedFromFloorId', as: 'copiedFrom'
            });

            ProspectTowerFloor.belongsTo(models.MasterDropdownValue, {
                foreignKey: 'floorTypeId', as: 'floorTypeMaster'
            });
        }
    }

    ProspectTowerFloor.init(
        {
            id: {
                type: DataTypes.INTEGER,
                primaryKey: true,
                autoIncrement: true,
                allowNull: false
            },
            towerId: {
                type: DataTypes.INTEGER,
                allowNull: false
            },

            floorNo: {
                type: DataTypes.INTEGER,
                allowNull: false
            },

            // copy of the FLOOR_TYPE master name, filled from floorTypeId
            floorType: {
                type: DataTypes.STRING(150),
                allowNull: false,
                defaultValue: 'TYPICAL'
            },

            // points to master_dropdown_values: typeCode LOWER_FLOOR_TYPE for LOWER floors,
            // FLOOR_TYPE for every other floor
            floorTypeId: {
                type: DataTypes.INTEGER,
                allowNull: false
            },

            floorZone: {
                type: DataTypes.ENUM(...FLOOR_ZONES),
                allowNull: false,
                defaultValue: 'UPPER'
            },

            floorLabel: {
                type: DataTypes.STRING(20),
                allowNull: false
            },

            // QUICK = entered as type + count, DETAILED = entered flat-wise
            entryMode: {
                type: DataTypes.ENUM(...FLOOR_ENTRY_MODES),
                allowNull: false,
                defaultValue: 'QUICK'
            },

            copiedFromFloorId: {
                type: DataTypes.INTEGER,
                allowNull: true
            },

            remarks: {
                type: DataTypes.STRING(255),
                allowNull: true
            }
        },
        {
            sequelize,
            modelName: "ProspectTowerFloor",
            tableName: "prospect_tower_floors",
            timestamps: true,
            indexes: [
                { unique: true, fields: ['towerId', 'floorLabel'] },
                { fields: ['towerId', 'floorNo'] }
            ]
        }
    );

    ProspectTowerFloor.FLOOR_TYPES = FLOOR_TYPES;
    ProspectTowerFloor.ENTRY_MODES = FLOOR_ENTRY_MODES;
    ProspectTowerFloor.ZONES = FLOOR_ZONES;

    return ProspectTowerFloor;
};
