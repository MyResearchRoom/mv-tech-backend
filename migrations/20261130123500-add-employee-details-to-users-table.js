'use strict';

const OLD_ROLES = [
  "ADMIN",
  "DESIGN HEAD",
  "INVENTORY MANAGER",
  "PROJECT MANAGER",
  "ACCOUNT MANAGER",
  "CLIENT MANAGER",
];

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    // 1. Role link (roles table)
    await queryInterface.addColumn("users", "roleId", {
      type: Sequelize.INTEGER,
      allowNull: true,
      after: "role",
      references: {
        model: "roles",
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "RESTRICT",
    });

    await queryInterface.addIndex("users", ["roleId"], {
      name: "idx_users_role_id",
    });

    // Old fixed role column stays for login, but new employees use roleId
    await queryInterface.changeColumn("users", "role", {
      type: Sequelize.ENUM(...OLD_ROLES),
      allowNull: true,
    });

    // 2. Gender: male/female -> Male/Female/Other (existing values are converted)
    await queryInterface.changeColumn("users", "gender", {
      type: Sequelize.STRING(10),
      allowNull: true,
    });

    await queryInterface.sequelize.query(
      `UPDATE users
       SET gender = CONCAT(UPPER(LEFT(gender, 1)), LOWER(SUBSTRING(gender, 2)))
       WHERE gender IS NOT NULL`
    );

    await queryInterface.changeColumn("users", "gender", {
      type: Sequelize.ENUM("Male", "Female", "Other"),
      allowNull: true,
    });

    // 3. Personal Details
    await queryInterface.addColumn("users", "dateOfBirth", {
      type: Sequelize.DATEONLY,
      allowNull: true,
      after: "gender",
    });

    await queryInterface.addColumn("users", "aadhaarNumber", {
      type: Sequelize.STRING(12),
      allowNull: true,
      unique: true,
      after: "dateOfBirth",
    });

    await queryInterface.addColumn("users", "currentAddress", {
      type: Sequelize.TEXT,
      allowNull: true,
      after: "aadhaarNumber",
    });

    await queryInterface.addColumn("users", "permanentAddress", {
      type: Sequelize.TEXT,
      allowNull: true,
      after: "currentAddress",
    });

    await queryInterface.addColumn("users", "emergencyContactName", {
      type: Sequelize.STRING(100),
      allowNull: true,
      after: "permanentAddress",
    });

    await queryInterface.addColumn("users", "emergencyContactNumber", {
      type: Sequelize.STRING(10),
      allowNull: true,
      after: "emergencyContactName",
    });

    // 4. Employment Details
    await queryInterface.addColumn("users", "dateOfJoining", {
      type: Sequelize.DATEONLY,
      allowNull: true,
      after: "profileContentType",
    });

    await queryInterface.addColumn("users", "employeeType", {
      type: Sequelize.STRING(50),
      allowNull: true,
      after: "dateOfJoining",
    });

    await queryInterface.addColumn("users", "department", {
      type: Sequelize.STRING(100),
      allowNull: true,
      after: "employeeType",
    });

    await queryInterface.addColumn("users", "designation", {
      type: Sequelize.STRING(100),
      allowNull: true,
      after: "department",
    });

    await queryInterface.addColumn("users", "workEmail", {
      type: Sequelize.STRING(100),
      allowNull: true,
      unique: true,
      after: "designation",
    });

    await queryInterface.addColumn("users", "employmentStatus", {
      type: Sequelize.STRING(50),
      allowNull: true,
      defaultValue: "Active",
      after: "workEmail",
    });

    // 5. Banking Details
    await queryInterface.addColumn("users", "bankName", {
      type: Sequelize.STRING(100),
      allowNull: true,
      after: "employmentStatus",
    });

    await queryInterface.addColumn("users", "accountHolderName", {
      type: Sequelize.STRING(100),
      allowNull: true,
      after: "bankName",
    });

    await queryInterface.addColumn("users", "bankAccountNumber", {
      type: Sequelize.STRING(18),
      allowNull: true,
      after: "accountHolderName",
    });

    await queryInterface.addColumn("users", "ifscCode", {
      type: Sequelize.STRING(11),
      allowNull: true,
      after: "bankAccountNumber",
    });

    await queryInterface.addColumn("users", "panNumber", {
      type: Sequelize.STRING(10),
      allowNull: true,
      unique: true,
      after: "ifscCode",
    });
  },

  async down(queryInterface, Sequelize) {
    const newColumns = [
      "panNumber",
      "ifscCode",
      "bankAccountNumber",
      "accountHolderName",
      "bankName",
      "employmentStatus",
      "workEmail",
      "designation",
      "department",
      "employeeType",
      "dateOfJoining",
      "emergencyContactNumber",
      "emergencyContactName",
      "permanentAddress",
      "currentAddress",
      "aadhaarNumber",
      "dateOfBirth",
    ];

    for (const column of newColumns) {
      await queryInterface.removeColumn("users", column);
    }

    // Gender back to male/female ("Other" becomes NULL)
    await queryInterface.changeColumn("users", "gender", {
      type: Sequelize.STRING(10),
      allowNull: true,
    });

    await queryInterface.sequelize.query(
      `UPDATE users
       SET gender = CASE
         WHEN gender IN ('Male', 'Female') THEN LOWER(gender)
         ELSE NULL
       END`
    );

    await queryInterface.changeColumn("users", "gender", {
      type: Sequelize.ENUM("male", "female"),
      allowNull: true,
    });

    // Old role column back to required (fails if any user has no role)
    await queryInterface.changeColumn("users", "role", {
      type: Sequelize.ENUM(...OLD_ROLES),
      allowNull: false,
    });

    const foreignKeys = await queryInterface.getForeignKeyReferencesForTable("users");
    for (const foreignKey of foreignKeys) {
      if (foreignKey.columnName === "roleId") {
        await queryInterface.removeConstraint("users", foreignKey.constraintName);
      }
    }
    await queryInterface.removeIndex("users", "idx_users_role_id");
    await queryInterface.removeColumn("users", "roleId");
  },
};