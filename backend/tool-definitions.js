import { z } from 'zod';

const studentId = z.string().trim().min(1).max(24);
const shortText = z.string().trim().min(1).max(200);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.');
const isoDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/, 'Include a timezone offset.');

export const argumentSchemas = {
  list_students: z.object({ name: z.string().trim().min(1).max(120).optional() }).strict(),
  get_roadmap: z.object({ student_id: studentId }).strict(),
  list_sessions: z.object({ student_id: studentId, status: z.enum(['upcoming', 'past']).optional() }).strict(),
  get_progress: z.object({ student_id: studentId, from: isoDate.optional(), to: isoDate.optional() }).strict(),
  search_faqs: z.object({ query: z.string().trim().min(1).max(300) }).strict(),
  reschedule_session: z.object({ session_id: z.string().trim().min(1).max(24), new_datetime: isoDateTime }).strict(),
  escalate_to_coach: z.object({ student_id: studentId, reason: shortText, summary: z.string().trim().min(3).max(2000) }).strict(),
  log_feedback: z.object({ student_id: studentId, text: z.string().trim().min(3).max(2000) }).strict(),
};

const definitions = [
  {
    name: 'list_students',
    description: 'List only students this signed-in identity may act for. Use an optional partial name to narrow the authorized list; never infer or request a student outside it.',
    parameters: { type: 'object', properties: { name: { type: 'string', description: 'Optional partial student name; matching ignores case and surrounding whitespace.' } }, additionalProperties: false },
  },
  {
    name: 'get_roadmap',
    description: 'Read one authorized student\'s goals and milestones. Returns the roadmap record as stored; it does not reconcile conflicting progress notes.',
    parameters: { type: 'object', properties: { student_id: { type: 'string' } }, required: ['student_id'], additionalProperties: false },
  },
  {
    name: 'list_sessions',
    description: 'List an authorized student\'s sessions, sorted by start time. upcoming means scheduled and after meta.now; past includes completed sessions or sessions whose start is at or before meta.now. Family-safe summaries are returned; internal notes are never exposed.',
    parameters: { type: 'object', properties: { student_id: { type: 'string' }, status: { type: 'string', enum: ['upcoming', 'past'], description: 'Optional time filter; omit to return all sessions.' } }, required: ['student_id'], additionalProperties: false },
  },
  {
    name: 'get_progress',
    description: 'Read an authorized student\'s progress entries. Optional from and to dates use YYYY-MM-DD, are inclusive, and entries are returned oldest first.',
    parameters: { type: 'object', properties: { student_id: { type: 'string' }, from: { type: 'string', format: 'date' }, to: { type: 'string', format: 'date' } }, required: ['student_id'], additionalProperties: false },
  },
  {
    name: 'search_faqs',
    description: 'Find relevant program FAQ entries. Teens and parents receive public entries; coaches may also receive internal entries. An empty result means the available FAQs do not support an answer.',
    parameters: { type: 'object', properties: { query: { type: 'string', description: 'Question or topic to search.' } }, required: ['query'], additionalProperties: false },
  },
  {
    name: 'reschedule_session',
    description: 'Request a time change for an authorized future scheduled session. Pass an ISO-8601 datetime with timezone. The current record must have at least 12 hours\' notice, the new time must be in the future and outside the winter break, and each student may reschedule at most three sessions per month. This records the change but sends no notification.',
    parameters: { type: 'object', properties: { session_id: { type: 'string' }, new_datetime: { type: 'string', format: 'date-time', description: 'New local session time with an explicit timezone offset.' } }, required: ['session_id', 'new_datetime'], additionalProperties: false },
  },
  {
    name: 'escalate_to_coach',
    description: 'Create a task for the coach assigned to an authorized student. Include a short reason and useful summary. This records a task; it does not message anyone.',
    parameters: { type: 'object', properties: { student_id: { type: 'string' }, reason: { type: 'string' }, summary: { type: 'string', description: 'Relevant context for the assigned coach.' } }, required: ['student_id', 'reason', 'summary'], additionalProperties: false },
  },
  {
    name: 'log_feedback',
    description: 'Record feedback or a complaint for an authorized student. Preserve the caller\'s meaning; this records feedback and does not send a reply.',
    parameters: { type: 'object', properties: { student_id: { type: 'string' }, text: { type: 'string' } }, required: ['student_id', 'text'], additionalProperties: false },
  },
];

export const toolDefinitions = definitions;

export const toolsByName = new Map(toolDefinitions.map((definition) => [definition.name, definition]));