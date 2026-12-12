const { Model, DataTypes } = require('sequelize');

module.exports = (sequelize) => {
    class User extends Model {

           static associate(models) {
            User.belongsTo(models.Role, {
                foreignKey: 'roleId',
                as: 'roleDetails',
            });

            User.hasMany(models.EmployeeDocument, {
                foreignKey: 'userId',
                as: 'documents',
                onDelete: 'CASCADE',
            });

            // sidebar screens assigned to this employee
            User.belongsToMany(models.Module, {
                through: models.UserModuleAccess,
                foreignKey: 'userId',
                otherKey: 'moduleId',
                as: 'modules',
            });

            User.hasMany(models.UserModuleAccess, {
                foreignKey: 'userId',
                as: 'moduleAccess',
                onDelete: 'CASCADE',
            });
        }
    }

    User.init(
        {
            id: {
                type: DataTypes.INTEGER,
                primaryKey: true,
                autoIncrement: true,
                allowNull: false
            },

            role: {
                type: DataTypes.STRING,
                allowNull: true,
            },
            roleId: {
                type: DataTypes.INTEGER,
                allowNull: true,
                references: {
                    model: 'roles',
                    key: 'id',
                },
            },

            // Personal Details
            name: {
                type: DataTypes.STRING,
                allowNull: false
            },
            email: {
                type: DataTypes.STRING,
                allowNull: false,
                unique: true,
            },
            mobileNumber: {
                type: DataTypes.STRING,
                allowNull: false,
                unique: true,
            },
            gender: {
                type: DataTypes.ENUM('Male', 'Female', 'Other'),
                allowNull: true
            },
            dateOfBirth: {
                type: DataTypes.DATEONLY,
                allowNull: true
            },
            aadhaarNumber: {
                type: DataTypes.STRING(12),
                allowNull: true,
                unique: true,
            },
            currentAddress: {
                type: DataTypes.TEXT,
                allowNull: true
            },
            permanentAddress: {
                type: DataTypes.TEXT,
                allowNull: true
            },
            emergencyContactName: {
                type: DataTypes.STRING(100),
                allowNull: true
            },
            emergencyContactNumber: {
                type: DataTypes.STRING(10),
                allowNull: true
            },
            password: {
                type: DataTypes.STRING,
                allowNull: false
            },
            profile: {
                type: DataTypes.BLOB('long'),
                allowNull: true
            },
            profileContentType: {
                type: DataTypes.STRING,
                allowNull: true
            },

            // Employment Details
            dateOfJoining: {
                type: DataTypes.DATEONLY,
                allowNull: true
            },
            employeeType: {
                type: DataTypes.STRING(50),
                allowNull: true
            },
            department: {
                type: DataTypes.STRING(100),
                allowNull: true
            },
            designation: {
                type: DataTypes.STRING(100),
                allowNull: true
            },
            workEmail: {
                type: DataTypes.STRING(100),
                allowNull: true,
                unique: true,
            },
            // employmentStatus: {
            //     type: DataTypes.STRING(50),
            //     allowNull: true,
            //     defaultValue: 'Active'
            // },

            // Banking Details
            bankName: {
                type: DataTypes.STRING(100),
                allowNull: true
            },
            accountHolderName: {
                type: DataTypes.STRING(100),
                allowNull: true
            },
            bankAccountNumber: {
                type: DataTypes.STRING(18),
                allowNull: true
            },
            ifscCode: {
                type: DataTypes.STRING(11),
                allowNull: true
            },
            panNumber: {
                type: DataTypes.STRING(10),
                allowNull: true,
                unique: true,
            },

            active: {
                type: DataTypes.BOOLEAN,
                defaultValue: true,
            },
        },
        {
            sequelize,
            modelName: "User",
            tableName: "users",
            timestamps: true
        }
    );

    return User;
}