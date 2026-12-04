const { Model, DataTypes } = require('sequelize');

const UNIT_CATEGORIES = ['RESIDENTIAL', 'COMMERCIAL', 'AMENITY', 'PARKING', 'OTHER'];
const UNIT_LAYOUT_KINDS = ['SIMPLE', 'MULTI_LEVEL', 'COMBINED'];

module.exports = (sequelize) => {
    class UnitType extends Model {
        static associate(models) {
            // NULL prospectProjectId = global type
            UnitType.belongsTo(models.ProspectProject, {
                foreignKey: 'prospectProjectId', as: 'prospectProject'
            });

            UnitType.hasMany(models.ProspectUnit, {
                foreignKey: 'unitTypeId', as: 'units'
            });

            // default room layout, copied to each new flat of this type
            UnitType.hasMany(models.UnitTypeRoom, {
                foreignKey: 'unitTypeId', as: 'rooms', onDelete: 'CASCADE'
            });
        }
    }

    UnitType.init(
        {
            id: {
                type: DataTypes.INTEGER,
                primaryKey: true,
                autoIncrement: true,
                allowNull: false
            },
            prospectProjectId: {
                type: DataTypes.INTEGER,
                allowNull: true
            },
            code: {
                type: DataTypes.STRING(30),
                allowNull: false
            },
            name: {
                type: DataTypes.STRING(100),
                allowNull: false
            },
            category: {
                type: DataTypes.ENUM(...UNIT_CATEGORIES),
                allowNull: false,
                defaultValue: 'RESIDENTIAL'
            },
            // SIMPLE | MULTI_LEVEL (duplex, shop + mezzanine) | COMBINED (Jodi)
            layoutKind: {
                type: DataTypes.ENUM(...UNIT_LAYOUT_KINDS),
                allowNull: false,
                defaultValue: 'SIMPLE'
            },
            // number of floors a MULTI_LEVEL unit spans
            levels: {
                type: DataTypes.TINYINT.UNSIGNED,
                allowNull: false,
                defaultValue: 1
            },
            // number of positions a COMBINED unit occupies
            combinesCount: {
                type: DataTypes.TINYINT.UNSIGNED,
                allowNull: false,
                defaultValue: 1
            },
            // lobby, corridor, clubhouse ... (set from code / name, see utils/commonArea.js):
            // gets a "Common Area" room by default and units numbered COMMON-1, COMMON-2 ...
            isCommonArea: {
                type: DataTypes.BOOLEAN,
                allowNull: false,
                defaultValue: false
            }
        },
        {
            sequelize,
            modelName: 'UnitType',
            tableName: 'unit_types',
            timestamps: true,
            indexes: [
                { unique: true, fields: ['prospectProjectId', 'code'], name: 'uq_unit_types_project_code' }
            ]
        }
    );

    UnitType.CATEGORIES = UNIT_CATEGORIES;
    UnitType.LAYOUT_KINDS = UNIT_LAYOUT_KINDS;

    return UnitType;
};
