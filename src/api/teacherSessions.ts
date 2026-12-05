import client from './client';
import { extractList, extractAttrs } from './utils';
import type { HomeworkRating, HomeworkSummary } from './homework';

// Teacher sessions HISTORY (beyond today) + per-session attendance detail. The
// existing /teacher/sessions/today is today-only and carries no attendee roster.

export interface SessionRow {
  id: string;
  course_name: string | null;
  scheduled_at: string | null;
  date: string | null;
  time: string | null;
  location: string | null;
  status: string;
  checked_in_count: number;
  /** «الحصة N من M» in the course's billing month; null when unknown. */
  cycle_position?: { n: number; of: number } | null;
  enrolled_count?: number;
  absent_count?: number;
  duration_minutes?: number | null;
  /** door (card scan, absences…) | none (a private lesson: no attendance at all). Absent on older servers = door. */
  attendance_mode?: 'door' | 'none';
  tracks_attendance?: boolean;
  /** The server's words for a private lesson («درس خصوصي · بدون تسجيل حضور»); null on a course with a door. */
  attendance_label?: string | null;
  /** «ملاحظات الحصة»: whether notes can be written now, and whether the session note was. Older servers omit both. */
  notes_state?: NotesWindowState;
  notes_written?: boolean;
}

/**
 * When a session's notes can be written (founder 2026-10-22): from its start until 48 hours
 * after its end; then they close by themselves and the teacher can reopen them (48 h more).
 */
export type NotesWindowState = 'upcoming' | 'open' | 'closed' | 'cancelled';

export interface NotesWindow {
  state: NotesWindowState;
  closes_at: string | null;
  reopened: boolean;
  hours: number;
}

export interface SessionsPage {
  items: SessionRow[];
  meta: { current_page: number; last_page: number; total: number };
}

export interface SessionAttendee {
  student_id: number;
  name: string | null;
  student_code: string | null;
  card_less: boolean;
  status: string; // present | late | absent | excused | not_recorded
  method: string | null;
  checked_in_at: string | null;
  // Sheet tracking
  mark: number | null;
  sheet_marked: boolean;
  sheet_awaited: boolean;
  note: string | null;
  /** Cross-tenant: this student's parent number was confirmed not genuine. */
  number_flagged?: boolean;
  /** A manual mark queued on this phone, not yet on the server (offline). */
  pending_sync?: boolean;
  /** The grade on the session's `homework_due`; null when ungraded or none. Always null on a swap-in. */
  homework_rating?: HomeworkRating | null;
  /** The current run of «لم يُحلّ» in this group (0+). Always 0 on a swap-in. */
  homework_missed_streak?: number;
  /** This course's homework so far — the four counts and the rate. null when none was graded, and on a swap-in. */
  homework_summary?: HomeworkSummary | null;
  /** «تعويض»: this row (status 'excused') was covered by attending another group's session. */
  covered_in?: CoveredIn | null;
}

/** Where a missed home session was covered — another group's session of the same teacher and grade. */
export interface CoveredIn {
  session_id: string;
  label: string | null;
}

/** A session this session's students can cover in («تعويض»), nearest first. */
export interface CoverOption {
  id: number;
  label: string;
  course_name: string | null;
  scheduled_at: string | null;
  /** Roster students already recorded present there — the picker puts that session first for them. */
  attended_student_ids: number[];
}

/** A student swapped INTO this session (one-time makeup) — roster attendee + origin. */
export interface SwapInAttendee extends SessionAttendee {
  /** Where the student was swapped from ("course — day"), for the makeup tab. */
  from_label: string | null;
}

export interface SessionDetail {
  id: string;
  /** Set on a cancel the server could not fully take out of billing (a paid next invoice). */
  notice?: string | null;
  course_id: number | null;
  course_name: string | null;
  scheduled_at: string | null;
  date: string | null;
  time: string | null;
  location: string | null;
  status: string;
  present_count: number;
  total_count: number;
  // Session-level control state
  is_cancelled: boolean;
  is_completed: boolean;
  is_past: boolean;
  /** Session length; with scheduled_at it says live / upcoming / ended. Older servers omit it (60). */
  duration_minutes?: number | null;
  sheet_expected: boolean;
  sheet_excluded: boolean;
  sheet_max_mark: number | null;
  /** §1 — 'normal_sheet' | 'quiz_exam'. A big exam's marks report separately. */
  type?: 'normal_sheet' | 'quiz_exam';
  is_exam?: boolean;
  /** door | none — a private lesson has no attendance (no scan, absences, excuses or swaps); marks only. Absent = door. */
  attendance_mode?: 'door' | 'none';
  tracks_attendance?: boolean;
  /** The server's words for a private lesson; always drawn when present. */
  attendance_label?: string | null;
  attendees: SessionAttendee[];
  /** Students swapped INTO this session — shown in a separate, non-default tab. */
  swap_ins?: SwapInAttendee[];
  /** «تعويض»: the teacher's other groups of this grade within a week either side. Older servers omit it. */
  cover_options?: CoverOption[];
  /** «ملاحظات الحصة» — the note to the whole session, read by its students and their parents. */
  summary?: { body: string | null; published_at: string | null };
  notes_window?: NotesWindow;
  /** «الواجب» given at this session (null = none yet). Older servers omit the three fields. */
  homework?: { id: number; body: string; updated_at: string | null } | null;
  /** The homework graded at THIS session: the group's previous one, else this session's own. */
  homework_due?: {
    id: number;
    body: string;
    session_id: string;
    session_date: string | null;
    /** True when this is the session's OWN homework (nothing earlier in the group to grade). */
    same_session?: boolean;
    counts: Record<HomeworkRating | 'ungraded', number>;
  } | null;
  /** Nothing recorded at the group's previous session: that session, so its homework can be written now. */
  homework_previous?: { session_id: string; session_date: string | null } | null;
  /** False on a cancelled session. */
  can_edit_homework?: boolean;
  /** «الحصة اللي فاتت» (2026-12-05): the group's previous held session — its note to the group and its homework. */
  previous_session?: {
    id: string;
    date: string | null;
    when: string | null;
    present_count: number;
    notes: string | null;
    homework: string | null;
  } | null;
  /** Served from the phone's last-known copy because the server could not be reached. */
  offline?: boolean;
  cached_at?: string;
}

export interface OfflineMarkResult {
  client_uuid: string;
  student_id: number;
  session_instance_id: number;
  outcome: 'synced' | 'already_applied' | 'stale' | 'failed';
  code: string | null;
  message: string | null;
}

/**
 * Replay manual marks made while offline. Each carries its own session, student, the
 * moment it was made and a client UUID; the server answers per row (see
 * TeacherSessionController::offlineMarks) so the caller drops what landed and parks
 * what was refused.
 */
export async function syncOfflineMarks(
  marks: { client_uuid: string; session_instance_id: number; student_id: number; status: string; marked_at: string }[],
  expectedTeacherId?: number | null,
): Promise<{ synced: number; total: number; results: OfflineMarkResult[] }> {
  const { data } = await client.post('/teacher/sessions/offline-marks', {
    marks,
    ...(expectedTeacherId ? { expected_teacher_id: expectedTeacherId } : {}),
  });
  return (data.data ?? data) as { synced: number; total: number; results: OfflineMarkResult[] };
}

export async function getTeacherSessions(params?: { status?: string; page?: number; from?: string; to?: string }): Promise<SessionsPage> {
  const { data } = await client.get('/teacher/sessions', { params });
  const items = extractList(data, 'teacher-session-row').map((item: any) => {
    const attrs = extractAttrs(item);
    return { ...attrs, id: String(item.id ?? attrs.id) } as SessionRow;
  });
  const meta = data.meta ?? { current_page: 1, last_page: 1, total: items.length };
  return { items, meta };
}

export async function getSessionDetail(id: string | number): Promise<SessionDetail> {
  const { data } = await client.get(`/teacher/sessions/${id}`);
  return (data.data ?? data) as SessionDetail;
}

// ---- One-off special/exam session creation (normal mode, not the revision engine) ----

/** A weekly slot the teacher can hang a one-off session on. */
export interface SessionSlotOption {
  schedule_id: string;
  course_name: string | null;
  day_label: string;
  time_label: string;
  label: string;
}

export interface CreateOneOffPayload {
  session_schedule_id: number;
  scheduled_at: string; // 'YYYY-MM-DD HH:mm'
  type?: 'normal_sheet' | 'quiz_exam';
  sheet_max_mark?: number | null;
  duration_minutes?: number;
  title?: string;
}

export async function getSessionCreateOptions(): Promise<SessionSlotOption[]> {
  const { data } = await client.get('/teacher/sessions/create-options');
  return (data?.data?.slots ?? []) as SessionSlotOption[];
}

/** Create a one-off session (default a big exam) and return its full detail. */
export async function createOneOffSession(payload: CreateOneOffPayload): Promise<SessionDetail> {
  const { data } = await client.post('/teacher/sessions', payload);
  return (data.data ?? data) as SessionDetail;
}

// ---- Session write controls (full parity with the web SessionsController) ----
// Every mutation returns the refreshed SessionDetail so the screen updates in place.

function detail(data: any): SessionDetail {
  return (data.data ?? data) as SessionDetail;
}

export async function markAttendance(
  sessionId: string | number,
  studentId: number,
  status: 'present' | 'late' | 'absent' | 'excused',
  /** Sent after the operator confirmed the overdue warning: grant the 15-day exemption, then mark. */
  grantAllowance = false,
): Promise<SessionDetail> {
  const { data } = await client.post(`/teacher/sessions/${sessionId}/mark`, { student_id: studentId, status, ...(grantAllowance ? { grant_allowance: true } : {}) });
  return detail(data);
}

export async function cancelSession(sessionId: string | number): Promise<SessionDetail> {
  const { data } = await client.post(`/teacher/sessions/${sessionId}/cancel`);
  // A past session leaves the billing cycle; for a student whose NEXT invoice is already paid the
  // server keeps their cycle as it was and says so (meta.billing_held_student_ids).
  const held = (data?.meta?.billing_held_student_ids ?? []) as number[];
  return { ...detail(data), notice: held.length ? (data?.message ?? null) : null };
}

export async function restoreSession(sessionId: string | number): Promise<SessionDetail> {
  const { data } = await client.post(`/teacher/sessions/${sessionId}/restore`);
  return detail(data);
}

/** «تعويض»: this roster student missed this session and covered (or will cover) it in `targetId`. */
export async function coverInSession(sessionId: string | number, studentId: number, targetId: number): Promise<SessionDetail> {
  const { data } = await client.post(`/teacher/sessions/${sessionId}/cover`, { student_id: studentId, target_session_instance_id: targetId });
  return detail(data);
}

export async function recordNote(sessionId: string | number, studentId: number, note: string): Promise<SessionDetail> {
  const { data } = await client.post(`/teacher/sessions/${sessionId}/note`, { student_id: studentId, note });
  return detail(data);
}

/** «ملاحظات الحصة» — the note to the whole session (empty clears). Refused once the notes window closed. */
export async function recordSummary(sessionId: string | number, body: string): Promise<SessionDetail> {
  const { data } = await client.post(`/teacher/sessions/${sessionId}/summary`, { body });
  return detail(data);
}

/** Reopen a session's notes for another 48 hours. */
export async function reopenNotes(sessionId: string | number): Promise<SessionDetail> {
  const { data } = await client.post(`/teacher/sessions/${sessionId}/notes-reopen`);
  return detail(data);
}

/** «الواجب» given at this session; empty clears. 422 HOMEWORK_CANCELLED on a cancelled session. */
export async function recordHomework(sessionId: string | number, body: string): Promise<SessionDetail> {
  const { data } = await client.post(`/teacher/sessions/${sessionId}/homework`, { body: body || null });
  return detail(data);
}

/**
 * Write the group's previous session's homework from this one (nothing was recorded then), so
 * it can be graded now — quietly, no «واجب جديد». 422 HOMEWORK_NO_PREVIOUS on a group's first session.
 */
export async function recordDueHomework(sessionId: string | number, body: string): Promise<SessionDetail> {
  const { data } = await client.post(`/teacher/sessions/${sessionId}/homework-due`, { body });
  return detail(data);
}

/** Grade one student on the session's `homework_due`; null clears. */
export async function rateHomework(sessionId: string | number, studentId: number, rating: HomeworkRating | null): Promise<SessionDetail> {
  const { data } = await client.post(`/teacher/sessions/${sessionId}/homework-rate`, { student_id: studentId, rating });
  return detail(data);
}

/** Grade every attending, still-ungraded student at once («الكل حلّ»). */
export async function rateHomeworkAll(sessionId: string | number, rating: HomeworkRating): Promise<SessionDetail> {
  const { data } = await client.post(`/teacher/sessions/${sessionId}/homework-rate-all`, { rating });
  return detail(data);
}

export async function recordSheetGrade(
  sessionId: string | number,
  studentId: number,
  mark: number | null,
): Promise<SessionDetail> {
  const { data } = await client.post(`/teacher/sessions/${sessionId}/sheet-grade`, { student_id: studentId, mark });
  return detail(data);
}

export async function toggleSheet(sessionId: string | number, studentId: number): Promise<SessionDetail> {
  const { data } = await client.post(`/teacher/sessions/${sessionId}/sheet-toggle`, { student_id: studentId });
  return detail(data);
}

export async function toggleSheetExcluded(sessionId: string | number): Promise<SessionDetail> {
  const { data } = await client.post(`/teacher/sessions/${sessionId}/sheet-excluded`);
  return detail(data);
}

/** §1 — set this session's type: 'normal_sheet' or 'quiz_exam' (big physical exam). */
export async function setSessionType(sessionId: string | number, type: 'normal_sheet' | 'quiz_exam'): Promise<SessionDetail> {
  const { data } = await client.post(`/teacher/sessions/${sessionId}/type`, { type });
  return detail(data);
}

export async function updateSheetMaxMark(sessionId: string | number, max: number | null): Promise<SessionDetail> {
  const { data } = await client.post(`/teacher/sessions/${sessionId}/sheet-max-mark`, { sheet_max_mark: max });
  return detail(data);
}

export async function pauseSessions(from: string, to: string): Promise<{ cancelled: number }> {
  const { data } = await client.post('/teacher/sessions/pause', { from, to });
  return (data.data ?? data) as { cancelled: number };
}

// ── «حصص من غير حضور» (2026-12-05) ──────────────────────────────────────────

/**
 * A session nobody was checked in at. `cancelled`: the system cancelled it 12 hours on.
 * `counted`: an older one from before that rule, still counted as given with everyone absent.
 */
export interface UncheckedSession {
  id: number;
  course_id: number;
  course_name: string;
  scheduled_at: string | null;
  when: string;
  state: 'cancelled' | 'counted';
  students: number;
  makeup: { id: number; when: string } | null;
}

export async function getUncheckedSessions(): Promise<UncheckedSession[]> {
  const { data } = await client.get('/teacher/sessions', { params: { view: 'unchecked' } });
  return (data?.data ?? []) as UncheckedSession[];
}

/** held = it happened (back and counted) · not_held = cancel it · dismiss = no makeup needed. */
export async function answerUncheckedSession(sessionId: number, action: 'held' | 'not_held' | 'dismiss'): Promise<string | null> {
  const { data } = await client.post(`/teacher/sessions/${sessionId}/no-checkin`, { action });
  return (data?.message as string) ?? null;
}

/** «حصة تعويض» on the same group's slot; the families are told. `scheduledAt` = "YYYY-MM-DD HH:mm". */
export async function createMakeupSession(sessionId: number, scheduledAt: string, durationMinutes?: number): Promise<{ id: number; when: string; message: string | null }> {
  const { data } = await client.post(`/teacher/sessions/${sessionId}/makeup`, { scheduled_at: scheduledAt, duration_minutes: durationMinutes });
  return { id: Number(data?.data?.id), when: String(data?.data?.when ?? ''), message: (data?.message as string) ?? null };
}
