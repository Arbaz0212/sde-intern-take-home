import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import request from 'supertest';
import { createApp } from '../app.js';
import { ToolService } from '../tool-service.js';

const sampleCalls = JSON.parse(await fs.readFile(new URL('../../data/sample_calls.json', import.meta.url), 'utf8'));

let temporaryDirectory;
let actionLogPath;
let service;
let app;

beforeEach(async () => {
  temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'alcovia-service-'));
  actionLogPath = path.join(temporaryDirectory, 'actions_log.jsonl');
  service = new ToolService({ actionLogPath });
  app = createApp({ service, distDirectory: path.join(temporaryDirectory, 'dist') });
});

afterEach(async () => {
  await fs.rm(temporaryDirectory, { recursive: true, force: true });
});

function toolCall(tool, callerId, role, args) {
  return request(app).post(`/tools/${tool}`).send({ caller_id: callerId, role, args });
}

test('tool discovery returns all eight model-readable schemas', async () => {
  const response = await request(app).get('/tools');
  assert.equal(response.status, 200);
  assert.equal(response.body.tools.length, 8);
  const roadmap = response.body.tools.find((item) => item.name === 'get_roadmap');
  assert.match(roadmap.description, /authorized student/i);
  assert.deepEqual(roadmap.parameters.required, ['student_id']);
  assert.equal(roadmap.parameters.additionalProperties, false);
});

test('all supplied sample calls match their response contracts', async () => {
  for (const sampleCall of sampleCalls) {
    await service.reset();
    const { caller_id, role, args } = sampleCall.request;
    const response = await toolCall(sampleCall.tool, caller_id, role, args);
    assert.equal(response.status, 200, sampleCall.tool);
    if (sampleCall.tool === 'search_faqs') {
      assert.equal(response.body.ok, true);
      assert.deepEqual(response.body.data.results[0], sampleCall.response.data.results[0]);
      assert.ok(response.body.data.results.every((faq) => !['F020', 'F021'].includes(faq.faq_id)));
    } else {
      assert.deepEqual(response.body, sampleCall.response, sampleCall.tool);
    }
  }
});

test('built client routes serve the SPA entry point from the same origin', async () => {
  const distDirectory = path.join(temporaryDirectory, 'dist');
  await fs.mkdir(distDirectory, { recursive: true });
  await fs.writeFile(path.join(distDirectory, 'index.html'), '<!doctype html><title>Alcovia build</title>', 'utf8');
  app = createApp({ service, distDirectory });

  const root = await request(app).get('/');
  assert.equal(root.status, 200);
  assert.match(root.headers['content-type'], /text\/html/);
  assert.match(root.text, /Alcovia build/);

  const clientRoute = await request(app).get('/assistant/sessions');
  assert.equal(clientRoute.status, 200);
  assert.match(clientRoute.text, /Alcovia build/);
});

test('list_students is scoped and returns only safe student fields', async () => {
  const response = await toolCall('list_students', 'P001', 'parent', {});
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.data.students.map((student) => student.student_id), ['ST001']);
  assert.deepEqual(Object.keys(response.body.data.students[0]), ['student_id', 'name', 'grade', 'coach_id', 'status']);
  const filtered = await toolCall('list_students', 'C01', 'coach', { name: ' zoya ' });
  assert.deepEqual(filtered.body.data.students.map((student) => student.student_id), ['ST012']);
});

test('every student read enforces parent, teen, and coach relationships', async () => {
  const parentDenied = await toolCall('get_roadmap', 'P001', 'parent', { student_id: 'ST012' });
  assert.equal(parentDenied.status, 403);
  assert.equal(parentDenied.body.error.code, 'forbidden');

  const teenDenied = await toolCall('list_sessions', 'ST001', 'teen', { student_id: 'ST002' });
  assert.equal(teenDenied.status, 403);

  const coachDenied = await toolCall('get_progress', 'C01', 'coach', { student_id: 'ST009' });
  assert.equal(coachDenied.status, 403);

  const roleMismatch = await toolCall('list_students', 'ST001', 'parent', {});
  assert.equal(roleMismatch.status, 403);
});

test('roadmap and sessions return their expected records without internal notes', async () => {
  const roadmap = await toolCall('get_roadmap', 'ST001', 'teen', { student_id: 'ST001' });
  assert.equal(roadmap.status, 200);
  assert.equal(roadmap.body.data.goals.length, 2);

  const upcoming = await toolCall('list_sessions', 'ST001', 'teen', { student_id: 'ST001', status: 'upcoming' });
  assert.deepEqual(upcoming.body.data.sessions.map((session) => session.session_id), ['S001', 'S016']);
  for (const session of upcoming.body.data.sessions) {
    assert.equal('internal_note' in session, false);
    assert.equal('mentor_id' in session, false);
  }

  const past = await toolCall('list_sessions', 'ST001', 'teen', { student_id: 'ST001', status: 'past' });
  assert.ok(past.body.data.sessions.some((session) => session.session_id === 'S013'));
  assert.ok(past.body.data.sessions.every((session) => session.summary !== undefined));
});

test('progress parses mixed source date formats and applies inclusive bounds', async () => {
  const response = await toolCall('get_progress', 'P002', 'parent', {
    student_id: 'ST002', from: '2026-12-17', to: '2026-12-18',
  });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.data.entries.map((entry) => [entry.log_id, entry.date]), [
    ['L006', '2026-12-17'], ['L057', '2026-12-18'],
  ]);

  const lowerCaseSourceId = await toolCall('get_progress', 'P003', 'parent', { student_id: 'ST003' });
  assert.ok(lowerCaseSourceId.body.data.entries.some((entry) => entry.log_id === 'L010' && entry.student_id === 'ST003'));
});

test('FAQ search ranks relevant current entries and hides internal content from families', async () => {
  const sessionFaqs = await toolCall('search_faqs', 'ST004', 'teen', { query: 'how long is a mentor session' });
  assert.equal(sessionFaqs.body.data.results[0].faq_id, 'F004');

  const refunds = await toolCall('search_faqs', 'P001', 'parent', { query: 'refund policy' });
  assert.equal(refunds.body.data.results[0].faq_id, 'F018');

  const familyInternal = await toolCall('search_faqs', 'P001', 'parent', { query: 'retention discount' });
  assert.deepEqual(familyInternal.body.data.results, []);
  const coachInternal = await toolCall('search_faqs', 'C01', 'coach', { query: 'retention discount' });
  assert.equal(coachInternal.body.data.results[0].faq_id, 'F020');
});

test('invalid inputs use the documented error envelope', async () => {
  const missingArgs = await toolCall('get_roadmap', 'ST001', 'teen', {});
  assert.equal(missingArgs.status, 400);
  assert.equal(missingArgs.body.error.code, 'invalid_request');

  const badStatus = await toolCall('list_sessions', 'ST001', 'teen', { student_id: 'ST001', status: 'all' });
  assert.equal(badStatus.body.error.code, 'invalid_request');

  const reversedRange = await toolCall('get_progress', 'P012', 'parent', { student_id: 'ST012', from: '2026-12-20', to: '2026-12-01' });
  assert.equal(reversedRange.body.error.code, 'invalid_request');

  const missingStudent = await toolCall('get_roadmap', 'ST001', 'teen', { student_id: 'ST999' });
  assert.equal(missingStudent.status, 404);
  assert.equal(missingStudent.body.error.code, 'not_found');
});

test('rescheduling is persisted, visible to later calls, and replayed after restart', async () => {
  const newDateTime = '2026-12-28T17:30:00+05:30';
  const changed = await toolCall('reschedule_session', 'P014', 'parent', { session_id: 'S005', new_datetime: newDateTime });
  assert.equal(changed.status, 200);
  assert.equal(changed.body.data.session.start, newDateTime);

  const later = await toolCall('list_sessions', 'P014', 'parent', { student_id: 'ST014', status: 'upcoming' });
  assert.equal(later.body.data.sessions.find((session) => session.session_id === 'S005').start, newDateTime);

  const loggedLines = (await fs.readFile(actionLogPath, 'utf8')).trim().split(/\r?\n/);
  assert.equal(loggedLines.length, 1);
  assert.equal(JSON.parse(loggedLines[0]).tool, 'reschedule_session');

  const restartedService = new ToolService({ actionLogPath });
  const restarted = await restartedService.execute('list_sessions', { caller_id: 'P014', role: 'parent' }, { student_id: 'ST014', status: 'upcoming' });
  assert.equal(restarted.data.sessions.find((session) => session.session_id === 'S005').start, newDateTime);
});

test('rescheduling refuses unauthorized, short-notice, overlapping, and winter-break changes', async () => {
  const unauthorized = await toolCall('reschedule_session', 'P001', 'parent', { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' });
  assert.equal(unauthorized.status, 403);

  const shortNotice = await toolCall('reschedule_session', 'P008', 'parent', { session_id: 'S007', new_datetime: '2026-12-22T17:00:00+05:30' });
  assert.equal(shortNotice.body.error.code, 'invalid_request');

  const overlap = await toolCall('reschedule_session', 'P001', 'parent', { session_id: 'S001', new_datetime: '2027-01-05T17:30:00+05:30' });
  assert.match(overlap.body.error.message, /overlaps/i);

  const winterBreak = await toolCall('reschedule_session', 'P014', 'parent', { session_id: 'S005', new_datetime: '2026-12-31T17:30:00+05:30' });
  assert.match(winterBreak.body.error.message, /winter break/i);
  await assert.rejects(fs.access(actionLogPath));
});

test('reschedule monthly limit is concurrency-safe', async () => {
  const dates = ['2026-12-26T17:30:00+05:30', '2026-12-27T17:30:00+05:30', '2027-01-05T17:30:00+05:30', '2027-01-06T17:30:00+05:30'];
  const results = await Promise.all(dates.map((new_datetime) => toolCall('reschedule_session', 'P014', 'parent', { session_id: 'S005', new_datetime })));
  assert.equal(results.filter((result) => result.status === 200).length, 3);
  assert.equal(results.filter((result) => result.body.error?.code === 'invalid_request').length, 1);
  const lines = (await fs.readFile(actionLogPath, 'utf8')).trim().split(/\r?\n/);
  assert.equal(lines.length, 3);
});

test('coach escalation and feedback append actions without sending notifications', async () => {
  const task = await toolCall('escalate_to_coach', 'P009', 'parent', { student_id: 'ST009', reason: 'mentor_change', summary: 'Please discuss the schedule with the family.' });
  assert.equal(task.body.data.task.coach_id, 'C02');
  assert.equal(task.body.data.task.task_id, 'T-0001');

  const feedback = await toolCall('log_feedback', 'ST010', 'teen', { student_id: 'ST010', text: 'The workshop moved too quickly for me.' });
  assert.equal(feedback.body.data.feedback.feedback_id, 'FB-0002');
  const entries = (await fs.readFile(actionLogPath, 'utf8')).trim().split(/\r?\n/).map((line) => JSON.parse(line));
  assert.deepEqual(entries.map((entry) => entry.tool), ['escalate_to_coach', 'log_feedback']);
});

test('reset restores original session data and clears only the action log', async () => {
  await toolCall('reschedule_session', 'P014', 'parent', { session_id: 'S005', new_datetime: '2026-12-28T17:30:00+05:30' });
  const reset = await request(app).post('/reset').send({});
  assert.equal(reset.body.ok, true);
  assert.equal(await fs.readFile(actionLogPath, 'utf8'), '');

  const sessions = await toolCall('list_sessions', 'P014', 'parent', { student_id: 'ST014', status: 'upcoming' });
  assert.equal(sessions.body.data.sessions.find((session) => session.session_id === 'S005').start, '2026-12-29T16:30:00+05:30');
});

test('production identity comes from trusted headers, not request-body identity', async () => {
  app = createApp({ service, distDirectory: path.join(temporaryDirectory, 'dist'), trustedIdentityHeaders: true });
  const missingIdentity = await request(app).post('/tools/list_students').send({ caller_id: 'P001', role: 'parent', args: {} });
  assert.equal(missingIdentity.status, 403);

  const profile = await request(app).get('/session')
    .set('x-authenticated-caller-id', 'P012')
    .set('x-authenticated-role', 'parent');
  assert.deepEqual(profile.body.data, { caller_id: 'P012', role: 'parent', name: 'Imran Farooqui', now: '2026-12-21T10:00:00+05:30' });

  const progress = await request(app).post('/tools/get_progress')
    .set('x-authenticated-caller-id', 'P012')
    .set('x-authenticated-role', 'parent')
    .send({ caller_id: 'P001', role: 'parent', args: { student_id: 'ST012' } });
  assert.equal(progress.status, 200);

  const spoofed = await request(app).post('/tools/get_progress')
    .set('x-authenticated-caller-id', 'P001')
    .set('x-authenticated-role', 'parent')
    .send({ caller_id: 'P012', role: 'parent', args: { student_id: 'ST012' } });
  assert.equal(spoofed.status, 403);
});

test('production reset requires an administrative token', async () => {
  app = createApp({ service, distDirectory: path.join(temporaryDirectory, 'dist'), trustedIdentityHeaders: true, resetToken: 'test-secret' });
  const denied = await request(app).post('/reset').send({});
  assert.equal(denied.status, 403);
  const reset = await request(app).post('/reset').set('x-admin-reset-token', 'test-secret').send({});
  assert.equal(reset.status, 200);
});