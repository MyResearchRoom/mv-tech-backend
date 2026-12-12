'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
    class InventoryItemPhoto extends Model {
        static associate(models) {
            InventoryItemPhoto.belongsTo(models.InventoryItem, {
                foreignKey: 'itemId',
                as: 'item'
            });

            InventoryItemPhoto.belongsTo(models.User, {
                foreignKey: 'addedBy',
                as: 'addedByUser'
            });
        }
    }

    InventoryItemPhoto.init(
        {
            id: {
                type: DataTypes.INTEGER,
                primaryKey: true,
                autoIncrement: true
            },

            itemId: {
                type: DataTypes.INTEGER,
                allowNull: false
            },

            photo: {
                type: DataTypes.BLOB('long'),
                allowNull: false
            },

            photoContentType: {
                type: DataTypes.STRING(100),
                allowNull: false
            },

            addedBy: {
                type: DataTypes.INTEGER,
                allowNull: true
            }
        },
        {
            sequelize,
            modelName: 'InventoryItemPhoto',
            tableName: 'inventory_item_photos',
            timestamps: true
        }
    );

    return InventoryItemPhoto;
};
