"use strict";

const { Model } = require("sequelize");

module.exports = (sequelize, DataTypes) => {
  class EmployeeDocument extends Model {
    static associate(models) {
      EmployeeDocument.belongsTo(models.User, {
        foreignKey: "userId",
        as: "employee",
        onDelete: "CASCADE",
        onUpdate: "CASCADE",
      });

      EmployeeDocument.belongsTo(models.User, {
        foreignKey: "uploadedBy",
        as: "uploader",
      });
    }
  }

  EmployeeDocument.init(
    {
      id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
      },

      userId: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },

      fileName: {
        type: DataTypes.STRING(255),
        allowNull: false,
      },

      document: {
        type: DataTypes.BLOB("long"),
        allowNull: false,
      },

      documentContentType: {
        type: DataTypes.STRING(100),
        allowNull: true,
      },

      uploadedBy: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
    },
    {
      sequelize,
      modelName: "EmployeeDocument",
      tableName: "employee_documents",
      timestamps: true,
      indexes: [{ fields: ["userId"] }],
    }
  );

  return EmployeeDocument;
};