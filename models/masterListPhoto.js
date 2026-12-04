'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
    class MasterListPhoto extends Model {
        static associate(models) {
            MasterListPhoto.belongsTo(models.MasterList, {
                foreignKey: 'masterListId',
                as: 'masterListItem'
            });

            MasterListPhoto.belongsTo(models.User, {
                foreignKey: 'addedBy',
                as: 'addedByUser'
            });
        }
    }

    MasterListPhoto.init(
        {
            id: {
                type: DataTypes.INTEGER,
                primaryKey: true,
                autoIncrement: true
            },

            masterListId: {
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
            modelName: 'MasterListPhoto',
            tableName: 'master_list_photos',
            timestamps: true
        }
    );

    return MasterListPhoto;
};
