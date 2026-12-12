const { Model, DataTypes } = require('sequelize');

module.exports = (sequelize) => {
    class ProspectProject extends Model {
        static associate(models) {
            ProspectProject.belongsTo(
                models.Prospect, 
                { foreignKey: 'prospectId', as: 'prospect' });

            ProspectProject.hasMany(models.ProspectTower, {
                foreignKey: 'prospectProjectId', as: 'towers', onDelete: 'CASCADE'
            });

            // custom unit types created for this project only
            ProspectProject.hasMany(models.UnitType, {
                foreignKey: 'prospectProjectId', as: 'unitTypes', onDelete: 'CASCADE'
            });

            ProspectProject.hasMany(models.ProspectEstimation, {
                foreignKey: 'prospectProjectId', as: 'estimations'
            });

            ProspectProject.belongsTo(models.MasterDropdownValue, {
                foreignKey: 'projectTypeId', as: 'projectTypeMaster'
            });

            ProspectProject.belongsTo(models.MasterDropdownValue, {
                foreignKey: 'projectStatusId', as: 'projectStatusMaster'
            });

            // the client this legal entity became when the prospect was converted
            ProspectProject.hasOne(models.Client, {
                foreignKey: 'sourceProspectProjectId', as: 'convertedClient', constraints: false
            });
        }
    }

    ProspectProject.init(
        {
            id: {
                type: DataTypes.INTEGER,
                primaryKey: true,
                autoIncrement: true,
                allowNull: false
            },
            prospectId: {
                type: DataTypes.INTEGER,
                allowNull: false
            },
            entityCode:{
                type: DataTypes.STRING(30),
                allowNull: true,
            },
            projectName: {
                type: DataTypes.STRING(200),
                allowNull: true
            },
            projectType: {
                type: DataTypes.STRING(200),
                allowNull: true
            },
            projectStatus: {
                type: DataTypes.STRING,
                allowNull: true
            },
            // point to master_dropdown_values
            projectTypeId: {
                type: DataTypes.INTEGER,
                allowNull: true
            },
            projectStatusId: {
                type: DataTypes.INTEGER,
                allowNull: true
            },
            // Legal entity GSTIN / PAN
            gstin:{
                type: DataTypes.STRING(15),
                allowNull: true,
            },
            pan:{
                type: DataTypes.STRING(10),
                allowNull: true,
            },
            projectLocation: {
                type: DataTypes.STRING(200),
                allowNull: true
            },
            city:{
                type: DataTypes.STRING(80),
                allowNull: true,
            },
            state:{
                type: DataTypes.STRING(80),
                allowNull: true,
            },
            pincode:{
                type: DataTypes.STRING(10),
                allowNull: true,
            },
            contactPerson:{
                type: DataTypes.STRING(100),
                allowNull: true,
            },
            // Legal entity contact details
            email: {
                type: DataTypes.STRING(150),
                allowNull: true,
            },
            mobile: {
                type: DataTypes.STRING(20),
                allowNull: true,
            },
            website: {
                type: DataTypes.STRING(200),
                allowNull: true,
            },

            status: {
                type: DataTypes.ENUM('ACTIVE', 'INACTIVE'),
                allowNull: false,
                defaultValue: 'ACTIVE',
            },

            towerCount: {
                type: DataTypes.INTEGER,
                allowNull: true,
                field: 'towers'
            },
            
            projectDescription: {
                type: DataTypes.TEXT,              
                allowNull: true
            },
            expectedTimeline: {
                type: DataTypes.STRING(100),
                allowNull: true
            },
            fireAuthority: {
                type: DataTypes.STRING(150),
                allowNull: true
            },
            fireRequirements: {
                type: DataTypes.TEXT,
                allowNull: true
            }
        },
        {
            sequelize,
            modelName: "ProspectProject",
            tableName: "prospect_projects",
            timestamps: true,
   
        }
    );

    return ProspectProject;
};