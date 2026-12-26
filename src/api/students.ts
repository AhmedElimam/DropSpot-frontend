import client from './client';
import { extractList, extractAttrs } from './utils';
import type { HomeworkRating, HomeworkSummary } from './homework';

export interface EnrollableSlot {
  id: number;
  label: string;
}

export type BookingSecures = 'session' | 'booklet' | 'flat';

export interface EnrollableClass {
  course_id: number;
  course_name: string;
  /** The course's grade, its size and its seats (2026-12-03) — older servers omit them. */
  grade_id?: number | null;
  grade_name?: string | null;
  enrolled?: number;
  capacity?: number | null;
  academic_session_id: number;
  slots: EnrollableSlot[];
  // Booking down-payment: the teacher's default + the price bases for prefill.
  booking_secures_default: BookingSecures;
  price_session: number | null;
  price_booklet: number | null;
  price_flat: number | null;
  /** Cycle length — how many sessions before the bill/report card come round. */
  sessions_per_cycle: number;
  /**
   * The current cycle on the calendar: which date each session number falls on, from
   * the class's own delivered (is_past) and scheduled sessions. Lets the picker read
   * «الحصة 6 — السبت 6 سبتمبر». `recent` is every session held in the last 90 days.
   */
  timeline?: {
    cohort_position: number;
    threshold: number;
    positions: { n: number; date: string | null; label: string | null; is_past: boolean }[];
    recent: { date: string; label: string; time: string; attendees: number }[];
  };
}

export async function getEnrollableClasses(): Promise<EnrollableClass[]> {
  const { data } = await client.get('/teacher/enrollable-classes');
  return extractList(data, 'enrollable-class').map((item: any) => {
    const a = extractAttrs(item);
    return {
      course_id: a.course_id,
      course_name: a.course_name,
      academic_session_id: a.academic_session_id,
      slots: a.slots ?? [],
      booking_secures_default: (a.booking_secures_default ?? 'flat') as BookingSecures,
      price_session: a.price_session ?? null,
      price_booklet: a.price_booklet ?? null,
      price_flat: a.price_flat ?? null,
      sessions_per_cycle: a.sessions_per_cycle ?? 8,
      timeline: a.timeline ?? undefined,
    } as EnrollableClass;
  });
}

export interface DisclosureFlag {
  label: string;
  color: string;
  tooltip?: string | null;
}

export interface LookupStudent {
  id: number;
  name: string;
  has_card: boolean;
  report_notice: boolean;
  report_notice_message: string | null;
  // A confirmed report's cross-tenant colored flag (null → fixed message fallback).
  report_flag?: DisclosureFlag | null;
  /** A confirmed flag on the parent — another teacher's or the platform's (2026-11-26). */
  parent_flag_notice?: boolean;
  parent_flag_notice_message?: string | null;
}

export interface LookupResult {
  found: boolean;
  action?: 'use_card' | 'proceed_new';
  student?: LookupStudent | null;
  reason?: string | null;
}

// Lookup a student by scanned card (QR/serial). Existing → student; unknown → miss.
export async function lookupStudent(method: 'qr' | 'code', value: string, courseId: number): Promise<LookupResult> {
  const { data } = await client.post('/students/lookup', { method, value, course_id: courseId });
  return (data.data ?? data) as LookupResult;
}

export interface EnrollResult {
  enrollment_id: number;
  student_id: number;
  report_notice?: boolean;
}

// Enroll an existing student into the course (schedule master) from their scanned
// card. Enrollment is course-level; the home slot is auto-bound server-side when
// the course has a single weekly slot.
export async function enrollByCard(payload: import('./enrollmentTerms').EnrollmentTermsInput & {
  method: 'qr' | 'code';
  value: string;
  course_id: number;
  academic_session_id: number;
  session_schedule_id?: number;
  /** Confirm enrolling a student whose saved grade differs from the course's. */
  accept_grade_mismatch?: boolean;
  /**
   * Which session of the current cycle this student is on (1 = from the beginning).
   * For a course that was already running before the teacher onboarded: the cycle then
   * starts that far in, so it finishes when the teacher's own count says it should, and
   * the part-finished cycle is not advance-billed.
   */
  joins_at_session?: number;
}): Promise<EnrollResult> {
  const { data } = await client.post('/students/enroll-by-card', payload);
  return (data.data ?? data) as EnrollResult;
}

// ---------------------------------------------------------------------------
// Teacher "الطلاب" tab: roster (filter/order by grade), grades filter list, and
// a per-student profile (core + billing). All server-scoped to the teacher.
// ---------------------------------------------------------------------------

export interface RosterStudent {
  id: string;
  name: string | null;
  student_code: string | null;
  grade_id: number | null;
  grade_name: string | null;
  attendance_total: number;
  attendance_attended: number;
  attendance_rate: number | null;
  /** For the search: the student's and the parents' numbers, and this teacher's courses they are in. */
  phone?: string | null;
  parent_phones?: string[];
  course_names?: string[];
  /** An overdue bill under this teacher. Only sent to someone who may collect. */
  overdue?: boolean;
  /** An active 15-day billing exemption under this teacher (same audience as `overdue`). */
  exempted?: boolean;
  /** Where that exemption came from: screen · door_scan · kiosk · manual_checkin (null = older grant). */
  exemption_source?: string | null;
  exemption_expires_at?: string | null;
}

/** One 15-day exemption on a student's profile, newest first (founder 2026-10-04). */
export interface StudentExemption {
  id: number;
  granted_at: string | null;
  expires_at: string | null;
  active: boolean;
  revoked: boolean;
  source: string | null;
  source_label: string;
  granted_by: string | null;
  /** The session it was granted at — a manual check-in only. */
  session: { id: string; course_name: string | null; scheduled_at: string | null } | null;
}

export interface TeacherCourse {
  id: number;
  name: string;
}

/**
 * Where the student stands in this course's billing cycle, and how much of it they were
 * there for. `delivered` is what the cycle COUNTED (bills); `attended` is present/late
 * records since the cycle opened; `held` is the denominator to show attendance against
 * (delivered minus carried — carried sessions predate the student on the system and have
 * no records). «حضر ٤ من ٦ · الحصة ٧ / ٨».
 */
export interface CycleProgress {
  position: number;
  threshold: number;
  has_cycle: boolean;
  delivered: number;
  carried: number;
  held: number;
  attended: number;
  absent: number;
  excused: number;
}

/** One held session of the course in the last 90 days, and what this student's record says. */
export interface BackfillDay {
  /** An instance id, or "slot:{slot}:{YYYY-MM-DD}" for a schedule-implied day no instance records yet. */
  id: number | string;
  /** True when the schedule implies the day but nothing was ever recorded for the class. */
  virtual?: boolean;
  date: string;
  label: string;
  time: string;
  /** present | late | absent | excused, or null when nothing is recorded (tickable). */
  recorded: string | null;
  before_enrolment: boolean;
}

/** One month of attendance from before the app. */
export interface PriorMonth {
  month: string; // YYYY-MM
  label: string;
  attended: number;
  held: number | null;
}

export interface StudentCourse {
  id: number;
  name: string | null;
  enrollment_id?: number;
  cycle?: CycleProgress;
  /** This cycle's bill as it stands (strings with 2 decimals). `prior_paid` = settled before the teacher joined. */
  cycle_invoice?: { id: number; amount: string; paid: string; prior_paid: string; remaining: string; status: string } | null;
  /** Bills still open to a correction — this month's and an older month's still owed (2026-10-06). */
  correctable_bills?: CorrectableBill[];
  /** Attendance from before the app, counted per month («سبتمبر · ٨ حصص»). History only. */
  prior_months?: PriorMonth[];
  backfill_days?: BackfillDay[];
  /** Which day each session number of the current cycle fell / falls on — for the position picker. */
  timeline_positions?: { n: number; date: string | null; label: string | null; is_past: boolean }[];
  /** door | none — a private lesson has no attendance (schedule, money and marks only). Absent on older servers = door. */
  attendance_mode?: 'door' | 'none';
  tracks_attendance?: boolean;
  /** The server's words for a private lesson; always drawn when present. */
  attendance_label?: string | null;
}

/** One ملزمة still owed under this teacher — the unit «تم تحصيل الملزمة» acts on. */
export interface PendingBooklet {
  id: number;
  course: string | null;
  remaining: string;
  original: string;
  partial: boolean;
}

export interface StudentParent {
  id: number;
  name: string | null;
  phone: string | null;
  relationship: string | null;
  is_primary: boolean;
  phone_verified?: boolean;
  /** A teacher vouched — weaker than an OTP (§7), so it must never wear the same badge. */
  number_vouched?: boolean;
  number_flagged?: boolean;
}

export interface StudentAttendanceRow {
  id: number;
  /** The session this record belongs to (older servers omit it). */
  session_id?: string | null;
  course_name: string | null;
  date: string | null;
  status: string;
  method: string | null;
  /** «تعويض»: this missed session was covered in another group's (status 'excused'). */
  covered_in?: { session_id: string; label: string | null } | null;
}

/** A recent session the profile can record against, with this student's record in it. */
export interface QuickSession {
  id: string;
  course_name: string | null;
  scheduled_at: string | null;
  date: string | null;
  time: string | null;
  duration_minutes: number | null;
  status: string;
  is_exam: boolean;
  sheet_expected: boolean;
  sheet_max_mark: number | null;
  attendance: {
    status: 'present' | 'late' | 'absent' | 'excused' | 'not_recorded';
    checked_in_at: string | null;
    mark: number | null;
    sheet_marked: boolean;
    covered_in?: { session_id: string; label: string | null } | null;
  };
}

export interface StudentDetail {
  id: string;
  name: string | null;
  student_code: string | null;
  grade_name: string | null;
  courses: StudentCourse[];
  parents: StudentParent[];
  /** Today + the last 14 days of this student's sessions, recordable from the profile (older servers omit it). */
  quick_sessions?: QuickSession[];
  parent_number_notice?: boolean;
  parent_number_notice_message?: string | null;
  /**
   * What every other teacher (or the platform) confirmed about this student or the parent
   * (2026-11-26): a confirmed report, a coloured flag, a confirmed parent flag. Older servers omit them.
   */
  parent_flag_notice?: boolean;
  parent_flag_notice_message?: string | null;
  report_notice?: boolean;
  report_notice_message?: string | null;
  report_flag?: DisclosureFlag | null;
  /**
   * This student studies with another teacher too and nobody has PROVED their number.
   * Narrow by construction: a boolean and a fixed sentence — never which teacher.
   */
  shared_unproved_number?: boolean;
  shared_unproved_message?: string | null;
  /** The student's OWN number and who has answered for it (§7: OTP > a teacher's word > nobody). */
  phone?: string | null;
  phone_verified?: boolean;
  phone_vouched?: boolean;
  /**
   * The student's own number is not proved (2026-11-26). `own_number_blocked`: their app is
   * locked now, 24h after the first sign-in. `own_number_block_starts`: the date the block
   * begins, while it has not started yet. Only the teacher can correct and prove the number.
   */
  own_number_unconfirmed?: boolean;
  own_number_blocked?: boolean;
  own_number_block_starts?: string | null;
  /**
   * Siblings sharing one phone (founder 2026-11-19): `holder` = his number is the shared one,
   * `sibling` = he signs in from a brother's phone. Null / absent = not shared.
   */
  shared_phone?: { role: 'holder' | 'sibling'; with: { name: string; student_code: string | null }[] } | null;
  /** Teacher can remove this TERMINATED (dropped, still-visible) student from the roster now. */
  can_remove_from_roster?: boolean;
  /** «كارت المدرّس»: this teacher's card on the student, or the «برايم» mark that locks linking. Absent on older servers. */
  teacher_card?: { mine: { id: number; seq: number } | null; universal: boolean; universal_label: string | null; message: string | null };
  attendance_stats: { total: number; attended: number; absent: number; excused: number; prior_attended?: number; prior_held?: number };
  attendance: StudentAttendanceRow[];
  /** «الواجب» in this teacher's own courses: the rate and the newest five. Older servers omit it. */
  homework?: {
    summary: HomeworkSummary;
    recent: { id: number; course_name: string | null; assigned_on: string | null; body: string; rating: HomeworkRating | null }[];
    /** The current run of «لم يُحلّ» in a row. */
    missed_streak?: number;
  };
  billing: {
    has_overdue: boolean;
    overdue_amount: string;
    override_active: boolean;
    override_expires_at: string | null;
    /** Every exemption granted to this student under this teacher, newest first. */
    exemptions?: StudentExemption[];
    /** Teacher-wide 15-day-allowance switch. */
    allowance_enabled?: boolean;
    /** This student is blocked from the 15-day allowance under this teacher. */
    allowance_blocked?: boolean;
    /** FULL pending collection (superset of the overdue slice): bill + booklet + booking. */
    pending_total?: string;
    has_pending?: boolean;
    pending?: { bill: string; booklet: string; booking: string };
    /** One entry per ملزمة still owed, so the profile can offer collection per charge. */
    booklets?: PendingBooklet[];
    /** One entry per bill still owed, by month — collected from the profile by its id. */
    bills?: PendingBill[];
    /** The booking دفعة still owed, with what it secures. */
    booking?: { remaining: string; paid: string; secures: string | null } | null;
    /** A course has a booklet price but the teacher-wide booklets switch is off (set on the web /invoices page). */
    booklets_disabled_hint?: boolean;
    /** Collected charges the teacher can CANCEL (per-charge). Empty for assistants. */
    collected?: { kind: 'bill' | 'booklet' | 'booking'; id: number; label: string; paid: string }[];
  };
}

export async function getTeacherStudents(params?: { course_id?: number; q?: string }): Promise<RosterStudent[]> {
  const { data } = await client.get('/teacher/students', { params });
  return extractList(data, 'teacher-student').map((item: any) => {
    const attrs = extractAttrs(item);
    return { ...attrs, id: String(item.id ?? attrs.id) } as RosterStudent;
  });
}

export async function getTeacherCourses(): Promise<TeacherCourse[]> {
  const { data } = await client.get('/teacher/students/courses');
  return (data.data ?? data ?? []) as TeacherCourse[];
}

export async function getStudentDetail(id: string | number): Promise<StudentDetail> {
  const { data } = await client.get(`/teacher/students/${id}`);
  return (data.data ?? data) as StudentDetail;
}

/**
 * Cancel a specific collected payment for a student (restores the due). Teacher-only on
 * the server (assistants get 403). Audited, no SMS.
 */
export async function reverseStudentPayment(
  studentId: string | number,
  kind: 'bill' | 'booklet' | 'booking',
  chargeId?: number,
): Promise<void> {
  await client.post(`/teacher/students/${studentId}/reverse-payment`, {
    kind,
    ...(chargeId != null ? { charge_id: chargeId } : {}),
  });
}

/**
 * «تم تحصيل الملزمة» from the student's profile. With `chargeId` it settles that one
 * ملزمة/دفعة; without it, every outstanding charge of the kind. Same server path as the
 * kiosk and the collections list (paid_at, receipt, oversight, audit) — so the insights
 * are right the same second. Teacher, or an assistant with scan_attendance (403 otherwise).
 */
export interface PendingBill {
  id: number;
  course: string | null;
  month: string | null;
  /** Set when the bill covers a later month than it was issued in (issued early: the month's sessions ran out). */
  issued_month?: string | null;
  amount: string;
  paid: string;
  remaining: string;
  due_date: string | null;
  overdue: boolean;
}

export async function collectStudentCharge(
  studentId: string | number,
  kind: 'bill' | 'booklet' | 'booking',
  chargeId?: number,
  amount?: number,
): Promise<{ collected: string; remaining: string; what: string }> {
  const { data } = await client.post(`/teacher/students/${studentId}/collect`, {
    kind,
    ...(chargeId != null ? { charge_id: chargeId } : {}),
    ...(amount != null ? { amount } : {}),
  });
  return (data.data ?? data) as { collected: string; remaining: string; what: string };
}

/**
 * Remove a TERMINATED student from the roster now (before the 7-day grace elapses). Hides
 * the dropped enrollment; the student's profile and any outstanding bill are untouched.
 * Teacher OR an assistant with manage_students.
 */
export async function removeStudentFromRoster(studentId: string | number): Promise<void> {
  await client.post(`/teacher/students/${studentId}/remove-from-roster`);
}

/**
 * Mint a short-lived SIGNED URL for this student's performance PDF. The teacher is
 * authenticated here (Bearer) and the scope is baked into the signature; the returned
 * 5-minute link is opened in the external browser (which can't carry the token).
 */
export async function getStudentPerformanceUrl(id: string | number): Promise<string> {
  const { data } = await client.get(`/teacher/students/${id}/performance-pdf-url`);
  return data?.data?.url ?? data?.url;
}

export type ReportWhatsApp = { sent: boolean; phone: string; parent_name: string | null; text: string; url: string };

/**
 * The performance PDF to the parent on WhatsApp when the student has no open ticket.
 * `sent` = the business number already sent it; otherwise open `phone` with `text`.
 */
export async function sendStudentReportWhatsApp(id: string | number): Promise<ReportWhatsApp> {
  const { data } = await client.post(`/teacher/students/${id}/report-whatsapp`);
  return data?.data ?? data;
}

/**
 * The teacher/assistant called the parent and got no answer → nudge the student
 * (in-app + push) to relay that their teacher urgently needs to reach the parent.
 */
export async function reportParentUnreachable(studentId: string | number): Promise<void> {
  await client.post(`/teacher/students/${studentId}/parent-unreachable`);
}

/**
 * REQUEST a name/phone correction for a student → super-admin review. There is no direct
 * teacher edit (a student is a shared global identity and the phone is a login credential).
 * Send only the field(s) to change; `reason` is required.
 *
 * `add_as_guardian`: the number is another child's guardian who looks after this one too
 * (the server answered 422 with `errors.add_guardian` and the teacher said «ضيفه»).
 * Returns what the server did, in its own words — it may have joined a sibling's parent.
 */
export async function requestStudentEdit(
  studentId: string | number,
  payload: { first_name?: string; last_name?: string; phone?: string; reason: string; add_as_guardian?: boolean },
): Promise<{ applied: boolean; message: string }> {
  const res = await client.post(`/teacher/students/${studentId}/edit-request`, payload);
  return { applied: !!res.data?.data?.applied, message: String(res.data?.message ?? '') };
}

/** The server offers to add the number's owner as this child's guardian (422 `errors.add_guardian`). */
export function guardianOffer(e: any): string | null {
  const m = e?.response?.status === 422 ? e?.response?.data?.errors?.add_guardian?.[0] : null;
  return typeof m === 'string' && m ? m : null;
}

export type IncidentType = 'behavioral' | 'communication' | 'attendance_discipline' | 'other';
export type SafetyCategory = 'weapon' | 'physical_violence' | 'other_immediate_danger';

/**
 * Submit an INCIDENT report about a student → super-admin review (teacher-only, tiered).
 * A safety-critical report needs a `safety_category` and triggers expedited review.
 */
export async function reportStudentIncident(
  studentId: string | number,
  payload: { description: string; report_type?: IncidentType; severity?: 'standard' | 'safety_critical'; safety_category?: SafetyCategory },
): Promise<void> {
  await client.post(`/teacher/students/${studentId}/report`, payload);
}

/**
 * Report a parent's phone as fake/misleading → super-admin review; once confirmed the
 * warning shows to every teacher who shares the student. Teacher, or an assistant with
 * report_incidents (whose flag waits for the teacher first).
 *
 * `proposed_number` attaches the number the teacher believes is correct — a proposal the
 * super-admin verifies and applies, never a direct edit of a login credential.
 */
export async function flagParentNumber(
  studentId: string | number,
  payload: { parent_id: number; reason?: string; proposed_number?: string },
): Promise<void> {
  await client.post(`/teacher/students/${studentId}/flag-parent-number`, payload);
}

// ---------------------------------------------------------------------------
// Card orders raised for an existing enrollment (roster "cards" segment).
// ---------------------------------------------------------------------------

export interface TeacherCardOrder {
  id: number;
  student_name: string;
  status: string;
  /** The teacher's words for the status, and the filter stage. Absent on older servers. */
  status_label?: string;
  stage?: 'progress' | 'delivered' | 'done' | 'rejected';
  /** Delivered to this teacher: «تأكيد الاستلام» from the row. */
  can_confirm?: boolean;
  payment_option: string | null;
  grade_label: string | null;
  course_name: string | null;
  created_at: string | null;
  delivered_at?: string | null;
}

/** The teacher has the delivered card in hand — this is what makes it live. */
export async function confirmCardOrderReceipt(id: number): Promise<string> {
  const { data } = await client.post(`/teacher/card-orders/${id}/confirm-receipt`);
  return String(data.message ?? '');
}

export async function getTeacherCardOrders(): Promise<TeacherCardOrder[]> {
  const { data } = await client.get('/teacher/card-orders');
  return (data.data ?? data ?? []) as TeacherCardOrder[];
}

export interface OrderCardPayload {
  enrollment_id: number;
  delivery_address: string;
  payment_option: 'cash_on_delivery' | 'pay_now';
  imageUri?: string | null; // pay-now proof screenshot
}

export async function orderCardForEnrollment(payload: OrderCardPayload): Promise<{ id: number; status: string }> {
  const form = new FormData();
  form.append('enrollment_id', String(payload.enrollment_id));
  form.append('delivery_address', payload.delivery_address);
  form.append('payment_option', payload.payment_option);
  if (payload.payment_option === 'pay_now' && payload.imageUri) {
    const name = payload.imageUri.split('/').pop() || 'proof.jpg';
    const ext = (name.split('.').pop() || 'jpg').toLowerCase();
    form.append('screenshot', { uri: payload.imageUri, name, type: `image/${ext === 'jpg' ? 'jpeg' : ext}` } as any);
  }
  const { data } = await client.post('/teacher/card-orders', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return (data.data ?? data) as { id: number; status: string };
}

// ---------------------------------------------------------------------------
// Tier B — family (student/parent) name-correction requests → teacher review.
// ---------------------------------------------------------------------------

export async function submitMyNameCorrection(payload: { first_name?: string; last_name?: string; reason: string }): Promise<void> {
  await client.post('/me/student-edit-request', payload);
}

export async function submitChildNameCorrection(
  studentId: string | number,
  payload: { first_name?: string; last_name?: string; reason: string },
): Promise<void> {
  await client.post(`/parent/children/${studentId}/edit-request`, payload);
}

/** A cycle bill the teacher may correct, named by its month. */
export interface CorrectableBill {
  invoice_id: number;
  cycle_id: number;
  amount: number;
  paid: number;
  remaining: number;
  status: string;
  /** The open month's bill (else an older month's still owed). */
  current: boolean;
  month: string | null;
  /** Sessions attended out of the cycle's length — «حضر ٠/٨» tells a course that never ran apart. */
  sessions?: number;
  threshold?: number;
  /** Open cycle, nothing attended in 3+ weeks: probably a bill for a course that never ran. */
  never_ran?: boolean;
}
