const { Model, DataTypes } = require('sequelize');

const UNIT_STATUSES = ['PLANNED', 'ACTIVE', 'MERGED', 'CANCELLED'];

module.exports = (sequelize) => {
    class ProspectUnit extends Model {
        static associate(models) {
            ProspectUnit.belongsTo(models.ProspectTower, {
                foreignKey: 'towerId', as: 'tower'
            });

            // entry floor (a duplex is stored on its lower floor)
            ProspectUnit.belongsTo(models.ProspectTowerFloor, {
                foreignKey: 'floorId', as: 'floor'
            });

            ProspectUnit.belongsTo(models.UnitType, {
                foreignKey: 'unitTypeId', as: 'unitType'
            });

            ProspectUnit.hasMany(models.ProspectUnitLevel, {
                foreignKey: 'unitId', as: 'levels', onDelete: 'CASCADE'
            });

            // Bedroom 1, Bedroom 2, Study, Hall, Kitchen ...
            ProspectUnit.hasMany(models.ProspectUnitRoom, {
                foreignKey: 'unitId', as: 'rooms', onDelete: 'CASCADE'
            });

            // Jodi history: original flats point to the combined unit
            ProspectUnit.belongsTo(models.ProspectUnit, {
                foreignKey: 'mergedIntoUnitId', as: 'mergedInto'
            });
            ProspectUnit.hasMany(models.ProspectUnit, {
                foreignKey: 'mergedIntoUnitId', as: 'mergedFrom'
            });
        }
    }

    ProspectUnit.init(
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
            floorId: {
                type: DataTypes.INTEGER,
                allowNull: false
            },
            unitTypeId: {
                type: DataTypes.INTEGER,
                allowNull: false
            },
            unitNo: {
                type: DataTypes.STRING(20),
                allowNull: false
            },
            // place on the floor, counted from the left
            positionNo: {
                type: DataTypes.SMALLINT.UNSIGNED,
                allowNull: false,
                defaultValue: 1
            },
            // 1 normally, 2 for a Jodi
            positionSpan: {
                type: DataTypes.TINYINT.UNSIGNED,
                allowNull: false,
                defaultValue: 1
            },
            status: {
                type: DataTypes.ENUM(...UNIT_STATUSES),
                allowNull: false,
                defaultValue: 'PLANNED'
            },
            mergedIntoUnitId: {
                type: DataTypes.INTEGER,
                allowNull: true
            },
            meta: {
                type: DataTypes.JSON,
                allowNull: true
            }
        },
        {
            sequelize,
            modelName: 'ProspectUnit',
            tableName: 'prospect_units',
            timestamps: true,
            indexes: [
                { unique: true, fields: ['towerId', 'unitNo'], name: 'uq_prospect_units_tower_unit_no' },
                { fields: ['floorId', 'positionNo'], name: 'idx_prospect_units_floor_position' },
                { fields: ['unitTypeId'], name: 'idx_prospect_units_unit_type' }
            ]
        }
    );

    ProspectUnit.STATUSES = UNIT_STATUSES;

    return ProspectUnit;
};
