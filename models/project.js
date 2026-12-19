const { Model, DataTypes } = require('sequelize');

const PROJECT_STATUSES = [
    'MOBILISATION', 'DESIGN', 'EXECUTION', 'TESTING_COMMISSIONING',
    'HANDOVER', 'COMPLETED', 'ON_HOLD', 'CANCELLED',
];

// A project is a converted tower: one per prospect tower with an accepted quotation,
// under the client its legal entity became.
module.exports = (sequelize) => {
    class Project extends Model {
        static associate(models) {
            Project.belongsTo(models.Company, { foreignKey: 'companyId', as: 'company' });
            Project.belongsTo(models.Client, { foreignKey: 'clientId', as: 'client' });
            Project.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });

            Project.belongsTo(models.Prospect, { foreignKey: 'sourceProspectId', as: 'sourceProspect' });
            Project.belongsTo(models.ProspectProject, {
                foreignKey: 'sourceProspectProjectId', as: 'sourceProspectProject'
            });
            Project.belongsTo(models.ProspectTower, { foreignKey: 'sourceTowerId', as: 'sourceTower' });
            Project.belongsTo(models.Quotation, { foreignKey: 'sourceQuotationId', as: 'sourceQuotation' });

            Project.hasMany(models.Document, {
                foreignKey: 'ownerId', constraints: false, as: 'documents',
                scope: { ownerType: 'project' }
            });
            Project.hasMany(models.ActivityLog, {
                foreignKey: 'entityId', constraints: false, as: 'activities',
                scope: { entityType: 'project' }
            });
        }
    }

    Project.init(
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            code: { type: DataTypes.STRING(30), allowNull: false, unique: true }, // PRJ-2026-1
            companyId: { type: DataTypes.INTEGER, allowNull: true },
            clientId: { type: DataTypes.INTEGER, allowNull: false },

            name: { type: DataTypes.STRING(320), allowNull: false }, // "<legal entity> - <tower>"
            location: { type: DataTypes.STRING(200), allowNull: true },
            projectType: { type: DataTypes.STRING(200), allowNull: true },
            status: {
                type: DataTypes.ENUM(...PROJECT_STATUSES),
                allowNull: false,
                defaultValue: 'MOBILISATION',
            },
            startDate: { type: DataTypes.DATEONLY, allowNull: true },
            dueDate: { type: DataTypes.DATEONLY, allowNull: true },
            projectManager: { type: DataTypes.STRING(100), allowNull: true },
            contractValue: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
            description: { type: DataTypes.TEXT, allowNull: true },
            floors: { type: DataTypes.INTEGER, allowNull: true },

            sourceProspectId: { type: DataTypes.INTEGER, allowNull: true },
            sourceProspectProjectId: { type: DataTypes.INTEGER, allowNull: true },
            sourceTowerId: { type: DataTypes.INTEGER, allowNull: true, unique: true },
            sourceQuotationId: { type: DataTypes.INTEGER, allowNull: true },

            createdBy: { type: DataTypes.INTEGER, allowNull: true },
        },
        {
            sequelize,
            modelName: 'Project',
            tableName: 'projects',
            timestamps: true,
            indexes: [
                { fields: ['companyId'], name: 'idx_projects_company_id' },
                { fields: ['clientId'], name: 'idx_projects_client' },
                { fields: ['status'], name: 'idx_projects_status' },
                { fields: ['sourceProspectId'], name: 'idx_projects_source_prospect' },
            ],
        }
    );

    Project.STATUSES = PROJECT_STATUSES;

    return Project;
};
