// End-to-end HTTP + MySQL test for Design & Drawings revision flow (Approval -> GFC -> As-built).
// Run: node tests/designDrawingRevisionFlow.test.js
require('dotenv').config();
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const assert = require('node:assert/strict');

const db = require('../models');
const routes = require('../routes');
const { access_jwt_secret } = require('../config/config');

async function run() {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(routes);

  const server = app.listen(0);
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}/api/designDrawings`;

  const admin = await db.User.findOne({ where: { active: true }, order: [['id', 'ASC']] });
  assert.ok(admin, 'Expected at least one active user in database');

  // Prefer Admin user if available
  const adminUser =
    (await db.User.findOne({
      where: { active: true },
      include: [{ association: 'roleDetails', where: { name: 'Admin' }, required: true }],
    })) || admin;

  const prospect = await db.Prospect.findOne({
    include: [
      {
        association: 'project',
        required: false,
        include: [{ association: 'towers', required: false }],
      },
    ],
    order: [['id', 'ASC']],
  });
  assert.ok(prospect, 'Expected at least one prospect in database');

  const companyId = prospect.companyId;
  const firstTower = prospect.project?.[0]?.towers?.[0]?.towerName || 'All towers';

  const token = jwt.sign({ id: adminUser.id }, access_jwt_secret, { expiresIn: '15m' });
  const auth = { Authorization: `Bearer ${token}` };

  const createdDrawingIds = [];
  const createdFileIds = [];

  const trackFiles = (drawing) => {
    for (const r of drawing.revisions || []) {
      if (r.pdf?.id) createdFileIds.push(r.pdf.id);
      if (r.dwg?.id) createdFileIds.push(r.dwg.id);
    }
  };

  const makeRevisionForm = ({ title, changeNotes, keepDwg = false, extra = {} }) => {
    const fd = new FormData();
    if (companyId) fd.append('companyId', String(companyId));
    fd.append('title', title);
    if (changeNotes !== undefined) fd.append('changeNotes', changeNotes);
    fd.append('keepDwg', keepDwg ? 'true' : 'false');
    for (const [k, v] of Object.entries(extra)) fd.append(k, v);
    fd.append('pdf', new Blob([Buffer.from(`%PDF-1.4 ${title}`)], { type: 'application/pdf' }), `${title}.pdf`);
    return fd;
  };

  try {
    // 0. Check meta no longer returns hasGfc
    let res = await fetch(`${base}/meta`, { headers: auth });
    assert.equal(res.status, 200);
    let body = await res.json();
    assert.ok(body.data.drawingTypes.some((t) => t.name === 'Detector layout'));
    assert.ok(body.data.drawingTypes.some((t) => t.name === 'SLD'));
    assert.equal(body.data.drawingTypes.every((t) => !('hasGfc' in t)), true);

    // ------------------------------------------------------------------
    // 1. Walk the PDF example: Detector layout, R1..R3 -> GFC -> GFC-R1..GFC-R3 -> As-built
    // ------------------------------------------------------------------
    const batchFd = new FormData();
    if (companyId) batchFd.append('companyId', String(companyId));
    batchFd.append('prospectId', String(prospect.id));
    batchFd.append('tower', firstTower);
    batchFd.append('drawingType', 'Detector layout');
    batchFd.append('changeNotes', 'Initial upload');
    batchFd.append(
      'entries',
      JSON.stringify([
        {
          title: 'Detector layout – Typical floor',
          levelType: 'Typical floor',
          drawingNo: `TEST-FLOW-${Date.now()}-DL`,
        },
      ])
    );
    batchFd.append('pdf_0', new Blob([Buffer.from('%PDF-1.4 R1')], { type: 'application/pdf' }), 'r1.pdf');
    batchFd.append('dwg_0', new Blob([Buffer.from('AC1027 DWG R1')], { type: 'application/acad' }), 'r1.dwg');

    res = await fetch(`${base}/drawings/batch`, { method: 'POST', headers: auth, body: batchFd });
    body = await res.json();
    assert.equal(res.status, 201, JSON.stringify(body));

    let drawing = body.data[0];
    createdDrawingIds.push(drawing.id);
    trackFiles(drawing);

    assert.equal(drawing.currentStage, 'APPROVAL');
    assert.equal(drawing.currentApprovedRevisionId, null);
    assert.equal(drawing.revisions[0].revLabel, 'R1');
    assert.equal(drawing.revisions[0].stage, 'APPROVAL');
    assert.equal(drawing.revisions[0].stageRevNo, 1);
    assert.equal(drawing.revisions[0].status, 'SENT');

    // Reject without reason -> 400
    res = await fetch(`${base}/drawings/${drawing.id}/reject`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId, reason: '   ' }),
    });
    assert.equal(res.status, 400, 'Reject without reason must fail');

    // Step 1: R1 rejected
    res = await fetch(`${base}/drawings/${drawing.id}/reject`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId, reason: 'Move detectors near the lift lobby' }),
    });
    body = await res.json();
    assert.equal(res.status, 200, JSON.stringify(body));
    drawing = body.data;
    assert.equal(drawing.currentStage, 'APPROVAL');
    assert.equal(drawing.currentApprovedRevisionId, null);
    assert.equal(drawing.revisions[0].status, 'REJECTED');

    // Cannot approve or reject a rejected revision -> 409
    res = await fetch(`${base}/drawings/${drawing.id}/approve`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId }),
    });
    assert.equal(res.status, 409);

    // Revision after R1 without change notes -> 400
    res = await fetch(`${base}/drawings/${drawing.id}/revise`, {
      method: 'POST',
      headers: auth,
      body: makeRevisionForm({ title: 'Detector layout – Typical floor', changeNotes: '   ' }),
    });
    assert.equal(res.status, 400, 'Revision after R1 without change notes must fail');

    // Removed field issuePurpose must be rejected -> 400
    res = await fetch(`${base}/drawings/${drawing.id}/revise`, {
      method: 'POST',
      headers: auth,
      body: makeRevisionForm({
        title: 'Detector layout – Typical floor',
        changeNotes: 'Attempt removed field',
        extra: { issuePurpose: 'AS_BUILT' },
      }),
    });
    assert.equal(res.status, 400, 'Removed field issuePurpose must be rejected');

    // Step 2: R2 sent -> R2 rejected
    res = await fetch(`${base}/drawings/${drawing.id}/revise`, {
      method: 'POST',
      headers: auth,
      body: makeRevisionForm({
        title: 'Detector layout – Typical floor',
        changeNotes: 'Moved detectors near lift lobby',
        keepDwg: true,
      }),
    });
    body = await res.json();
    assert.equal(res.status, 201, JSON.stringify(body));
    drawing = body.data;
    trackFiles(drawing);
    assert.equal(drawing.revisions[0].status, 'REJECTED');
    assert.equal(drawing.revisions[1].revLabel, 'R2');
    assert.equal(drawing.revisions[1].stage, 'APPROVAL');
    assert.equal(drawing.revisions[1].stageRevNo, 2);
    assert.equal(drawing.revisions[1].status, 'SENT');

    res = await fetch(`${base}/drawings/${drawing.id}/reject`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId, reason: 'Add detectors in the shaft' }),
    });
    assert.equal(res.status, 200);

    // Step 3: R3 sent -> R3 approved (moves to GFC, R3 is current approved drawing)
    res = await fetch(`${base}/drawings/${drawing.id}/revise`, {
      method: 'POST',
      headers: auth,
      body: makeRevisionForm({
        title: 'Detector layout – Typical floor',
        changeNotes: 'Added detectors in the shaft',
        keepDwg: true,
      }),
    });
    body = await res.json();
    assert.equal(res.status, 201, JSON.stringify(body));
    drawing = body.data;
    trackFiles(drawing);
    assert.equal(drawing.revisions[2].revLabel, 'R3');

    // Removed field issueAsGfc must be rejected -> 400
    res = await fetch(`${base}/drawings/${drawing.id}/approve`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId, issueAsGfc: true }),
    });
    assert.equal(res.status, 400, 'Removed field issueAsGfc must be rejected');

    res = await fetch(`${base}/drawings/${drawing.id}/approve`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId, remarks: 'Approved for GFC' }),
    });
    body = await res.json();
    assert.equal(res.status, 200, JSON.stringify(body));
    drawing = body.data;
    const r3Id = drawing.revisions[2].id;
    assert.equal(drawing.currentStage, 'GFC');
    assert.equal(drawing.revisions[2].status, 'APPROVED');
    assert.equal(drawing.currentApprovedRevisionId, r3Id);
    assert.equal(drawing.currentApprovedRevision.revLabel, 'R3');

    // Step 4: GFC-R1 sent (numbering restarts at 1!) -> rejected (R3 stays current approved!)
    res = await fetch(`${base}/drawings/${drawing.id}/revise`, {
      method: 'POST',
      headers: auth,
      body: makeRevisionForm({
        title: 'Detector layout – Typical floor',
        changeNotes: '2 detectors moved on site',
        keepDwg: true,
      }),
    });
    body = await res.json();
    assert.equal(res.status, 201, JSON.stringify(body));
    drawing = body.data;
    trackFiles(drawing);
    assert.equal(drawing.currentStage, 'GFC');
    assert.equal(drawing.currentApprovedRevisionId, r3Id, 'Pending GFC-R1 must NOT replace R3');
    assert.equal(drawing.revisions[3].revLabel, 'GFC-R1');
    assert.equal(drawing.revisions[3].stage, 'GFC');
    assert.equal(drawing.revisions[3].stageRevNo, 1);

    res = await fetch(`${base}/drawings/${drawing.id}/reject`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId, reason: 'Update the cable route' }),
    });
    body = await res.json();
    assert.equal(res.status, 200);
    drawing = body.data;
    assert.equal(drawing.currentStage, 'GFC');
    assert.equal(drawing.currentApprovedRevisionId, r3Id, 'Rejected GFC-R1 must NOT replace R3');

    // Step 5: GFC-R2 sent -> rejected (R3 still current approved)
    res = await fetch(`${base}/drawings/${drawing.id}/revise`, {
      method: 'POST',
      headers: auth,
      body: makeRevisionForm({
        title: 'Detector layout – Typical floor',
        changeNotes: 'Updated cable route',
        keepDwg: true,
      }),
    });
    body = await res.json();
    assert.equal(res.status, 201, JSON.stringify(body));
    drawing = body.data;
    trackFiles(drawing);
    assert.equal(drawing.revisions[4].revLabel, 'GFC-R2');
    assert.equal(drawing.currentApprovedRevisionId, r3Id);

    res = await fetch(`${base}/drawings/${drawing.id}/reject`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId, reason: 'Mark the new hooter' }),
    });
    assert.equal(res.status, 200);

    // Step 6: GFC-R3 sent -> approved (moves to As-built; GFC-R3 becomes current approved)
    res = await fetch(`${base}/drawings/${drawing.id}/revise`, {
      method: 'POST',
      headers: auth,
      body: makeRevisionForm({
        title: 'Detector layout – Typical floor',
        changeNotes: 'Marked the new hooter',
        keepDwg: true,
      }),
    });
    body = await res.json();
    assert.equal(res.status, 201, JSON.stringify(body));
    drawing = body.data;
    trackFiles(drawing);
    assert.equal(drawing.revisions[5].revLabel, 'GFC-R3');
    assert.equal(drawing.currentApprovedRevisionId, r3Id);

    res = await fetch(`${base}/drawings/${drawing.id}/approve`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId, remarks: 'Final as-built approved' }),
    });
    body = await res.json();
    assert.equal(res.status, 200, JSON.stringify(body));
    drawing = body.data;
    const gfcR3Id = drawing.revisions[5].id;
    assert.equal(drawing.currentStage, 'AS_BUILT');
    assert.equal(drawing.currentApprovedRevisionId, gfcR3Id);
    assert.equal(drawing.currentApprovedRevision.revLabel, 'GFC-R3');

    // Create revision refused on As-built -> 409
    res = await fetch(`${base}/drawings/${drawing.id}/revise`, {
      method: 'POST',
      headers: auth,
      body: makeRevisionForm({
        title: 'Detector layout – Typical floor',
        changeNotes: 'Should be blocked on As-built',
      }),
    });
    assert.equal(res.status, 409, 'Create revision must be refused on As-built');

    // Approve / reject refused on As-built -> 409
    res = await fetch(`${base}/drawings/${drawing.id}/approve`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId }),
    });
    assert.equal(res.status, 409);

    // ------------------------------------------------------------------
    // 2. Verify SLD follows the exact same flow & SENT revision supersedes properly
    // ------------------------------------------------------------------
    const sldFd = new FormData();
    if (companyId) sldFd.append('companyId', String(companyId));
    sldFd.append('prospectId', String(prospect.id));
    sldFd.append('tower', firstTower);
    sldFd.append('drawingType', 'SLD');
    sldFd.append('changeNotes', 'Initial SLD');
    sldFd.append(
      'entries',
      JSON.stringify([
        {
          title: 'Fire alarm SLD',
          levelType: 'All floors',
          drawingNo: `TEST-FLOW-${Date.now()}-SLD`,
        },
      ])
    );
    sldFd.append('pdf_0', new Blob([Buffer.from('%PDF-1.4 SLD R1')], { type: 'application/pdf' }), 'sld-r1.pdf');

    res = await fetch(`${base}/drawings/batch`, { method: 'POST', headers: auth, body: sldFd });
    body = await res.json();
    assert.equal(res.status, 201, JSON.stringify(body));
    let sld = body.data[0];
    createdDrawingIds.push(sld.id);
    trackFiles(sld);
    const sldR1Id = sld.revisions[0].id;

    // Revise while R1 is SENT -> R1 becomes SUPERSEDED, R2 is SENT
    res = await fetch(`${base}/drawings/${sld.id}/revise`, {
      method: 'POST',
      headers: auth,
      body: makeRevisionForm({ title: 'Fire alarm SLD', changeNotes: 'Added repeater panel' }),
    });
    body = await res.json();
    assert.equal(res.status, 201, JSON.stringify(body));
    sld = body.data;
    trackFiles(sld);
    assert.equal(sld.revisions[0].status, 'SUPERSEDED');
    assert.equal(sld.revisions[1].revLabel, 'R2');

    // Stale revisionId (superseded R1) cannot be approved -> 409
    res = await fetch(`${base}/drawings/${sld.id}/approve`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId, revisionId: sldR1Id }),
    });
    assert.equal(res.status, 409);

    // Approve SLD R2 -> moves to GFC
    res = await fetch(`${base}/drawings/${sld.id}/approve`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId }),
    });
    body = await res.json();
    assert.equal(res.status, 200);
    sld = body.data;
    assert.equal(sld.currentStage, 'GFC');
    assert.equal(sld.currentApprovedRevision.revLabel, 'R2');

    // Create SLD GFC-R1 -> approve -> As-built
    res = await fetch(`${base}/drawings/${sld.id}/revise`, {
      method: 'POST',
      headers: auth,
      body: makeRevisionForm({ title: 'Fire alarm SLD', changeNotes: 'Final loop count updated' }),
    });
    body = await res.json();
    assert.equal(res.status, 201);
    sld = body.data;
    trackFiles(sld);
    assert.equal(sld.revisions[2].revLabel, 'GFC-R1');

    res = await fetch(`${base}/drawings/${sld.id}/approve`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId }),
    });
    body = await res.json();
    assert.equal(res.status, 200);
    sld = body.data;
    assert.equal(sld.currentStage, 'AS_BUILT');
    assert.equal(sld.currentApprovedRevision.revLabel, 'GFC-R1');

    console.log('ALL DESIGN DRAWING NEW REVISION FLOW TESTS PASSED!');
  } finally {
    if (createdDrawingIds.length) {
      await db.ActivityLog.destroy({
        where: {
          action: ['DRAWING_UPLOADED', 'DRAWING_REVISED', 'DRAWING_APPROVED', 'DRAWING_REJECTED'],
          details: { [db.Sequelize.Op.like]: '%TEST-FLOW-%' },
        },
      });
      await db.DesignDrawing.destroy({ where: { id: createdDrawingIds } });
    }
    if (createdFileIds.length) {
      await db.DesignDrawingFile.destroy({ where: { id: [...new Set(createdFileIds)] } });
    }
    server.close();
    await db.sequelize.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
