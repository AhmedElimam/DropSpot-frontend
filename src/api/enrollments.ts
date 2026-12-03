import client from './client';
import type { Enrollment } from '@/types/enrollment';

export async function getStudentEnrollments(studentId: number): Promise<Enrollment[]> {
  const { data } = await client.get(`/students/${studentId}/enrollments`);
  const items = data.data ?? data.enrollments ?? data;
  return Array.isArray(items) ? items.map(extract) : [];
}

/** The removal SMS as the server would send it — shown on the follow-up popup. */
export interface RemovalSms {
  message: string;
  phones: string[];
}

// Soft-terminate (drop) an enrollment — mobile parity for the web action. History
// and past billing are untouched; only future delivery/roster/capacity stop counting.
// defer_sms: the parents' SMS waits for the teacher's «أرسل» on the follow-up popup
// (founder 2026-10-30); the server returns the text and numbers it would use.
export async function terminateEnrollment(enrollmentId: number): Promise<RemovalSms | null> {
  const { data } = await client.post(`/teacher/enrollments/${enrollmentId}/terminate`, { defer_sms: true });
  return (data?.data ?? data)?.sms ?? null;
}

/** Send the removal SMS the teacher chose to send (once per removal). */
export async function sendRemovalSms(enrollmentId: number): Promise<void> {
  await client.post(`/teacher/enrollments/${enrollmentId}/termination-sms`);
}

// Move one student to another of the teacher's OWN courses (drops this enrollment,
// creates a fresh one under the destination). A cross-grade move throws a 422 with
// code 'GRADE_MISMATCH' first; re-call with acceptGradeMismatch=true to confirm it.
export async function transferEnrollment(
  enrollmentId: number,
  toCourseId: number,
  acceptGradeMismatch = false,
  /** «تنقله برضه؟» answered yes to COURSE_FULL (2026-12-03). */
  acceptFull = false,
): Promise<{ message?: string; bill_repriced?: boolean; bill_paid_more?: boolean }> {
  const { data } = await client.post(`/teacher/enrollments/${enrollmentId}/transfer`, {
    to_course_id: toCourseId,
    accept_grade_mismatch: acceptGradeMismatch,
    ...(acceptFull ? { accept_full: true } : {}),
  });
  return { message: data?.message, ...(data?.data ?? {}) };
}

/**
 * The paper register: mark the student PRESENT on the given past sessions of this course
 * (last 90 days). The server also moves the cycle's start back to the earliest known day
 * and re-prices an unpaid invoice. Teacher or an assistant with mark_attendance_manual.
 */
export async function backfillAttendance(
  enrollmentId: number,
  sessionInstanceIds: (number | string)[],
): Promise<{ created: number; skipped: number; started_at: number | null; moved: boolean; repriced: boolean; kept_paid: boolean; invoice_amount: string | null }> {
  const { data } = await client.post(`/teacher/enrollments/${enrollmentId}/backfill-attendance`, {
    session_instance_ids: sessionInstanceIds,
  });
  return data.data ?? data;
}

/**
 * «الطالب على الحصة N» — set where this enrolment stands in its billing cycle (1-based).
 * The server re-prices an unpaid cycle invoice to match; paid ones are never touched.
 * Teacher, or an assistant with manage_students.
 */
export async function setCyclePosition(
  enrollmentId: number,
  joinsAtSession: number,
): Promise<{ position: number; threshold: number; repriced: boolean; kept_paid: boolean; invoice_amount: string | null }> {
  const { data } = await client.post(`/teacher/enrollments/${enrollmentId}/cycle-position`, {
    joins_at_session: joinsAtSession,
  });
  return data.data ?? data;
}

/**
 * Restate what this cycle costs. Use when the POSITION is already right but the figure is
 * not — a part-session, a discount, a number agreed with the family. Teacher only; the
 * previous invoice is cancelled beside the new one rather than edited.
 */
/** Attendance from before the app, as a count for one month; attended 0 removes the month. */
export async function setPriorMonth(enrollmentId: number, month: string, attended: number, held?: number | null) {
  const { data } = await client.post(`/teacher/enrollments/${enrollmentId}/prior-months`, {
    month, attended, ...(held != null ? { held } : {}),
  });
  return (data.data ?? data) as { months: { month: string; label: string; attended: number; held: number | null }[] };
}

/**
 * One plain statement about a bill (founder 2026-10-06): how much, for how many sessions, and
 * how much of it is paid. The bill itself is edited — nothing new issued, nothing cancelled.
 */
export async function setCycleAmount(
  enrollmentId: number,
  bill: { amount: number; sessions?: number | null; paid?: number | null; invoiceId?: number | null },
): Promise<{ invoice: { id: number; amount: number; paid_amount: number; status: string } | null }> {
  const { data } = await client.post(`/teacher/enrollments/${enrollmentId}/cycle-amount`, {
    amount: bill.amount,
    // Written onto the bill's line so the figure says WHAT it buys.
    ...(bill.sessions ? { sessions: bill.sessions } : {}),
    // What the family has paid so far; more than is recorded gets recorded, less is refused.
    ...(bill.paid != null ? { paid: bill.paid } : {}),
    // Which bill — an older month's included; absent = the open cycle's.
    ...(bill.invoiceId ? { invoice_id: bill.invoiceId } : {}),
  });
  return data.data ?? data;
}

/**
 * «سُدِّدت قبل الانضمام» — this cycle's bill was paid before the teacher was on the system.
 * The server marks it settled (whole, or `amount` of it) as prior money: no drawer, no
 * «collected», the next cycle bills normally. Teacher, or an assistant with manage_students
 * (an assistant's word lands in the teacher's review bucket).
 */
export async function settleCycleBeforeJoining(
  enrollmentId: number,
  amount?: number | null,
): Promise<{ applied: number; invoice: { id: number; amount: number; paid_amount: number; prior_paid_amount: number; remaining: number; status: string } | null }> {
  const { data } = await client.post(`/teacher/enrollments/${enrollmentId}/settled-before-joining`, amount ? { amount } : {});
  return data.data ?? data;
}

function extract(item: any): Enrollment {
  const a = item.attributes ?? item;
  return {
    id: parseInt(item.id, 10),
    student_id: a.student_id,
    course_id: a.course_id,
    teacher_id: a.teacher_id,
    academic_session_id: a.academic_session_id,
    status: a.status,
    enrolled_at: a.enrolled_at,
    course: a.course,
    teacher: a.teacher,
  };
}

// ── «تسجيل شهر سابق»: a month before the student joined — its sessions and its fee, owed now ──
export interface PriorBillingDay { id: number | string; date: string; label: string; time: string; recorded: string | null }
export interface PriorBillingMonth {
  month: string;
  label: string;
  days: PriorBillingDay[];
  invoice: { id: number; number: string; amount: string; paid: string; remaining: string; status: string } | null;
  suggested_amount: string | null;
}

export async function getPriorBillingMonths(enrollmentId: number): Promise<{ months: PriorBillingMonth[]; course: { id: number; name: string | null; cycle_price: string | null } }> {
  const { data } = await client.get(`/teacher/enrollments/${enrollmentId}/prior-billing-months`);
  return data.data ?? data;
}

export async function recordPriorBillingMonth(enrollmentId: number, payload: { month: string; session_ids: (number | string)[]; amount?: number }): Promise<{ month: PriorBillingMonth; created: number; billed: boolean; message: string }> {
  const { data } = await client.post(`/teacher/enrollments/${enrollmentId}/prior-billing-months`, payload);
  return { ...(data.data ?? data), message: String(data.message ?? '') };
}
