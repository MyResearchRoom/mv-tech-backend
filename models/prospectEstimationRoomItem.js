const { Model, DataTypes } = require('sequelize');

const SCOPES = ['ROOM', 'FLOOR'];

// Quantity of a master list item in one room, or on one floor, of an estimation (no price).
//   ROOM:  item in a flat's room          -> floorId, unitId, roomId set
//   FLOOR: item on a floor without rooms  -> floorId set, unitId / roomId NULL
//          (basement, podium, ground, ... e.g. extinguishers in a parking basement)
// floorLabel / unitNo / roomName are copies, so old versions still read correctly
// after the tower layout changes (the ids are set to NULL if the room / floor is deleted).
module.exports = (sequelize) => {
    class ProspectEstimationRoomItem extends Model {
        static associate(models) {
            ProspectEstimationRoomItem.belongsTo(models.ProspectEstimation, { foreignKey: 'estimationId', as: 'estimation' });
            ProspectEstimationRoomItem.belongsTo(models.MasterList, { foreignKey: 'masterListId', as: 'masterListItem' });
            ProspectEstimationRoomItem.belongsTo(models.ProspectTowerFloor, { foreignKey: 'floorId', as: 'floor' });
            ProspectEstimationRoomItem.belongsTo(models.ProspectUnit, { foreignKey: 'unitId', as: 'unit' });
            ProspectEstimationRoomItem.belongsTo(models.ProspectUnitRoom, { foreignKey: 'roomId', as: 'room' });
        }
    }

    ProspectEstimationRoomItem.init(
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            estimationId: { type: DataTypes.INTEGER, allowNull: false },
            masterListId: { type: DataTypes.INTEGER, allowNull: false },
            scope: { type: DataTypes.ENUM(...SCOPES), allowNull: false, defaultValue: 'ROOM' },

            floorId: { type: DataTypes.INTEGER, allowNull: true },
            unitId: { type: DataTypes.INTEGER, allowNull: true },
            roomId: { type: DataTypes.INTEGER, allowNull: true },

            floorLabel: { type: DataTypes.STRING(20), allowNull: true },
            unitNo: { type: DataTypes.STRING(20), allowNull: true },
            roomName: { type: DataTypes.STRING(100), allowNull: true },

            quantity: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 1 }
        },
        {
            sequelize,
            modelName: 'ProspectEstimationRoomItem',
            tableName: 'prospect_estimation_room_items',
            timestamps: true,
            indexes: [
                { unique: true, fields: ['estimationId', 'roomId', 'masterListId'], name: 'uq_estimation_room_items_room_item' },
                { fields: ['estimationId', 'masterListId'], name: 'idx_estimation_room_items_item' },
                { fields: ['roomId'] },
                { fields: ['unitId'] },
                { fields: ['floorId'] },
                { fields: ['estimationId', 'scope', 'floorId'], name: 'idx_estimation_room_items_scope_floor' }
            ]
        }
    );

    ProspectEstimationRoomItem.SCOPES = SCOPES;

    return ProspectEstimationRoomItem;
};
