const { Model, DataTypes } = require('sequelize');

const DRAWING_STAGES = ['APPROVAL', 'GFC', 'AS_BUILT'];

module.exports = (sequelize) => {
  class DesignDrawing extends Model {
    static associate(models) {
      DesignDrawing.belongsTo(models.Company, { foreignKey: 'companyId', as: 'company' });
      DesignDrawing.belongsTo(models.Prospect, { foreignKey: 'prospectId', as: 'prospect' });
      DesignDrawing.belongsTo(models.Project, { foreignKey: 'projectId', as: 'project' });
      DesignDrawing.belongsTo(models.ProspectTower, { foreignKey: 'towerId', as: 'towerRecord' });
      DesignDrawing.belongsTo(models.MasterDropdownValue, {
        foreignKey: 'drawingTypeId',
        as: 'drawingTypeMaster',
      });
      DesignDrawing.belongsTo(models.MasterDropdownValue, {
        foreignKey: 'levelTypeId',
        as: 'levelTypeMaster',
      });
      DesignDrawing.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
      DesignDrawing.belongsTo(models.DesignDrawingRevision, {
        foreignKey: 'currentApprovedRevisionId',
        as: 'currentApprovedRevision',
        constraints: false,
      });
      DesignDrawing.hasMany(models.DesignDrawingRevision, {
        foreignKey: 'drawingId',
        as: 'revisions',
        onDelete: 'CASCADE',
      });
    }
  }

  DesignDrawing.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      companyId: { type: DataTypes.INTEGER, allowNull: true },
      prospectId: { type: DataTypes.INTEGER, allowNull: false },
      projectId: { type: DataTypes.INTEGER, allowNull: true },
      towerId: { type: DataTypes.INTEGER, allowNull: true },
      tower: { type: DataTypes.STRING(100), allowNull: false },
      drawingTypeId: { type: DataTypes.INTEGER, allowNull: true },
      drawingType: { type: DataTypes.STRING(150), allowNull: false },
      levelTypeId: { type: DataTypes.INTEGER, allowNull: true },
      levelType: { type: DataTypes.STRING(150), allowNull: false },
      drawingNo: { type: DataTypes.STRING(100), allowNull: false },
      currentStage: {
        type: DataTypes.ENUM(...DRAWING_STAGES),
        allowNull: false,
        defaultValue: 'APPROVAL',
      },
      currentApprovedRevisionId: { type: DataTypes.INTEGER, allowNull: true },
      createdBy: { type: DataTypes.INTEGER, allowNull: true },
    },
    {
      sequelize,
      modelName: 'DesignDrawing',
      tableName: 'design_drawings',
      timestamps: true,
      indexes: [
        { fields: ['companyId', 'prospectId'], name: 'idx_dd_company_prospect' },
        { fields: ['prospectId'], name: 'idx_dd_prospect' },
        { fields: ['towerId'], name: 'idx_dd_tower' },
        { unique: true, fields: ['companyId', 'drawingNo'], name: 'uq_dd_company_drawing_no' },
      ],
    }
  );

  DesignDrawing.STAGES = DRAWING_STAGES;

  return DesignDrawing;
};
