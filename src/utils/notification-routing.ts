import type { UserRole } from '@/stores/authStore';

/**
 * Where a notification takes you when tapped — from the in-app feed or from a push (the
 * FCM payload is `type` + the same `data` the row carries), so both taps land in one place.
 *
 * The server sends no route: a row is `type` plus entity ids (student_id, ticket_id,
 * expense_id, …). This table turns those into the screen where the thing can be dealt
 * with. Returns null when there is nowhere better than the feed itself; the tap then only
 * marks the row read. Kept per ROLE because the same type means a different screen to a
 * parent (their child) and to a teacher (the student's profile).
 *
 * For an assistant, `can` keeps a tap off a screen the server would refuse them
 * (founder 2026-09-26: never show what they can't use) — the row is still readable, it
 * just doesn't open anything.
 */
export type NotificationRouteInput = {
  role: UserRole | null;
  type: string;
  data?: Record<string, unknown> | null;
  /** Ability check for assistants; true for everyone else. */
  can?: (ability: string) => boolean;
};

function id(data: Record<string, unknown> | null | undefined, ...keys: string[]): string | null {
  for (const k of keys) {
    const v = data?.[k];
    if (v === 0 || (v != null && v !== '')) return String(v);
  }
  return null;
}

/** Admin-ticket lifecycle types reach whoever filed the ticket, whatever their role. */
const ADMIN_TICKET_TYPES = new Set(['admin_ticket_reply', 'admin_ticket_resolved', 'admin_ticket_waiting', 'admin_ticket_progress']);

function teacherRoute(type: string, data: Record<string, unknown> | null | undefined, isAssistant: boolean, can: (a: string) => boolean): string | null {
  const student = id(data, 'student_id');
  const session = id(data, 'session_instance_id', 'session_id');
  const course = id(data, 'course_id');

  if (ADMIN_TICKET_TYPES.has(type)) return '/(teacher)/resolution';
  // The platform subscription: the bill, the late price, the wall — all one screen.
  if (type.startsWith('subscription_')) return isAssistant ? null : '/(teacher)/subscription';

  switch (type) {
    // ── مدام روز's 11 am «ورقة النهارده»: the day's sessions ──
    case 'rose_briefing':
      return '/(teacher)/sessions';
    // «حصص من غير حضور» (2026-12-05): the system cancelled a session nobody was checked in at.
    case 'session_no_checkin':
      return can('cancel_sessions') || can('manage_sessions') ? '/(teacher)/unchecked-sessions' : '/(teacher)/sessions';
    // A week with no check-in — the kind reminder opens the sessions, to start at the door.
    case 'checkin_reminder':
      return '/(teacher)/sessions';
    // ── complaints («الاعتراضات») ──
    case 'complaint_filed':
    case 'complaint_review':
      return '/(teacher)/complaints';
    // ── students ──
    case 'invitation_accepted':
    case 'guardian_disputed':
    case 'student_report_safety':
    // «لم يحلّ مرتين متتاليتين»: the student's profile, where the homework section says so.
    case 'homework_streak':
      return student ? `/(teacher)/students/${student}` : '/(teacher)/students';
    case 'left_early':
    // «فيه واجب»: an hour before a session with homework to grade (2026-11-11).
    case 'homework_check_reminder':
    // The morning's «واجبات النهارده» (one group → its session) and the after-session nudge (2026-12-05).
    case 'homework_morning_reminder':
    case 'homework_grade_reminder':
    case 'assistant_checkin_review':
    case 'assistant_session_created':
    case 'assistant_session_cancelled':
      return session ? `/(teacher)/sessions/${session}` : '/(teacher)/sessions';
    case 'booking_request':
      return can('manage_students') ? '/(teacher)/booking-requests' : null;
    case 'student_edit_request_family':
    case 'student_edit_result':
    case 'assistant_report_review':
      return '/(teacher)/resolution';
    case 'card_order_delivered':
      return can('manage_students') ? '/(teacher)/students?segment=cards' : null;

    // ── courses ──
    case 'assistant_course_created':
    case 'assistant_schedule_created':
      return course ? `/(teacher)/courses/${course}` : '/(teacher)/courses';

    // ── money ──
    case 'payment_proof_submitted':
    case 'payment_proof':
      return can('review_payment_proofs') ? '/(teacher)/payment-proofs' : null;
    case 'billing_override_granted_by_assistant':
      // The override itself is listed on the home screen; with a student, their profile.
      return student ? `/(teacher)/students/${student}` : '/(teacher)/(tabs)';
    case 'assistant_action_review':
      return isAssistant ? null : '/(teacher)/assistant-actions';
    case 'financial_report':
      return isAssistant ? null : '/(teacher)/insights';
    case 'subscription_expired':
      return isAssistant ? null : '/(teacher)/settings';

    // ── مدام روز ──
    case 'cash_review': {
      const expense = id(data, 'expense_id');
      return expense && can('scan_attendance') ? `/(teacher)/expense-thread?id=${expense}` : null;
    }
    case 'cash_gap': {
      const row = id(data, 'reconciliation_id');
      if (isAssistant) return can('scan_attendance') ? '/(teacher)/cash-reconcile' : null;
      return row ? `/(teacher)/cash-review?id=${row}` : '/(teacher)/cash-reconcile';
    }
    case 'cash_handover':
    case 'cash_reconciliation':
    case 'cash_insight':
      return can('scan_attendance') ? '/(teacher)/cash-reconcile' : null;
    case 'expense_reminder':
      return can('scan_attendance') ? '/(teacher)/expenses' : null;

    // New streaks of unexcused absences (attendance:notify-termination-candidates).
    case 'termination_candidate':
      return '/(teacher)/resolution';

    // ── phone / tickets ──
    case 'device_pending_scans':
      return '/(teacher)/reconcile';
    // A parent opened a ticket (founder 2026-10-06), or replied on one.
    case 'ticket_new':
    case 'ticket_reply': {
      const ticket = id(data, 'ticket_id');
      return ticket ? `/(teacher)/tickets/${ticket}` : '/(teacher)/tickets';
    }
    // A locked student asks this teacher to correct their parent's number (2026-10-26).
    case 'parent_number_request': {
      return can('manage_students') ? '/(teacher)/resolution' : null;
    }
    default:
      return null;
  }
}

function parentRoute(type: string, data: Record<string, unknown> | null | undefined): string | null {
  const student = id(data, 'student_id', 'studentId');
  const child = student ? `/(parent)/child/${student}` : '/(parent)/(tabs)';

  if (ADMIN_TICKET_TYPES.has(type)) return '/(parent)/support';

  switch (type) {
    // A decided complaint: a payment one lands on the invoices; attendance / grade ones on
    // the children list (the decision names no child to open directly).
    case 'complaint_decided':
      return data?.type === 'payment' ? '/(parent)/(tabs)/invoices' : '/(parent)/children';
    case 'payment_received':
    case 'invoice':
    case 'invoice_new':
    case 'invoice_overdue':
    case 'payment_proof_approved':
    case 'payment_proof_rejected':
    case 'billing_override_granted':
      return '/(parent)/(tabs)/invoices';
    case 'monthly_report':
    case 'student_report':
      return '/(parent)/report-cards';
    case 'daily_digest':
      return '/(parent)/today';
    // الناظر's 11 am sheet: today's sessions, absences and bills — his office.
    case 'nazer_morning':
      return '/(parent)/nazer';
    // الناظر reports a session note written after that day's digest (founder 2026-10-22).
    case 'session_notes':
      return student ? `/(parent)/session-notes?student_id=${student}` : '/(parent)/session-notes';
    // «واجب جديد» given after that day's digest went (founder 2026-11-03).
    case 'homework':
    case 'homework_streak':
      return student ? `/(parent)/homework?student_id=${student}` : '/(parent)/homework';
    case 'attendance':
    case 'absence':
    case 'attendance_risk':
    case 'left_early':
    case 'grade':
    case 'special_session':
    case 'session_makeup':
    case 'enrollment_approved':
    case 'enrollment_transfer':
    case 'student_termination':
    case 'session_swap':
    case 'discrepancy_resolved':
    case 'excuse_resolved':
    case 'card_issued':
    case 'card_handover':
    case 'precard_invitation':
    case 'graduation_notice':
    case 'student_linked':
      return child;
    // The sibling gate's confirm/deny card lives on the parent home screen.
    case 'sibling_claim':
      return '/(parent)/(tabs)';
    case 'student_edit_result':
      return '/(parent)/children';
    case 'parent_number_approved':
      return '/(parent)/profile';
    // The teacher opened a ticket with the parent (founder 2026-10-21), or replied on one.
    case 'ticket_new':
    case 'ticket_reply': {
      const ticket = id(data, 'ticket_id');
      return ticket ? `/(parent)/tickets/${ticket}` : '/(parent)/tickets';
    }
    default:
      return null;
  }
}

function studentRoute(type: string, data: Record<string, unknown> | null | undefined): string | null {
  if (ADMIN_TICKET_TYPES.has(type)) return '/(student)/support';

  switch (type) {
    // A decided complaint opens where the disputed record lives.
    case 'complaint_decided':
      return data?.type === 'grade' ? '/(student)/marks' : data?.type === 'payment' ? '/(student)/(tabs)/invoices' : '/(student)/attendance';
    case 'invoice_new':
    case 'invoice_overdue':
    case 'payment_received':
      return '/(student)/(tabs)/invoices';
    case 'grade':
      return '/(student)/marks';
    case 'nazer_morning':
      return '/(student)/nazer';
    // الناظر's day summary and a late session note: the student's notes history.
    case 'daily_digest':
    case 'session_notes':
      return '/(student)/session-notes';
    // «واجب جديد»: the teacher gave homework at a session.
    case 'homework':
    case 'homework_streak':
    // الناظر, before the session the homework is due at (2026-11-11).
    case 'homework_due_reminder':
      return '/(student)/homework';
    case 'card_preparing':
    case 'card_released':
      return '/(student)/order-card';
    case 'special_session':
    case 'session_makeup':
    case 'booking_request_result':
    case 'parent_unreachable':
      return '/(student)/(tabs)';
    case 'student_edit_result':
      return '/(student)/profile';
    // The teacher decided their «wrong parent number» request: the lock screen shows it.
    case 'parent_number_request_result':
      return '/(student)/(tabs)';
    // Their own ticket with a teacher (founder 2026-10-26).
    case 'ticket_new':
    case 'ticket_reply': {
      const ticket = id(data, 'ticket_id');
      return ticket ? `/(student)/tickets/${ticket}` : '/(student)/tickets';
    }
    default:
      return null;
  }
}

/**
 * A route the SERVER put on the notification (`data.route`) wins over the table, so a new
 * notification type reaches the right screen with no app change — as long as the path is
 * this role's own ('/(teacher)/…' for a teacher or assistant) and carries no scheme.
 */
export function serverRoute(role: UserRole | null, data: Record<string, unknown> | null | undefined): string | null {
  const r = data?.route;
  if (typeof r !== 'string' || !/^\/\((teacher|parent|student|admin)\)\/[^\s]*$/.test(r)) return null;
  const group = r.slice(2, r.indexOf(')'));
  const own = role === 'assistant' ? 'teacher' : role;
  return group === own ? r : null;
}

export function notificationRouteFor({ role, type, data, can }: NotificationRouteInput): string | null {
  const allow = can ?? (() => true);
  const sent = serverRoute(role, data);
  if (sent) return sent;
  switch (role) {
    case 'teacher':
      return teacherRoute(type, data, false, () => true);
    case 'assistant':
      return teacherRoute(type, data, true, allow);
    case 'parent':
      return parentRoute(type, data);
    case 'student':
      return studentRoute(type, data);
    default:
      return null;
  }
}

/** The parent mapping under its old name — kept for the parent layout's push handler. */
export function notificationRoute(type: string, data?: Record<string, unknown> | null): string | null {
  return parentRoute(type, data);
}
