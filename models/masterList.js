'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
    class MasterList extends Model {
        static associate(models) {
            MasterList.belongsTo(models.User, {
                foreignKey: 'createdBy',
                as: 'createdByUser'
            });

            MasterList.hasMany(models.MasterListPhoto, {
                foreignKey: 'masterListId',
                as: 'photos'
            });
        }
    }

    MasterList.init(
        {
            id: {
                type: DataTypes.INTEGER,
                primaryKey: true,
                autoIncrement: true
            },

            // Auto-generated: Item-01, Item-02 ... Item-10, Item-11 ...
            itemCode: {
                type: DataTypes.STRING(50),
                allowNull: false,
                unique: true
            },

            productName: {
                type: DataTypes.STRING(255),
                allowNull: false
            },

            brand: {
                type: DataTypes.STRING(150),
                allowNull: false
            },

            hsnCode: DataTypes.STRING(20),

            productCategory: DataTypes.STRING(150),

            gstRate: {
                type: DataTypes.DECIMAL(5, 2),
                allowNull: true
            },

            // Labour & installation charge per unit
            labourAndInstallationCharges: {
                type: DataTypes.DECIMAL(14, 2),
                allowNull: false,
                defaultValue: 0
            },

            // GST rate (%) on the labour & installation charge
            gstForLabourAndInstallationCharges: {
                type: DataTypes.DECIMAL(5, 2),
                allowNull: false,
                defaultValue: 0
            },

            unit: DataTypes.STRING(50),

            itemGroup: DataTypes.STRING(100),

            itemType: DataTypes.STRING(100),

            modelNumber: DataTypes.STRING(100),

            isStockItem: {
                type: DataTypes.BOOLEAN,
                allowNull: false,
                defaultValue: true,
                field: 'is_stock_item'
            },

            reorderLevel: {
                type: DataTypes.DECIMAL(15, 3),
                allowNull: false,
                defaultValue: 0,
                field: 'reorder_level'
            },

            reorderQty: {
                type: DataTypes.DECIMAL(15, 3),
                allowNull: true,
                field: 'reorder_qty'
            },

            defaultPurchaseRate: {
                type: DataTypes.DECIMAL(15, 4),
                allowNull: true,
                field: 'default_purchase_rate'
            },

            valuationMethod: {
                type: DataTypes.STRING(30),
                allowNull: false,
                defaultValue: 'WEIGHTED_AVG',
                field: 'valuation_method'
            },

            // Unique key of product name + brand + model number (utils/masterListKey.js),
            // set by the controller. NULL on a hidden duplicate.
            itemKey: {
                type: DataTypes.STRING(64),
                allowNull: true,
                unique: true
            },

            // Old duplicate: the item that is kept instead. Hidden from the list and the pickers.
            duplicateOfId: {
                type: DataTypes.INTEGER,
                allowNull: true
            },

            createdBy: {
                type: DataTypes.INTEGER,
                allowNull: true
            }
        },
        {
            sequelize,
            modelName: 'MasterList',
            tableName: 'master_list',
            timestamps: true
        }
    );

    return MasterList;
};
