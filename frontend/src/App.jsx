import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight, BookOpen, CalendarDays, Check, ChevronDown, CircleHelp, Compass,
  FileText, LifeBuoy, LoaderCircle, MessageCircle, MessageSquareText, RotateCcw,
  Search, Send, Sparkles, UserRound, UsersRound, X,
} from 'lucide-react';
import { callTool, getSession, resetData } from './api.js';

const IDENTITIES = [
  { key: 'P001', caller_id: 'P001', role: 'parent', label: 'Sunita Verma' },
  { key: 'ST001', caller_id: 'ST001', role: 'teen', label: 'Ishaan Verma' },
  { key: 'P012', caller_id: 'P012', role: 'parent', label: 'Imran Farooqui' },
  { key: 'P014', caller_id: 'P014', role: 'parent', label: "Joseph D'Souza" },
  { key: 'P009', caller_id: 'P009', role: 'parent', label: 'Ritika Gupta' },
  { key: 'ST010', caller_id: 'ST010', role: 'teen', label: 'Saanvi Reddy' },
  { key: 'C01', caller_id: 'C01', role: 'coach', label: 'Ritu Saxena' },
  { key: 'P007', caller_id: 'P007', role: 'parent', label: 'Divya Nair' },
];

const NAV_ITEMS = [
  { id: 'assistant', label: 'Assistant', icon: MessageCircle },
  { id: 'roadmap', label: 'Roadmap', icon: Compass },
  { id: 'sessions', label: 'Sessions', icon: CalendarDays },
  { id: 'progress', label: 'Progress', icon: FileText },
  { id: 'faqs', label: 'Program FAQs', icon: CircleHelp },
];

const VIEW_INFO = {
  roadmap: { title: 'The roadmap', subtitle: 'A clear view of goals and the next steps.' },
  sessions: { title: 'Sessions', subtitle: 'Upcoming and past time with your mentor.' },
  progress: { title: 'Progress notes', subtitle: 'A timeline of the work that has been logged.' },
  faqs: { title: 'Program answers', subtitle: 'Find an answer in Alcovia’s program guidance.' },
};

function studentName(students, studentId) {
  return students.find((student) => student.student_id === studentId)?.name ?? 'your student';
}

function formatDate(value, options = { month: 'short', day: 'numeric' }) {
  if (!value) return 'Date unavailable';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...options }).format(date);
}

function formatTime(value) {
  if (!value) return 'Time unavailable';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(date);
}

function getPromptTool(prompt) {
  const text = prompt.toLowerCase();
  if (text.includes('roadmap') || text.includes('milestone') || text.includes('goal')) return 'get_roadmap';
  if (text.includes('progress') || text.includes('completed') || text.includes('last week')) return 'get_progress';
  if (text.includes('session') || text.includes('mentor') || text.includes('schedule')) return 'list_sessions';
  return 'search_faqs';
}

function describeResult(tool, data) {
  if (tool === 'get_roadmap') {
    const milestones = data.goals.flatMap((goal) => goal.milestones);
    const remaining = milestones.filter((item) => item.status !== 'done').length;
    return `I found ${data.goals.length} goals, with ${remaining} milestones still in progress or to start.`;
  }
  if (tool === 'list_sessions') {
    const next = data.sessions[0];
    return next ? `The next session is ${formatDate(next.start, { weekday: 'long', month: 'long', day: 'numeric' })} at ${formatTime(next.start)}.` : 'There are no sessions in this result.';
  }
  if (tool === 'get_progress') return `I found ${data.entries.length} progress ${data.entries.length === 1 ? 'entry' : 'entries'} for that period.`;
  if (tool === 'search_faqs') return data.results.length ? `I found ${data.results.length} relevant program answer${data.results.length === 1 ? '' : 's'}.` : 'I could not find a matching answer in the available FAQs.';
  return 'Here is what I found.';
}

function ToolData({ tool, data, onReschedule }) {
  if (!data) return null;
  if (tool === 'get_roadmap') return (
    <div className="tool-result roadmap-result">
      {data.goals.map((goal) => <section className="goal-block" key={goal.goal_id}>
        <div className="goal-heading"><span>{goal.title}</span><small>{goal.milestones.filter((item) => item.status === 'done').length}/{goal.milestones.length} done</small></div>
        {goal.milestones.map((milestone) => <div className="milestone-row" key={milestone.milestone_id}>
          <span className={`status-mark status-${milestone.status}`} aria-label={milestone.status}>{milestone.status === 'done' ? <Check size={13} /> : null}</span>
          <span className="milestone-title">{milestone.title}</span><time>{formatDate(milestone.due_date)}</time>
        </div>)}
      </section>)}
    </div>
  );
  if (tool === 'list_sessions') return (
    <div className="tool-result session-result">
      {data.sessions.map((session) => <article className="session-row" key={session.session_id}>
        <div className="session-date"><strong>{formatDate(session.start, { day: '2-digit' })}</strong><span>{formatDate(session.start, { month: 'short' })}</span></div>
        <div className="session-details"><strong>{session.mentor_name}</strong><span>{formatTime(session.start)} · {session.duration_min} min</span></div>
        <span className={`session-status status-label-${session.status}`}>{session.status.replace('_', ' ')}</span>
        {session.status === 'scheduled' && <button className="icon-button row-action" type="button" title="Reschedule session" aria-label="Reschedule session" onClick={() => onReschedule(session)}><CalendarDays size={16} /></button>}
      </article>)}
      {!data.sessions.length && <p className="empty-result">No sessions found for that filter.</p>}
    </div>
  );
  if (tool === 'get_progress') return (
    <div className="tool-result progress-result">
      {data.entries.map((entry) => <article className="progress-row" key={entry.log_id}><time>{formatDate(entry.date, { month: 'short', day: 'numeric' })}</time><p>{entry.text}</p></article>)}
      {!data.entries.length && <p className="empty-result">No progress entries in this date range.</p>}
    </div>
  );
  if (tool === 'search_faqs') return (
    <div className="tool-result faq-result">
      {data.results.map((faq) => <article className="faq-answer" key={faq.faq_id}><h3>{faq.question}</h3><p>{faq.answer}</p><small>Updated {formatDate(faq.updated_at, { month: 'long', day: 'numeric', year: 'numeric' })}</small></article>)}
      {!data.results.length && <p className="empty-result">No matching FAQs were found.</p>}
    </div>
  );
  return null;
}

function ActionDialog({ action, identity, studentId, sessions, onClose, onDone }) {
  const availableSessions = sessions.filter((session) => session.status === 'scheduled');
  const [values, setValues] = useState({ session_id: availableSessions[0]?.session_id ?? '', new_datetime: '', reason: 'mentor_change', summary: '', text: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const title = action === 'reschedule' ? 'Move a session' : action === 'escalate' ? 'Ask your coach for help' : 'Send feedback';
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    const args = action === 'reschedule'
      ? { session_id: values.session_id, new_datetime: `${values.new_datetime}:00+05:30` }
      : action === 'escalate'
        ? { student_id: studentId, reason: values.reason, summary: values.summary }
        : { student_id: studentId, text: values.text };
    const tool = action === 'reschedule' ? 'reschedule_session' : action === 'escalate' ? 'escalate_to_coach' : 'log_feedback';
    const result = await callTool(tool, identity, args);
    setBusy(false);
    if (!result.ok) { setError(result.error.message); return; }
    onDone(tool, result.data);
  };

  return <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <section className="action-dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
      <div className="dialog-top"><div><span className="eyebrow">ALCOVIA SUPPORT</span><h2 id="dialog-title">{title}</h2></div><button className="icon-button" type="button" onClick={onClose} aria-label="Close dialog"><X size={18} /></button></div>
      <form onSubmit={submit}>
        {action === 'reschedule' && <>
          {availableSessions.length ? <label>Session<select value={values.session_id} onChange={(event) => setValues({ ...values, session_id: event.target.value })} required>{availableSessions.map((session) => <option value={session.session_id} key={session.session_id}>{session.mentor_name} · {formatDate(session.start, { month: 'short', day: 'numeric' })}</option>)}</select></label> : <p className="empty-result">No future scheduled sessions are available for this account.</p>}
          <label>New date and time (IST)<input type="datetime-local" value={values.new_datetime} onChange={(event) => setValues({ ...values, new_datetime: event.target.value })} required /></label>
          <p className="form-hint">The service checks notice, availability, and the student's reschedule limit before recording the change.</p>
        </>}
        {action === 'escalate' && <>
          <label>Reason<select value={values.reason} onChange={(event) => setValues({ ...values, reason: event.target.value })}><option value="mentor_change">Mentor change</option><option value="schedule">Schedule support</option><option value="student_wellbeing">Student wellbeing</option><option value="other">Other</option></select></label>
          <label>What should the coach know?<textarea value={values.summary} onChange={(event) => setValues({ ...values, summary: event.target.value })} minLength={8} maxLength={1000} placeholder="Share the context and what would help next." required /></label>
        </>}
        {action === 'feedback' && <label>Your feedback<textarea value={values.text} onChange={(event) => setValues({ ...values, text: event.target.value })} minLength={3} maxLength={1000} placeholder="Tell us what happened or what could be better." required /></label>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-actions"><button className="secondary-button" type="button" onClick={onClose}>Cancel</button><button className="primary-button" type="submit" disabled={busy || (action === 'reschedule' && !availableSessions.length)}>{busy ? <LoaderCircle className="spin" size={16} /> : <ArrowUpRight size={16} />}{busy ? 'Sending' : action === 'reschedule' ? 'Request change' : action === 'escalate' ? 'Send to coach' : 'Submit feedback'}</button></div>
      </form>
    </section>
  </div>;
}

export default function App() {
  const [identityKey, setIdentityKey] = useState('P001');
  const [productionIdentity, setProductionIdentity] = useState(null);
  const [identityError, setIdentityError] = useState('');
  const [serviceNow, setServiceNow] = useState('');
  const identity = useMemo(() => import.meta.env.DEV ? (IDENTITIES.find((item) => item.key === identityKey) ?? IDENTITIES[0]) : productionIdentity, [identityKey, productionIdentity]);
  const [students, setStudents] = useState([]);
  const [studentId, setStudentId] = useState('');
  const [view, setView] = useState('assistant');
  const [pageData, setPageData] = useState(null);
  const [pageError, setPageError] = useState('');
  const [pageBusy, setPageBusy] = useState(false);
  const [sessionStatus, setSessionStatus] = useState('upcoming');
  const [progressFrom, setProgressFrom] = useState('');
  const [progressTo, setProgressTo] = useState('');
  const [overview, setOverview] = useState({ sessions: [], roadmap: null });
  const [messages, setMessages] = useState([]);
  const [prompt, setPrompt] = useState('');
  const [faqQuery, setFaqQuery] = useState('');
  const [dialog, setDialog] = useState(null);
  const [toast, setToast] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let active = true;
    getSession().then((result) => {
      if (!active) return;
      if (!result.ok) { if (!import.meta.env.DEV) setIdentityError(result.error.message); return; }
      setServiceNow(result.data.now);
      if (import.meta.env.DEV) return;
      setProductionIdentity({ key: result.data.caller_id, caller_id: result.data.caller_id, role: result.data.role, label: result.data.name });
      setIdentityError('');
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    if (!identity) { setStudents([]); setStudentId(''); return () => { active = false; }; }
    setIdentityError('');
    callTool('list_students', identity, {}).then((result) => {
      if (!active) return;
      if (!result.ok) { setStudents([]); setStudentId(''); setIdentityError(result.error.message); return; }
      const available = result.data.students;
      setStudents(available);
      setStudentId((current) => available.some((item) => item.student_id === current) ? current : available[0]?.student_id ?? '');
    });
    setMessages([]);
    return () => { active = false; };
  }, [identity]);

  useEffect(() => {
    if (!identity || !studentId) return undefined;
    let active = true;
    Promise.all([
      callTool('list_sessions', identity, { student_id: studentId, status: 'upcoming' }),
      callTool('get_roadmap', identity, { student_id: studentId }),
    ]).then(([sessionsResult, roadmapResult]) => {
      if (!active) return;
      setOverview({ sessions: sessionsResult.ok ? sessionsResult.data.sessions : [], roadmap: roadmapResult.ok ? roadmapResult.data : null });
    });
    return () => { active = false; };
  }, [identity, studentId, refreshKey]);

  useEffect(() => {
    if (view === 'assistant' || view === 'faqs' || !identity || !studentId) return undefined;
    const tool = view === 'roadmap' ? 'get_roadmap' : view === 'sessions' ? 'list_sessions' : 'get_progress';
    const args = {
      student_id: studentId,
      ...(view === 'sessions' ? { status: sessionStatus } : {}),
      ...(view === 'progress' && progressFrom ? { from: progressFrom } : {}),
      ...(view === 'progress' && progressTo ? { to: progressTo } : {}),
    };
    let active = true;
    setPageBusy(true);
    setPageError('');
    callTool(tool, identity, args).then((result) => {
      if (!active) return;
      setPageBusy(false);
      if (result.ok) setPageData({ tool, data: result.data });
      else { setPageData(null); setPageError(result.error.message); }
    });
    return () => { active = false; };
  }, [view, identity, studentId, sessionStatus, progressFrom, progressTo, refreshKey]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(''), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const selectedStudent = students.find((student) => student.student_id === studentId);
  const activeSessions = overview.sessions;
  const milestones = overview.roadmap?.goals.flatMap((goal) => goal.milestones) ?? [];
  const pendingCount = milestones.filter((item) => item.status !== 'done').length;

  const runAssistantPrompt = async (text) => {
    const cleaned = text.trim();
    if (!cleaned || !identity || !studentId) return;
    setPrompt('');
    setMessages((current) => [...current, { role: 'user', text: cleaned }]);
    const tool = getPromptTool(cleaned);
    const args = tool === 'search_faqs' ? { query: cleaned } : { student_id: studentId, ...(tool === 'list_sessions' ? { status: 'upcoming' } : {}) };
    const result = await callTool(tool, identity, args);
    setMessages((current) => [...current, result.ok ? { role: 'assistant', text: describeResult(tool, result.data), tool, data: result.data } : { role: 'assistant', text: result.error.message, error: result.error }]);
  };

  const searchFaqs = async (event) => {
    event.preventDefault();
    if (!identity) return;
    setPageBusy(true);
    setPageError('');
    const result = await callTool('search_faqs', identity, { query: faqQuery.trim() });
    setPageBusy(false);
    if (result.ok) setPageData({ tool: 'search_faqs', data: result.data });
    else { setPageData(null); setPageError(result.error.message); }
  };

  const onActionDone = (tool, data) => {
    setDialog(null);
    setToast(tool === 'reschedule_session' ? `Session moved to ${formatDate(data.session.start, { month: 'short', day: 'numeric' })} at ${formatTime(data.session.start)}.` : tool === 'escalate_to_coach' ? 'Your request was recorded for the coach.' : 'Your feedback was recorded.');
    if (tool === 'reschedule_session') {
      setOverview((current) => ({ ...current, sessions: current.sessions.map((session) => session.session_id === data.session.session_id ? data.session : session) }));
      setPageData((current) => current?.tool === 'list_sessions' ? { ...current, data: { sessions: current.data.sessions.map((session) => session.session_id === data.session.session_id ? data.session : session) } } : current);
    }
  };

  const reset = async () => {
    setResetBusy(true);
    const result = await resetData();
    setResetBusy(false);
    setToast(result.ok ? 'Service data reset.' : result.error.message);
    if (result.ok) setRefreshKey((current) => current + 1);
    setMessages([]);
    setDialog(null);
  };

  const openAction = (action, session = null) => {
    if (!identity || !studentId) { setToast(identityError || 'No signed-in account is available.'); return; }
    setDialog({ action, session });
  };
  const headerTitle = view === 'assistant' ? 'Your Alcovia companion' : VIEW_INFO[view]?.title;
  const headerSubtitle = view === 'assistant' ? 'A little clarity for the next step.' : VIEW_INFO[view]?.subtitle;

  return <div className="app-frame">
    <aside className="sidebar">
      <div className="brand-lockup"><div className="brand-mark"><Sparkles size={17} strokeWidth={2.2} /></div><div><strong>alcovia</strong><span>STUDENT COMPANION</span></div></div>
      <div className="sidebar-label">YOUR SPACE</div>
      <nav className="primary-nav" aria-label="Main navigation">{NAV_ITEMS.map(({ id, label, icon: Icon }) => <button className={`nav-item ${view === id ? 'active' : ''}`} key={id} type="button" onClick={() => { setView(id); setPageData(null); }}><Icon size={18} strokeWidth={1.8} /><span>{label}</span>{id === 'assistant' && <span className="nav-dot" />}</button>)}</nav>
      <div className="sidebar-bottom">
        <div className="coach-note"><div className="coach-icon"><LifeBuoy size={17} /></div><div><strong>Need a person?</strong><span>Your coach is here to help.</span></div></div>
        <button type="button" className="coach-link" onClick={() => openAction('escalate')}><span>Send a note to your coach</span><ArrowUpRight size={15} /></button>
      </div>
    </aside>

    <div className="main-column">
      <header className="topbar">
        <div className="breadcrumb"><span>Alcovia</span><span className="crumb-slash">/</span><strong>{NAV_ITEMS.find((item) => item.id === view)?.label}</strong></div>
        <div className="topbar-controls">
          {import.meta.env.DEV ? <label className="identity-select"><UserRound size={16} /><span className="identity-label">Account</span><select aria-label="Choose account" value={identityKey} onChange={(event) => setIdentityKey(event.target.value)}>{IDENTITIES.map((item) => <option value={item.key} key={item.key}>{item.role} · {item.label}</option>)}</select><ChevronDown size={14} /></label> : <div className="identity-select current-account"><UserRound size={16} /><span>{identity?.label ?? 'Loading account'}</span></div>}
          {import.meta.env.DEV && <button type="button" className="icon-button reset-button" onClick={reset} disabled={resetBusy} title="Reset service data" aria-label="Reset service data">{resetBusy ? <LoaderCircle className="spin" size={17} /> : <RotateCcw size={17} />}</button>}
        </div>
      </header>

      <main className="content-area">
        <div className="page-heading"><div><span className="eyebrow">{serviceNow ? formatDate(serviceNow, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).toUpperCase() : 'ALCOVIA PROGRAM'}</span><h1>{headerTitle}</h1><p>{headerSubtitle}</p></div>
          <label className="student-select"><span>VIEWING</span><select aria-label="Choose a student" value={studentId} onChange={(event) => setStudentId(event.target.value)} disabled={!students.length}>{students.map((student) => <option value={student.student_id} key={student.student_id}>{student.name}</option>)}</select><ChevronDown size={14} /></label>
        </div>

        {!identity && !import.meta.env.DEV ? <div className="error-state account-error" role="alert"><CircleHelp size={19} /><div><strong>{identityError ? 'Account unavailable' : 'Loading account'}</strong><p>{identityError || 'Checking the signed-in account.'}</p></div></div> : <>
        {view === 'assistant' && <div className="dashboard-grid">
          <section className="assistant-panel" aria-label="Assistant conversation">
            <div className="assistant-intro"><div className="assistant-avatar"><Sparkles size={19} /></div><div><strong>Good morning, {identity?.label.split(' ')[0]}.</strong><p>What would you like to know about {studentName(students, studentId)}?</p></div><span className="privacy-tag"><span />Private space</span></div>
            <div className="conversation" aria-live="polite">
              {!messages.length && <div className="welcome-state"><span className="welcome-kicker">A GOOD PLACE TO START</span><h2>Small questions.<br />Clear next steps.</h2><p>Ask about the roadmap, sessions, or program guidance. I’ll look up the record that can answer it.</p><div className="prompt-list">
                <button type="button" onClick={() => runAssistantPrompt('When is the next session?')}><CalendarDays size={16} /><span>When is the next session?</span><ArrowUpRight size={14} /></button>
                <button type="button" onClick={() => runAssistantPrompt("What's left on the roadmap?")}><Compass size={16} /><span>What is left on the roadmap?</span><ArrowUpRight size={14} /></button>
                <button type="button" onClick={() => runAssistantPrompt('How long is a mentor session?')}><CircleHelp size={16} /><span>How long is a mentor session?</span><ArrowUpRight size={14} /></button>
              </div></div>}
              {messages.map((message, index) => <article className={`message message-${message.role}`} key={`${index}-${message.text}`}>
                {message.role === 'assistant' && <div className="message-avatar"><Sparkles size={14} /></div>}
                <div className="message-content"><p>{message.text}</p>{message.tool && <div className="message-source"><span className="source-ledger"><FileText size={13} />{message.tool.replaceAll('_', ' ')}</span><ToolData tool={message.tool} data={message.data} onReschedule={(session) => openAction('reschedule', session)} /></div>}{message.error && <span className="message-error">{message.error.code}</span>}</div>
              </article>)}
            </div>
            <form className="composer" onSubmit={(event) => { event.preventDefault(); runAssistantPrompt(prompt); }}>
              <textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); runAssistantPrompt(prompt); } }} placeholder="Ask about a session, roadmap, or program question..." aria-label="Ask Alcovia Assistant" rows={1} />
              <div className="composer-bottom"><span><span className="lock-dot" />Your information stays within your access</span><button className="send-button" type="submit" disabled={!prompt.trim()} title="Send message" aria-label="Send message"><Send size={17} /></button></div>
            </form>
            <p className="assistant-disclaimer">Answers come from the available program records. For urgent concerns, contact your coach.</p>
          </section>

          <aside className="context-rail">
            <div className="rail-heading"><div><span className="eyebrow">STUDENT SNAPSHOT</span><h2>{studentName(students, studentId)}</h2></div><div className="student-avatar">{studentName(students, studentId).split(' ').map((part) => part[0]).slice(0, 2).join('')}</div></div>
            <div className="snapshot-line"><span><CalendarDays size={16} />Next session</span><strong>{activeSessions[0] ? formatDate(activeSessions[0].start, { month: 'short', day: 'numeric' }) : 'Not on record'}</strong></div>
            <div className="snapshot-line"><span><BookOpen size={16} />Milestones left</span><strong>{milestones.length ? `${pendingCount} of ${milestones.length}` : 'Not on record'}</strong></div>
            <div className="rail-divider" /><span className="eyebrow">QUICK ACTIONS</span>
            <button type="button" className="quick-action" onClick={() => openAction('reschedule')}><span className="quick-icon"><CalendarDays size={16} /></span><span><strong>Reschedule a session</strong><small>Request a new time</small></span><ArrowUpRight size={15} /></button>
            <button type="button" className="quick-action" onClick={() => openAction('feedback')}><span className="quick-icon coral"><MessageSquareText size={16} /></span><span><strong>Share feedback</strong><small>Tell us what could improve</small></span><ArrowUpRight size={15} /></button>
            <div className="coach-card"><div className="coach-card-head"><div className="coach-person"><span className="coach-avatar">R</span><span><strong>Your guide</strong><small>{selectedStudent?.coach_id ?? 'Coach'}</small></span></div><UsersRound size={17} /></div><p>For something that needs a person, send your coach a note with the context.</p><button type="button" onClick={() => openAction('escalate')}>Contact coach <ArrowUpRight size={14} /></button></div>
          </aside>
        </div>}

        {view !== 'assistant' && <section className="data-view">
          {view === 'faqs' ? <form className="faq-search" onSubmit={searchFaqs}><Search size={18} /><input value={faqQuery} onChange={(event) => setFaqQuery(event.target.value)} placeholder="Search a program question..." aria-label="Search FAQs" /><button className="primary-button" type="submit" disabled={!faqQuery.trim() || pageBusy}>{pageBusy ? <LoaderCircle className="spin" size={16} /> : <Search size={16} />}Search</button></form> : <div className="data-view-toolbar"><div className="view-symbol">{view === 'roadmap' ? <Compass size={20} /> : view === 'sessions' ? <CalendarDays size={20} /> : <FileText size={20} />}</div><div><strong>{studentName(students, studentId)}</strong><span>{view === 'sessions' ? `${sessionStatus === 'upcoming' ? 'Upcoming' : 'Past'} sessions, sorted by start time` : view === 'roadmap' ? 'Updated from the latest roadmap record' : 'Entries sorted by date, oldest first'}</span></div>{view === 'sessions' && <div className="segmented-control" role="group" aria-label="Session time filter"><button type="button" aria-pressed={sessionStatus === 'upcoming'} onClick={() => setSessionStatus('upcoming')}>Upcoming</button><button type="button" aria-pressed={sessionStatus === 'past'} onClick={() => setSessionStatus('past')}>Past</button></div>}{view === 'sessions' && <button className="secondary-button" type="button" onClick={() => openAction('reschedule')}><CalendarDays size={15} />Reschedule</button>}</div>}
          {view === 'progress' && <div className="progress-filters"><label>From<input type="date" value={progressFrom} onChange={(event) => setProgressFrom(event.target.value)} /></label><label>To<input type="date" value={progressTo} onChange={(event) => setProgressTo(event.target.value)} /></label><button className="clear-filter" type="button" onClick={() => { setProgressFrom(''); setProgressTo(''); }} disabled={!progressFrom && !progressTo}><RotateCcw size={13} />Clear dates</button></div>}
          {pageBusy ? <div className="loading-state"><LoaderCircle className="spin" size={20} />Loading from Alcovia</div> : pageError ? <div className="error-state"><CircleHelp size={19} /><div><strong>Record unavailable</strong><p>{pageError}</p></div></div> : pageData && <ToolData tool={pageData.tool} data={pageData.data} onReschedule={(session) => openAction('reschedule', session)} />}
          {!pageData && !pageBusy && !pageError && view === 'faqs' && <div className="empty-state"><CircleHelp size={20} /><p>Search program guidance by topic or question.</p></div>}
        </section>}
        </>}
      </main>
      <footer className="page-footer"><span>ALCOVIA · AMBITION IN ACTION</span><span>Information is limited to the selected account's access.</span></footer>
    </div>
    {dialog && <ActionDialog key={`${dialog.action}-${dialog.session?.session_id ?? ''}`} action={dialog.action} identity={identity} studentId={studentId} sessions={dialog.session ? [dialog.session] : overview.sessions} onClose={() => setDialog(null)} onDone={onActionDone} />}
    {toast && <div className="toast-message" role="status"><Check size={16} />{toast}<button type="button" onClick={() => setToast('')} aria-label="Dismiss notification"><X size={14} /></button></div>}
  </div>;
}