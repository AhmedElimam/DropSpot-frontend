import client from './client';
import { useShiftSettingsStore } from '@/stores/shiftSettingsStore';

/**
 * Teacher courses management — parity with the web /courses + /courses/{id}/edit.
 * List courses, read/update per-course settings, capture the classroom GPS
 * location (which auto-enables phone check-in), and retire weekly slots. All
 * tenant-scoped server-side to the operating teacher; writes need manage_courses.
 */

/** «الفترة» (founder 2026-11-06): a morning or an evening course; null = not set. */
export type CourseShift = 'morning' | 'evening';

/** «الفترات»: on/off and the hours («HH:mm»). Courses are filed by their groups' start times. */
export interface ShiftSettings {
  enabled: boolean;
  morning: { start: string; end: string };
  evening: { start: string; end: string };
}

export interface CourseSummary {
  id: string;
  name: string;
  grade_name: string | null;
  students_count: number;
  radius_horizontal_meters: number | null;
  has_location: boolean;
  phone_checkin_active: boolean;
  /** door (card scan, absences…) | none (a private lesson: no attendance at all). Absent on older servers = door. */
  attendance_mode?: 'door' | 'none';
  tracks_attendance?: boolean;
  /** The server's words for a private lesson («درس خصوصي · بدون تسجيل حضور»); null on a course with a door. */
  attendance_label?: string | null;
  slot_count: number;
  upcoming_count: number;
  /** Weekly schedule label — weekday + start time, e.g. «الأحد 9:00 AM، الثلاثاء 5:00 PM». */
  schedule_label?: string;
  /** Kept from assistants by the teacher (an assistant never receives a hidden course). Absent on older servers. */
  hidden_from_assistants?: boolean;
  /** How many of its groups the teacher keeps from assistants. */
  hidden_groups_count?: number;
  /** Absent on older servers. */
  shift?: CourseShift | null;
  shift_label?: string | null;
}

export interface CourseSchedule {
  id: string;
  day_of_week: number;
  day_label: string;
  start_time: string;
  end_time: string;
  capacity: number | null;
  upcoming_count: number;
  headcount: number;
  /** This group is kept from assistants (teacher-only switch). */
  hidden_from_assistants?: boolean;
}

export interface CourseDetail {
  id: string;
  name: string;
  grade_name: string | null;
  students_count: number;
  /** The course's seats; null = no limit. Older servers omit it. */
  capacity?: number | null;
  // Settings
  radius_horizontal_meters: number;
  allow_session_swap: boolean;
  shift?: CourseShift | null;
  shift_label?: string | null;
  /** Kept from assistants: the course, its groups, sessions and the students only there. */
  hidden_from_assistants?: boolean;
  attendance_mode?: 'door' | 'none';
  tracks_attendance?: boolean;
  attendance_label?: string | null;
  /** Whether a private lesson may be offered, its cap and its words — the server decides. */
  private_courses?: PrivateCoursesOptions;
  sheet_expected_by_default: boolean;
  sheet_max_mark: number | null;
  sessions_per_billing_cycle: number | null;
  /** «يوم الفاتورة»: bill every N sessions or on a day of the month. Older servers omit it. */
  billing_mode?: 'sessions' | 'date';
  billing_day?: number | null;
  /** The day families of this course most often pay on (else 1) — offered when switching. */
  suggested_billing_day?: number;
  /** YYYY-MM-DD, only on a dated course. */
  next_billing_date?: string | null;
  /** Dated course: this billing month's sessions, counted from the groups' days. */
  sessions_this_month?: number | null;
  /** Live weekly group slots — for the estimate before the day is saved. */
  weekly_sessions?: number;
  cycle_price: number | null;
  booklet_price: number | null;
  booking_price: number | null;
  booklet_is_down_payment?: boolean;
  min_sessions_per_cycle: number;
  max_sessions_per_cycle: number;
  // Location / phone check-in
  has_location: boolean;
  /** The teacher's switch (on by default). Older servers omit it → treat as on. */
  phone_checkin_enabled?: boolean;
  /** Location set AND the switch on. */
  phone_checkin_active: boolean;
  latitude: number | null;
  longitude: number | null;
  location_accuracy_meters: number | null;
  location_source: string | null;
  location_low_confidence: boolean;
  schedules: CourseSchedule[];
  teacher_location_id?: string | null;
  venue_name?: string | null;
}

/** Private lessons (founder 2026-10-12): everything about them comes from the server. */
export interface PrivateCoursesOptions {
  enabled: boolean;
  max_students: number;
  label: string;
  hint: string;
  note: string;
}

export interface CourseSettingsPayload {
  /** Rename the course (schedule master). Grade is not editable. */
  name?: string;
  attendance_mode?: 'door' | 'none';
  radius_horizontal_meters?: number;
  phone_checkin_enabled?: boolean;
  allow_session_swap?: boolean;
  /** null clears it; omit to leave unchanged. */
  shift?: CourseShift | null;
  sheet_expected_by_default?: boolean;
  sheet_max_mark?: number | null;
  sessions_per_billing_cycle?: number;
  billing_mode?: 'sessions' | 'date';
  /** 1–31; a day past the month's end falls on its last day. Required with 'date'. */
  billing_day?: number | null;
  cycle_price?: number | null;
  booklet_price?: number | null;
  booking_price?: number | null;
  /** The course's seats. null = no limit; omit to leave unchanged. Never below the students it holds. */
  capacity?: number | null;
  /** Optional venue. Send null to clear; omit to leave unchanged. */
  teacher_location_id?: string | number | null;
}

export interface LocationPayload {
  latitude: number;
  longitude: number;
  location_accuracy_meters?: number | null;
  location_source?: 'gps' | 'gps_low' | 'manual';
}

// ---- Create (parity with the web create form) ----

export interface CourseFormOptions {
  grades: { id: string; name: string }[];
  terms: { id: string; name: string; ended: boolean; is_current: boolean }[];
  /** The teacher's venues. Empty = they have none, so the field is not offered. */
  venues?: { id: string; name: string; address: string | null }[];
  current_term_id: string | null;
  default_radius: number;
  booklet_is_down_payment?: boolean;
  private_courses?: PrivateCoursesOptions;
}

export interface CreateCoursePayload {
  name: string;
  grade_id: number;
  academic_session_id: number;
  /** "When do you want to start" — ISO date (YYYY-MM-DD). Omit/undefined = start now. */
  starts_at?: string | null;
  code?: string;
  capacity?: number | null;
  /** Optional venue — a label for organising courses; never a check-in anchor. */
  teacher_location_id?: string | number | null;
  radius_horizontal_meters?: number;
  /** Phone (geofence) check-in switch — on when omitted. */
  phone_checkin_enabled?: boolean;
  description?: string;
  slots?: { day_of_week: number; start_time: string; end_time: string }[];
  // Per-course session-swap permission (default on).
  allow_session_swap?: boolean;
  shift?: CourseShift | null;
  /** 'none' = a private lesson with no door. Omitted = door. */
  attendance_mode?: 'door' | 'none';
  // Pricing at creation (empty = disabled/none) — mirrors the web create form.
  sessions_per_billing_cycle?: number;
  cycle_price?: number | null;
  booklet_price?: number | null;
  booking_price?: number | null;
  /** Ask the server whether the name names another grade (422 GRADE_NAME_MISMATCH). */
  grade_check?: boolean;
  /** The teacher saw that warning and keeps the chosen grade. */
  accept_grade_name?: boolean;
}

/** What the server says when a course name names another grade than the chosen one. */
export interface GradeNameMismatch {
  name_says: string;
  chosen_grade_id: string;
  chosen_grade_name: string;
  suggested_grade_id: string | null;
  suggested_grade_name: string | null;
}

export interface CreateCourseResult {
  course: CourseDetail;
  generated: number;
  term_ended: boolean;
}

export async function getCourseFormOptions(): Promise<CourseFormOptions> {
  const { data } = await client.get('/teacher/courses/form-options');
  return (data.data ?? data) as CourseFormOptions;
}

export async function createCourse(payload: CreateCoursePayload): Promise<CreateCourseResult> {
  const { data } = await client.post('/teacher/courses', payload);
  return (data.data ?? data) as CreateCourseResult;
}

export async function getCourses(): Promise<CourseSummary[]> {
  const { data } = await client.get('/teacher/courses');
  if (data?.shift_settings) useShiftSettingsStore.getState().set(data.shift_settings as ShiftSettings);
  return (data.data ?? data ?? []) as CourseSummary[];
}

export async function saveShiftSettings(payload: {
  enabled: boolean; morning_start?: string; morning_end?: string; evening_start?: string; evening_end?: string;
}): Promise<{ settings: ShiftSettings; counts: { morning: number; evening: number }; message: string }> {
  const { data } = await client.put('/teacher/shift-settings', payload);
  const settings = data.data.shift_settings as ShiftSettings;
  useShiftSettingsStore.getState().set(settings);
  return { settings, counts: data.data.counts, message: data.message };
}

export async function getCourseDetail(id: string | number): Promise<CourseDetail> {
  const { data } = await client.get(`/teacher/courses/${id}`);
  return (data.data ?? data) as CourseDetail;
}

export async function updateCourseSettings(id: string | number, payload: CourseSettingsPayload): Promise<CourseDetail> {
  const { data } = await client.patch(`/teacher/courses/${id}`, payload);
  return (data.data ?? data) as CourseDetail;
}

export async function updateCourseLocation(id: string | number, payload: LocationPayload): Promise<CourseDetail> {
  const { data } = await client.post(`/teacher/courses/${id}/location`, payload);
  return (data.data ?? data) as CourseDetail;
}

/** Keep the course from assistants, or give it back — teacher only (the server refuses an assistant). */
export async function setCourseHidden(id: string | number, hidden: boolean): Promise<CourseDetail> {
  const { data } = await client.post(`/teacher/courses/${id}/visibility`, { hidden_from_assistants: hidden });
  return (data.data ?? data) as CourseDetail;
}

/** The same for one group of the course. */
export async function setScheduleHidden(courseId: string | number, scheduleId: string | number, hidden: boolean): Promise<CourseDetail> {
  const { data } = await client.post(`/teacher/courses/${courseId}/schedules/${scheduleId}/visibility`, { hidden_from_assistants: hidden });
  return (data.data ?? data) as CourseDetail;
}

export interface ScheduleEditPayload {
  day_of_week: number;
  start_time: string; // HH:mm, 24h
  end_time: string;
  capacity?: number | null;
}

/** Change a slot's day / time / capacity; untouched upcoming sessions move with it. */
export async function updateCourseSchedule(courseId: string | number, scheduleId: string | number, payload: ScheduleEditPayload): Promise<CourseDetail> {
  const { data } = await client.patch(`/teacher/courses/${courseId}/schedules/${scheduleId}`, payload);
  return (data.data ?? data) as CourseDetail;
}

export async function removeCourseSchedule(courseId: string | number, scheduleId: string | number): Promise<CourseDetail> {
  const { data } = await client.delete(`/teacher/courses/${courseId}/schedules/${scheduleId}`);
  return (data.data ?? data) as CourseDetail;
}

/**
 * HARD-delete a whole course (schedule master) — schedules, sessions, history, everything.
 * Server blocks it (422 COURSE_NOT_DELETABLE) while the course still has active students
 * OR carries collected money (paid invoice/booklet/booking) — transfer/terminate students
 * first; a course with real payment history is kept for the financial record. Irreversible.
 */
export async function deleteCourse(courseId: string | number): Promise<void> {
  await client.delete(`/teacher/courses/${courseId}`);
}
