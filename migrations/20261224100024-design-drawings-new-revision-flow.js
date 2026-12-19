'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    // 1. All drawing types now follow the same Approval -> GFC -> As-built flow
    await queryInterface.sequelize.query(
      "UPDATE master_dropdown_values SET description = NULL WHERE typeCode = 'DRAWING_TYPE' AND description = 'NO_GFC'"
    );

    // 2. Add drawing-level stage and current approved revision pointer
    await queryInterface.addColumn('design_drawings', 'currentStage', {
      type: Sequelize.ENUM('APPROVAL', 'GFC', 'AS_BUILT'),
      allowNull: false,
      defaultValue: 'APPROVAL',
      after: 'drawingNo',
    });

    await queryInterface.addColumn('design_drawings', 'currentApprovedRevisionId', {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: { model: 'design_drawing_revisions', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL',
      after: 'currentStage',
    });

    // 3. Add revision-level stage, per-stage number, and display label (R1, R2, GFC-R1...)
    await queryInterface.addColumn('design_drawing_revisions', 'stage', {
      type: Sequelize.ENUM('APPROVAL', 'GFC', 'AS_BUILT'),
      allowNull: false,
      defaultValue: 'APPROVAL',
      after: 'rev',
    });

    await queryInterface.addColumn('design_drawing_revisions', 'stageRevNo', {
      type: Sequelize.INTEGER,
      allowNull: false,
      defaultValue: 1,
      after: 'stage',
    });

    await queryInterface.addColumn('design_drawing_revisions', 'revLabel', {
      type: Sequelize.STRING(30),
      allowNull: false,
      defaultValue: 'R1',
      after: 'stageRevNo',
    });

    // 4. Migrate status enum ACCEPTED -> APPROVED without data loss
    await queryInterface.changeColumn('design_drawing_revisions', 'status', {
      type: Sequelize.ENUM('SENT', 'ACCEPTED', 'APPROVED', 'REJECTED', 'SUPERSEDED'),
      allowNull: false,
      defaultValue: 'SENT',
    });
    await queryInterface.sequelize.query(
      "UPDATE design_drawing_revisions SET status = 'APPROVED' WHERE status = 'ACCEPTED'"
    );
    await queryInterface.changeColumn('design_drawing_revisions', 'status', {
      type: Sequelize.ENUM('SENT', 'APPROVED', 'REJECTED', 'SUPERSEDED'),
      allowNull: false,
      defaultValue: 'SENT',
    });

    // 5. Data migration: map old issuePurpose & statuses into new stage/stageRevNo/revLabel
    const drawings = await queryInterface.sequelize.query(
      'SELECT id FROM design_drawings ORDER BY id ASC',
      { type: Sequelize.QueryTypes.SELECT }
    );

    for (const drawing of drawings) {
      const revisions = await queryInterface.sequelize.query(
        'SELECT id, rev, status, issuePurpose FROM design_drawing_revisions WHERE drawingId = :drawingId ORDER BY rev ASC',
        { replacements: { drawingId: drawing.id }, type: Sequelize.QueryTypes.SELECT }
      );

      let approvalCount = 0;
      let gfcCount = 0;
      let gfcReached = false;
      let asBuiltReached = false;
      let currentApprovedRevisionId = null;

      for (const r of revisions) {
        let stage = 'APPROVAL';
        let stageRevNo = 1;
        let revLabel = 'R1';

        if (r.issuePurpose === 'AS_BUILT' || gfcReached) {
          gfcCount += 1;
          stage = 'GFC';
          stageRevNo = gfcCount;
          revLabel = `GFC-R${gfcCount}`;
          if (r.status === 'APPROVED') {
            asBuiltReached = true;
            currentApprovedRevisionId = r.id;
          }
        } else {
          approvalCount += 1;
          stage = 'APPROVAL';
          stageRevNo = approvalCount;
          revLabel = `R${approvalCount}`;
          if (r.status === 'APPROVED') {
            gfcReached = true;
            currentApprovedRevisionId = r.id;
          }
        }

        await queryInterface.sequelize.query(
          'UPDATE design_drawing_revisions SET stage = :stage, stageRevNo = :stageRevNo, revLabel = :revLabel WHERE id = :id',
          { replacements: { stage, stageRevNo, revLabel, id: r.id } }
        );
      }

      const currentStage = asBuiltReached ? 'AS_BUILT' : gfcReached ? 'GFC' : 'APPROVAL';
      await queryInterface.sequelize.query(
        'UPDATE design_drawings SET currentStage = :currentStage, currentApprovedRevisionId = :currentApprovedRevisionId WHERE id = :id',
        {
          replacements: {
            currentStage,
            currentApprovedRevisionId,
            id: drawing.id,
          },
        }
      );
    }

    // 6. Remove obsolete columns
    await queryInterface.removeColumn('design_drawing_revisions', 'issuePurpose');
    await queryInterface.removeColumn('design_drawings', 'hasGfc');
  },

  async down(queryInterface, Sequelize) {
    // 1. Restore hasGfc and issuePurpose
    await queryInterface.addColumn('design_drawings', 'hasGfc', {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: true,
      after: 'drawingType',
    });
    await queryInterface.sequelize.query(
      "UPDATE design_drawings SET hasGfc = false WHERE UPPER(TRIM(drawingType)) = 'SLD'"
    );

    await queryInterface.addColumn('design_drawing_revisions', 'issuePurpose', {
      type: Sequelize.ENUM('FOR_APPROVAL', 'GFC', 'AS_BUILT'),
      allowNull: false,
      defaultValue: 'FOR_APPROVAL',
      after: 'status',
    });

    // 2. Restore status enum APPROVED -> ACCEPTED
    await queryInterface.changeColumn('design_drawing_revisions', 'status', {
      type: Sequelize.ENUM('SENT', 'ACCEPTED', 'APPROVED', 'REJECTED', 'SUPERSEDED'),
      allowNull: false,
      defaultValue: 'SENT',
    });
    await queryInterface.sequelize.query(
      "UPDATE design_drawing_revisions SET status = 'ACCEPTED' WHERE status = 'APPROVED'"
    );
    await queryInterface.changeColumn('design_drawing_revisions', 'status', {
      type: Sequelize.ENUM('SENT', 'ACCEPTED', 'REJECTED', 'SUPERSEDED'),
      allowNull: false,
      defaultValue: 'SENT',
    });

    // 3. Best-effort restore of issuePurpose from stage & status
    await queryInterface.sequelize.query(
      "UPDATE design_drawing_revisions SET issuePurpose = 'AS_BUILT' WHERE stage = 'GFC'"
    );
    await queryInterface.sequelize.query(
      "UPDATE design_drawing_revisions r INNER JOIN design_drawings d ON d.id = r.drawingId SET r.issuePurpose = 'GFC' WHERE r.stage = 'APPROVAL' AND r.status = 'ACCEPTED' AND d.hasGfc = 1"
    );

    // 4. Remove new columns & FK
    const fks = await queryInterface.getForeignKeyReferencesForTable('design_drawings');
    for (const fk of fks) {
      if (fk.columnName === 'currentApprovedRevisionId') {
        await queryInterface.removeConstraint('design_drawings', fk.constraintName);
      }
    }
    await queryInterface.removeColumn('design_drawings', 'currentApprovedRevisionId');
    await queryInterface.removeColumn('design_drawings', 'currentStage');

    await queryInterface.removeColumn('design_drawing_revisions', 'revLabel');
    await queryInterface.removeColumn('design_drawing_revisions', 'stageRevNo');
    await queryInterface.removeColumn('design_drawing_revisions', 'stage');

    await queryInterface.sequelize.query(
      "UPDATE master_dropdown_values SET description = 'NO_GFC' WHERE typeCode = 'DRAWING_TYPE' AND UPPER(TRIM(name)) = 'SLD'"
    );
  },
};
