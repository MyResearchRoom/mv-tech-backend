const { Model, DataTypes } = require('sequelize');

module.exports = (sequelize) => {
  class DesignDrawingFile extends Model {
    static associate(models) {
      DesignDrawingFile.belongsTo(models.Company, { foreignKey: 'companyId', as: 'company' });
      DesignDrawingFile.belongsTo(models.User, { foreignKey: 'uploadedBy', as: 'uploader' });
    }
  }

  DesignDrawingFile.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      companyId: { type: DataTypes.INTEGER, allowNull: true },
      kind: { type: DataTypes.ENUM('PDF', 'DWG'), allowNull: false },
      fileName: { type: DataTypes.STRING(255), allowNull: false },
      contentType: { type: DataTypes.STRING(150), allowNull: true },
      fileSize: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      fileData: { type: DataTypes.BLOB('long'), allowNull: false },
      uploadedBy: { type: DataTypes.INTEGER, allowNull: true },
    },
    {
      sequelize,
      modelName: 'DesignDrawingFile',
      tableName: 'design_drawing_files',
      timestamps: true,
      defaultScope: {
        attributes: { exclude: ['fileData'] },
      },
      indexes: [{ fields: ['companyId'], name: 'idx_ddf_company' }],
    }
  );

  return DesignDrawingFile;
};
