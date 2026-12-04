const { Model, DataTypes } = require('sequelize');

module.exports = (sequelize) => {
    class ProspectUnitLevel extends Model {
        static associate(models) {
            ProspectUnitLevel.belongsTo(models.ProspectUnit, {
                foreignKey: 'unitId', as: 'unit'
            });

            ProspectUnitLevel.belongsTo(models.ProspectTowerFloor, {
                foreignKey: 'floorId', as: 'floor'
            });
        }
    }

    ProspectUnitLevel.init(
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
            floorId: {
                type: DataTypes.INTEGER,
                allowNull: false
            },
            // 1 = entry (lower) level, 2 = upper level ...
            levelNo: {
                type: DataTypes.TINYINT.UNSIGNED,
                allowNull: false
            },
            carpetArea: {
                type: DataTypes.DECIMAL(10, 2),
                allowNull: true
            }
        },
        {
            sequelize,
            modelName: 'ProspectUnitLevel',
            tableName: 'prospect_unit_levels',
            timestamps: true,
            indexes: [
                { unique: true, fields: ['unitId', 'levelNo'], name: 'uq_prospect_unit_levels_unit_level' },
                { unique: true, fields: ['unitId', 'floorId'], name: 'uq_prospect_unit_levels_unit_floor' },
                { fields: ['floorId'], name: 'idx_prospect_unit_levels_floor' }
            ]
        }
    );

    return ProspectUnitLevel;
};
