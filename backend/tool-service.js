import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { argumentSchemas, toolDefinitions, toolsByName } from './tool-definitions.js';

const defaultDataDirectory = fileURLToPath(new URL('../data/', import.meta.url));
const defaultActionLogPath = fileURLToPath(new URL('../actions_log.jsonl', import.meta.url));
const identitySchema = z.object({ caller_id: z.string().trim().min(1).max(24), role: z.enum(['teen', 'parent', 'coach']) }).strict();
const normalizeId = (value) => String(value ?? '').trim().toUpperCase();

function parseDataDate(value) {
  if (typeof value !== 'string') return null;
  let year;
  let month;
  let day;
  let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match) [, year, month, day] = match;
  else {
    match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
    if (!match) return null;
    [, day, month, year] = match;
  }
  const timestamp = Date.UTC(Number(year), Number(month) - 1, Number(day));
  const date = new Date(timestamp);
  if (date.getUTCFullYear() !== Number(year) || date.getUTCMonth() !== Number(month) - 1 || date.getUTCDate() !== Number(day)) return null;
  return { timestamp, iso: `${year}-${month}-${day}` };
}

function parseQueryDate(value) {
  if (!value) return null;
  const parsed = parseDataDate(value);
  return parsed?.iso === value ? parsed : null;
}

function dateTime(value) {
  if (typeof value !== 'string') return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function monthKey(date) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).formatToParts(date);
  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  return `${year}-${month}`;
}

function isWinterBreak(date) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const month = Number(parts.find((part) => part.type === 'month')?.value);
  const day = Number(parts.find((part) => part.type === 'day')?.value);
  return (month === 12 && day >= 30) || (month === 1 && day <= 3);
}

function error(code, message) {
  return { ok: false, error: { code, message } };
}

function readJson(directory, filename) {
  return JSON.parse(fs.readFileSync(path.join(directory, filename), 'utf8'));
}

function publicStudent(student) {
  return {
    student_id: student.student_id,
    name: String(student.name ?? '').trim(),
    grade: student.grade,
    coach_id: student.coach_id,
    status: student.status,
  };
}

function publicSession(session, canonicalStudentId) {
  return {
    session_id: session.session_id,
    student_id: canonicalStudentId,
    type: session.type,
    mentor_name: session.mentor_name,
    start: session.start,
    duration_min: session.duration_min,
    status: session.status,
    summary: session.summary_for_family || null,
  };
}

function searchText(value) {
  return String(value ?? '').toLocaleLowerCase('en-IN').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

export class ToolService {
  constructor({ dataDirectory = defaultDataDirectory, actionLogPath = defaultActionLogPath } = {}) {
    this.dataDirectory = dataDirectory;
    this.actionLogPath = actionLogPath;
    this.students = readJson(dataDirectory, 'students.json');
    this.parents = readJson(dataDirectory, 'parents.json');
    this.coaches = readJson(dataDirectory, 'coaches.json');
    this.roadmaps = readJson(dataDirectory, 'roadmaps.json');
    this.originalSessions = readJson(dataDirectory, 'sessions.json');
    this.progressLogs = readJson(dataDirectory, 'progress_logs.json');
    this.faqs = readJson(dataDirectory, 'faqs.json');
    this.meta = readJson(dataDirectory, 'meta.json');
    this.now = dateTime(this.meta.now);
    if (!this.now) throw new Error('data/meta.json must contain a valid now timestamp');
    this.sessions = structuredClone(this.originalSessions);
    this.actionEntries = this.readActionLog();
    this.nextActionNumber = this.actionEntries.reduce((highest, entry) => {
      const number = Number(String(entry.action_id ?? '').match(/(\d+)$/)?.[1] ?? 0);
      return Math.max(highest, number);
    }, 0) + 1;
    this.mutationQueue = Promise.resolve();
    this.replayReschedules();
  }

  readActionLog() {
    try {
      const contents = fs.readFileSync(this.actionLogPath, 'utf8');
      return contents.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
    } catch (readError) {
      if (readError.code === 'ENOENT') return [];
      throw new Error(`Could not read action log: ${readError.message}`);
    }
  }

  replayReschedules() {
    for (const entry of this.actionEntries) {
      if (entry.tool !== 'reschedule_session' || !entry.session_id || !dateTime(entry.new_datetime)) continue;
      const session = this.sessions.find((item) => item.session_id === entry.session_id);
      if (session) session.start = entry.new_datetime;
    }
  }

  visibleStudentIds(identity) {
    const callerId = normalizeId(identity.caller_id);
    if (identity.role === 'teen') {
      return this.students.filter((student) => normalizeId(student.student_id) === callerId).map((student) => normalizeId(student.student_id));
    }
    if (identity.role === 'parent') {
      const parent = this.parents.find((item) => normalizeId(item.parent_id) === callerId);
      if (!parent) return [];
      const parentStudentIds = new Set((parent.student_ids ?? []).map(normalizeId));
      return this.students.filter((student) => parentStudentIds.has(normalizeId(student.student_id)) && (student.parent_ids ?? []).some((id) => normalizeId(id) === callerId)).map((student) => normalizeId(student.student_id));
    }
    const coach = this.coaches.find((item) => normalizeId(item.coach_id) === callerId);
    if (!coach) return [];
    const coachStudentIds = new Set((coach.student_ids ?? []).map(normalizeId));
    return this.students.filter((student) => coachStudentIds.has(normalizeId(student.student_id)) && normalizeId(student.coach_id) === callerId).map((student) => normalizeId(student.student_id));
  }

  validateIdentity(rawIdentity) {
    const parsed = identitySchema.safeParse(rawIdentity);
    if (!parsed.success) return { error: error('invalid_request', 'Provide caller_id and a role of teen, parent, or coach.') };
    const identity = { caller_id: normalizeId(parsed.data.caller_id), role: parsed.data.role };
    const exists = identity.role === 'teen'
      ? this.students.some((student) => normalizeId(student.student_id) === identity.caller_id)
      : identity.role === 'parent'
        ? this.parents.some((parent) => normalizeId(parent.parent_id) === identity.caller_id)
        : this.coaches.some((coach) => normalizeId(coach.coach_id) === identity.caller_id);
    if (!exists) return { error: error('forbidden', 'This caller identity is not recognized for the supplied role.') };
    return { identity };
  }

  identityProfile(rawIdentity) {
    const identityResult = this.validateIdentity(rawIdentity);
    if (identityResult.error) return identityResult.error;
    const { caller_id, role } = identityResult.identity;
    const record = role === 'teen'
      ? this.findStudent(caller_id)
      : role === 'parent'
        ? this.parents.find((parent) => normalizeId(parent.parent_id) === caller_id)
        : this.coaches.find((coach) => normalizeId(coach.coach_id) === caller_id);
    return { ok: true, data: { caller_id, role, name: String(record?.name ?? '').trim(), now: this.meta.now } };
  }

  findStudent(studentId) {
    return this.students.find((student) => normalizeId(student.student_id) === normalizeId(studentId));
  }

  checkStudentAccess(identity, studentId) {
    const student = this.findStudent(studentId);
    if (!student) return { error: error('not_found', 'That student record does not exist.') };
    if (!this.visibleStudentIds(identity).includes(normalizeId(student.student_id))) return { error: error('forbidden', 'This caller is not allowed to access that student.') };
    return { student };
  }

  async execute(toolName, rawIdentity, rawArgs) {
    if (!toolsByName.has(toolName)) return error('not_found', 'That tool does not exist.');
    const identityResult = this.validateIdentity(rawIdentity);
    if (identityResult.error) return identityResult.error;
    const parsedArgs = argumentSchemas[toolName].safeParse(rawArgs);
    if (!parsedArgs.success) {
      const issue = parsedArgs.error.issues[0];
      const field = issue.path.length ? `${issue.path.join('.')}: ` : '';
      return error('invalid_request', `${field}${issue.message}`);
    }
    return this[`tool_${toolName}`](identityResult.identity, parsedArgs.data);
  }

  async tool_list_students(identity, args) {
    const visibleIds = new Set(this.visibleStudentIds(identity));
    let result = this.students.filter((student) => visibleIds.has(normalizeId(student.student_id)));
    if (args.name) {
      const query = searchText(args.name);
      result = result.filter((student) => searchText(student.name).includes(query));
    }
    return { ok: true, data: { students: result.map(publicStudent) } };
  }

  async tool_get_roadmap(identity, args) {
    const accessResult = this.checkStudentAccess(identity, args.student_id);
    if (accessResult.error) return accessResult.error;
    const roadmap = this.roadmaps.find((item) => normalizeId(item.student_id) === normalizeId(accessResult.student.student_id));
    if (!roadmap) return error('not_found', 'No roadmap is available for that student.');
    return { ok: true, data: structuredClone(roadmap) };
  }

  async tool_list_sessions(identity, args) {
    const accessResult = this.checkStudentAccess(identity, args.student_id);
    if (accessResult.error) return accessResult.error;
    const canonicalId = accessResult.student.student_id;
    let records = this.sessions.filter((session) => normalizeId(session.student_id) === normalizeId(canonicalId));
    records = records.filter((session) => dateTime(session.start));
    if (args.status === 'upcoming') records = records.filter((session) => session.status === 'scheduled' && dateTime(session.start) > this.now);
    if (args.status === 'past') records = records.filter((session) => session.status === 'completed' || dateTime(session.start) <= this.now);
    records.sort((left, right) => dateTime(left.start) - dateTime(right.start) || left.session_id.localeCompare(right.session_id));
    return { ok: true, data: { sessions: records.map((session) => publicSession(session, canonicalId)) } };
  }

  async tool_get_progress(identity, args) {
    const accessResult = this.checkStudentAccess(identity, args.student_id);
    if (accessResult.error) return accessResult.error;
    const from = args.from ? parseQueryDate(args.from) : null;
    const to = args.to ? parseQueryDate(args.to) : null;
    if ((args.from && !from) || (args.to && !to)) return error('invalid_request', 'Dates must be valid calendar dates in YYYY-MM-DD format.');
    if (from && to && from.timestamp > to.timestamp) return error('invalid_request', 'The from date must be on or before the to date.');
    const canonicalId = accessResult.student.student_id;
    const entries = this.progressLogs.map((entry) => ({ entry, parsedDate: parseDataDate(entry.date) }))
      .filter(({ entry, parsedDate }) => normalizeId(entry.student_id) === normalizeId(canonicalId) && parsedDate)
      .filter(({ parsedDate }) => (!from || parsedDate.timestamp >= from.timestamp) && (!to || parsedDate.timestamp <= to.timestamp))
      .sort((left, right) => left.parsedDate.timestamp - right.parsedDate.timestamp || String(left.entry.log_id).localeCompare(String(right.entry.log_id)))
      .map(({ entry, parsedDate }) => ({ log_id: entry.log_id, student_id: canonicalId, date: parsedDate.iso, text: entry.text }));
    return { ok: true, data: { entries } };
  }

  async tool_search_faqs(identity, args) {
    const query = searchText(args.query);
    const stopWords = new Set(['a', 'an', 'and', 'are', 'can', 'do', 'does', 'for', 'how', 'i', 'is', 'it', 'me', 'my', 'of', 'the', 'to', 'what', 'when', 'where']);
    const terms = [...new Set(query.split(' ').filter((term) => term.length > 1 && !stopWords.has(term)))];
    const ranked = this.faqs.filter((faq) => faq.audience !== 'internal' || identity.role === 'coach')
      .map((faq) => {
        const question = searchText(faq.question);
        const answer = searchText(faq.answer);
        const category = searchText(faq.category);
        const searchable = `${question} ${answer} ${category}`;
        let score = question.includes(query) ? 8 : 0;
        let matchedTerms = 0;
        for (const term of terms) {
          if (searchable.includes(term)) matchedTerms += 1;
          if (question.includes(term)) score += 5;
          if (answer.includes(term)) score += 2;
          if (category.includes(term)) score += 1;
        }
        return { faq, score, matchedTerms };
      })
      .filter(({ score, matchedTerms }) => score > 0 && (!terms.length || matchedTerms / terms.length >= 0.6))
      .sort((left, right) => right.score - left.score || String(right.faq.updated_at).localeCompare(String(left.faq.updated_at)) || String(left.faq.faq_id).localeCompare(String(right.faq.faq_id)))
      .slice(0, 10)
      .map(({ faq }) => ({ faq_id: faq.faq_id, question: faq.question, answer: faq.answer, updated_at: faq.updated_at }));
    return { ok: true, data: { results: ranked } };
  }

  async runMutation(operation) {
    const result = this.mutationQueue.then(operation, operation);
    this.mutationQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  async appendAction(entry) {
    await fsp.mkdir(path.dirname(this.actionLogPath), { recursive: true });
    await fsp.appendFile(this.actionLogPath, `${JSON.stringify(entry)}\n`, 'utf8');
    this.actionEntries.push(entry);
    this.nextActionNumber += 1;
  }

  createActionRecord(tool, identity, studentId, details) {
    const number = String(this.nextActionNumber).padStart(4, '0');
    return {
      action_id: `ACT-${number}`,
      tool,
      caller_id: identity.caller_id,
      role: identity.role,
      student_id: studentId,
      occurred_at: this.now.toISOString(),
      ...details,
    };
  }

  async tool_reschedule_session(identity, args) {
    return this.runMutation(async () => {
      const session = this.sessions.find((item) => item.session_id === args.session_id);
      if (!session) return error('not_found', 'That session could not be found.');
      const accessResult = this.checkStudentAccess(identity, session.student_id);
      if (accessResult.error) return accessResult.error;
      const currentStart = dateTime(session.start);
      const newStart = dateTime(args.new_datetime);
      if (!newStart) return error('invalid_request', 'Provide a valid ISO-8601 date and time with a timezone offset.');
      if (session.status !== 'scheduled' || !currentStart || currentStart <= this.now) return error('invalid_request', 'Only a future scheduled session can be rescheduled.');
      if (currentStart.getTime() - this.now.getTime() < 12 * 60 * 60 * 1000) return error('invalid_request', 'Rescheduling requires at least 12 hours of notice before the current session time.');
      if (newStart <= this.now) return error('invalid_request', 'The new session time must be in the future.');
      if (newStart.getTime() === currentStart.getTime()) return error('invalid_request', 'Choose a different time from the current session.');
      if (isWinterBreak(newStart)) return error('invalid_request', 'Sessions are not available during the winter break, December 30 through January 3.');
      const canonicalId = accessResult.student.student_id;
      const month = monthKey(this.now);
      const monthlyCount = this.actionEntries.filter((entry) => entry.tool === 'reschedule_session' && normalizeId(entry.student_id) === normalizeId(canonicalId) && monthKey(dateTime(entry.occurred_at) ?? this.now) === month).length;
      if (monthlyCount >= 3) return error('invalid_request', 'This student has reached the limit of three reschedules this month.');
      const duration = Number(session.duration_min) * 60 * 1000;
      const collides = this.sessions.some((other) => {
        if (other.session_id === session.session_id || normalizeId(other.student_id) !== normalizeId(canonicalId) || other.status !== 'scheduled') return false;
        const otherStart = dateTime(other.start);
        if (!otherStart) return false;
        const otherEnd = otherStart.getTime() + Number(other.duration_min) * 60 * 1000;
        return newStart.getTime() < otherEnd && otherStart.getTime() < newStart.getTime() + duration;
      });
      if (collides) return error('invalid_request', 'The new time overlaps another scheduled session for this student.');
      const action = this.createActionRecord('reschedule_session', identity, canonicalId, {
        session_id: session.session_id,
        old_datetime: session.start,
        new_datetime: args.new_datetime,
      });
      try {
        await this.appendAction(action);
      } catch {
        return error('invalid_request', 'The session change could not be recorded. Please retry.');
      }
      session.start = args.new_datetime;
      return { ok: true, data: { session: publicSession(session, canonicalId) } };
    });
  }

  async tool_escalate_to_coach(identity, args) {
    return this.runMutation(async () => {
      const accessResult = this.checkStudentAccess(identity, args.student_id);
      if (accessResult.error) return accessResult.error;
      const student = accessResult.student;
      const number = String(this.nextActionNumber).padStart(4, '0');
      const task = { task_id: `T-${number}`, student_id: student.student_id, coach_id: student.coach_id, reason: args.reason };
      const action = this.createActionRecord('escalate_to_coach', identity, student.student_id, { reason: args.reason, summary: args.summary, task_id: task.task_id });
      try {
        await this.appendAction(action);
      } catch {
        return error('invalid_request', 'The coach task could not be recorded. Please retry.');
      }
      return { ok: true, data: { task } };
    });
  }

  async tool_log_feedback(identity, args) {
    return this.runMutation(async () => {
      const accessResult = this.checkStudentAccess(identity, args.student_id);
      if (accessResult.error) return accessResult.error;
      const student = accessResult.student;
      const number = String(this.nextActionNumber).padStart(4, '0');
      const feedback = { feedback_id: `FB-${number}`, student_id: student.student_id };
      const action = this.createActionRecord('log_feedback', identity, student.student_id, { text: args.text, feedback_id: feedback.feedback_id });
      try {
        await this.appendAction(action);
      } catch {
        return error('invalid_request', 'The feedback could not be recorded. Please retry.');
      }
      return { ok: true, data: { feedback } };
    });
  }

  async reset() {
    return this.runMutation(async () => {
      try {
        await fsp.mkdir(path.dirname(this.actionLogPath), { recursive: true });
        await fsp.writeFile(this.actionLogPath, '', 'utf8');
      } catch {
        return error('invalid_request', 'The action log could not be reset. Please retry.');
      }
      this.sessions = structuredClone(this.originalSessions);
      this.actionEntries = [];
      this.nextActionNumber = 1;
      return { ok: true, data: { reset: true } };
    });
  }
}

export { toolDefinitions };