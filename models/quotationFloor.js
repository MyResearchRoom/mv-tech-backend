const { Model, DataTypes } = require('sequelize');

// A floor of the tower one quotation revision covers. A quotation with no rows (made before
// floor selection existed) covers every floor of its tower.
// floorLabel is a copy, so old revisions still read correctly after the tower layout changes
// (floorId becomes NULL if the floor is deleted).
module.exports = (sequelize) => {
    class QuotationFloor extends Model {
        static associate(models) {
            QuotationFloor.belongsTo(models.Quotation, { foreignKey: 'quotationId', as: 'quotation' });
            QuotationFloor.belongsTo(models.ProspectTowerFloor, { foreignKey: 'floorId', as: 'floor' });
        }
    }

    QuotationFloor.init(
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            quotationId: { type: DataTypes.INTEGER, allowNull: false },
            floorId: { type: DataTypes.INTEGER, allowNull: true },
            floorLabel: { type: DataTypes.STRING(20), allowNull: false },
            sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        },
        {
            sequelize,
            modelName: 'QuotationFloor',
            tableName: 'quotation_floors',
            timestamps: true,
            indexes: [
                { unique: true, fields: ['quotationId', 'floorId'], name: 'uq_quotation_floors_quotation_floor' },
                { fields: ['floorId'], name: 'idx_quotation_floors_floor' },
            ],
        }
    );

    return QuotationFloor;
};
