const { Model, DataTypes } = require('sequelize');

const REVISION_STAGES = ['APPROVAL', 'GFC', 'AS_BUILT'];
const REVISION_STATUSES = ['SENT', 'APPROVED', 'REJECTED', 'SUPERSEDED'];

module.exports = (sequelize) => {
  class DesignDrawingRevision extends Model {
    static associate(models) {
      DesignDrawingRevision.belongsTo(models.DesignDrawing, {
        foreignKey: 'drawingId',
        as: 'drawing',
      });
      DesignDrawingRevision.belongsTo(models.DesignDrawingFile, {
        foreignKey: 'pdfFileId',
        as: 'pdfFile',
      });
      DesignDrawingRevision.belongsTo(models.DesignDrawingFile, {
        foreignKey: 'dwgFileId',
        as: 'dwgFile',
      });
      DesignDrawingRevision.belongsTo(models.User, {
        foreignKey: 'uploadedBy',
        as: 'uploader',
      });
      DesignDrawingRevision.belongsTo(models.User, {
        foreignKey: 'reviewedBy',
        as: 'reviewer',
      });
    }
  }

  DesignDrawingRevision.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      drawingId: { type: DataTypes.INTEGER, allowNull: false },
      rev: { type: DataTypes.INTEGER, allowNull: false },
      stage: {
        type: DataTypes.ENUM(...REVISION_STAGES),
        allowNull: false,
        defaultValue: 'APPROVAL',
      },
      stageRevNo: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
      revLabel: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'R1' },
      status: {
        type: DataTypes.ENUM(...REVISION_STATUSES),
        allowNull: false,
        defaultValue: 'SENT',
      },
      title: { type: DataTypes.STRING(255), allowNull: false },
      drawingNo: { type: DataTypes.STRING(100), allowNull: false },
      note: { type: DataTypes.TEXT, allowNull: true },
      statusRemarks: { type: DataTypes.STRING(500), allowNull: true },
      pdfFileId: { type: DataTypes.INTEGER, allowNull: true },
      dwgFileId: { type: DataTypes.INTEGER, allowNull: true },
      uploadedBy: { type: DataTypes.INTEGER, allowNull: true },
      uploadedAt: { type: DataTypes.DATE, allowNull: false },
      reviewedBy: { type: DataTypes.INTEGER, allowNull: true },
      reviewedAt: { type: DataTypes.DATE, allowNull: true },
    },
    {
      sequelize,
      modelName: 'DesignDrawingRevision',
      tableName: 'design_drawing_revisions',
      timestamps: true,
      indexes: [
        { unique: true, fields: ['drawingId', 'rev'], name: 'uq_ddr_drawing_rev' },
        { fields: ['status'], name: 'idx_ddr_status' },
      ],
    }
  );

  DesignDrawingRevision.STAGES = REVISION_STAGES;
  DesignDrawingRevision.STATUSES = REVISION_STATUSES;

  return DesignDrawingRevision;
};
