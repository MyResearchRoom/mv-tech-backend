'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.createTable(
        'design_drawing_files',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          companyId: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'companies', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          kind: {
            type: Sequelize.ENUM('PDF', 'DWG'),
            allowNull: false,
          },
          fileName: { type: Sequelize.STRING(255), allowNull: false },
          contentType: { type: Sequelize.STRING(150), allowNull: true },
          fileSize: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
          fileData: { type: Sequelize.BLOB('long'), allowNull: false },
          uploadedBy: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'users', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          createdAt: { type: Sequelize.DATE, allowNull: false },
          updatedAt: { type: Sequelize.DATE, allowNull: false },
        },
        { transaction }
      );
      await queryInterface.addIndex('design_drawing_files', ['companyId'], {
        name: 'idx_ddf_company',
        transaction,
      });

      await queryInterface.createTable(
        'design_drawings',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          companyId: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'companies', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          prospectId: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'prospects', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'CASCADE',
          },
          projectId: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'projects', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          towerId: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'prospect_towers', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          tower: { type: Sequelize.STRING(100), allowNull: false },
          drawingTypeId: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'master_dropdown_values', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          drawingType: { type: Sequelize.STRING(150), allowNull: false },
          hasGfc: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
          levelTypeId: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'master_dropdown_values', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          levelType: { type: Sequelize.STRING(150), allowNull: false },
          drawingNo: { type: Sequelize.STRING(100), allowNull: false },
          createdBy: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'users', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          createdAt: { type: Sequelize.DATE, allowNull: false },
          updatedAt: { type: Sequelize.DATE, allowNull: false },
        },
        { transaction }
      );
      await queryInterface.addIndex('design_drawings', ['companyId', 'prospectId'], {
        name: 'idx_dd_company_prospect',
        transaction,
      });
      await queryInterface.addIndex('design_drawings', ['prospectId'], {
        name: 'idx_dd_prospect',
        transaction,
      });
      await queryInterface.addIndex('design_drawings', ['towerId'], {
        name: 'idx_dd_tower',
        transaction,
      });
      await queryInterface.addIndex('design_drawings', ['companyId', 'drawingNo'], {
        unique: true,
        name: 'uq_dd_company_drawing_no',
        transaction,
      });

      await queryInterface.createTable(
        'design_drawing_revisions',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          drawingId: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'design_drawings', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'CASCADE',
          },
          rev: { type: Sequelize.INTEGER, allowNull: false },
          status: {
            type: Sequelize.ENUM('SENT', 'ACCEPTED', 'REJECTED', 'SUPERSEDED'),
            allowNull: false,
            defaultValue: 'SENT',
          },
          issuePurpose: {
            type: Sequelize.ENUM('FOR_APPROVAL', 'GFC', 'AS_BUILT'),
            allowNull: false,
            defaultValue: 'FOR_APPROVAL',
          },
          title: { type: Sequelize.STRING(255), allowNull: false },
          drawingNo: { type: Sequelize.STRING(100), allowNull: false },
          note: { type: Sequelize.TEXT, allowNull: true },
          statusRemarks: { type: Sequelize.STRING(500), allowNull: true },
          pdfFileId: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'design_drawing_files', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          dwgFileId: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'design_drawing_files', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          uploadedBy: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'users', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          uploadedAt: { type: Sequelize.DATE, allowNull: false },
          reviewedBy: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'users', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          reviewedAt: { type: Sequelize.DATE, allowNull: true },
          createdAt: { type: Sequelize.DATE, allowNull: false },
          updatedAt: { type: Sequelize.DATE, allowNull: false },
        },
        { transaction }
      );
      await queryInterface.addIndex('design_drawing_revisions', ['drawingId', 'rev'], {
        unique: true,
        name: 'uq_ddr_drawing_rev',
        transaction,
      });
      await queryInterface.addIndex('design_drawing_revisions', ['status'], {
        name: 'idx_ddr_status',
        transaction,
      });

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.dropTable('design_drawing_revisions', { transaction });
      await queryInterface.dropTable('design_drawings', { transaction });
      await queryInterface.dropTable('design_drawing_files', { transaction });
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
