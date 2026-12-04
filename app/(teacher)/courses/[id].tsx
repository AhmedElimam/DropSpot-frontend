import { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Alert } from '@/ui/dialog';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useTranslation } from 'react-i18next';
import * as Location from 'expo-location';
import { useQuery } from '@tanstack/react-query';
import { fonts } from '@/theme/typography';
import { colors, spacing, radius } from '@/theme/index';
import { Icon } from '@/components/ui/Icon';
import { TimePicker, formatTime12 } from '@/components/ui/TimePicker';
import { SheetModal } from '@/components/ui/SheetModal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/ui/Button';
import { SelectField } from '@/components/ui/SelectField';
import { FormScreen, FormCard, Field, Input, NumberInput, Stepper, SwitchRow, Banner, DayPicker, TimeRangeRow, Chips } from '@/components/ui/Form';
import { useCourseDetail, useUpdateCourseSettings, useUpdateCourseLocation, useRemoveSchedule, useUpdateSchedule, useDeleteCourse, useSetCourseHidden, useSetScheduleHidden } from '@/hooks/useCourses';
import { getCourseFormOptions } from '@/api/courses';
import { useTeacherOnboarding } from '@/hooks/useTeacherOnboarding';
import { formatNumber, formatDateOnly } from '@/utils/format';
import { getFriendlyErrorMessage } from '@/utils/errors';
import { Surface } from '@/ui/surfaces';
import type { CourseSchedule } from '@/api/courses';

// Matches Course::PREFERRED_ACCURACY_METERS — a worse GPS fix is flagged low-confidence.
const PREFERRED_ACCURACY = 20;

export default function CourseDetailScreen() {
  const { t } = useTranslation();
  // An assistant sees only what they can change (founder 2026-09-26): settings and slot
  // removal need manage_courses, a new slot manage_sessions; the check-in anchor and
  // deleting the course are the teacher's alone. Each gate is the Surface's
  // `assistantNeeds`, so the server's `ui.gates` can open a control without an app update.
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: course, isLoading } = useCourseDetail(id);
  // Teacher's down-payment IS the booklet → a separate booking price doesn't apply.
  const bookletIsDownPayment = course?.booklet_is_down_payment ?? false;
  const { data: onboarding } = useTeacherOnboarding();
  const saveSettings = useUpdateCourseSettings(id);
  const saveLocation = useUpdateCourseLocation(id);
  const removeSlot = useRemoveSchedule(id);
  const [editing, setEditing] = useState<CourseSchedule | null>(null);
  const deleteCourse = useDeleteCourse(id);
  // Kept from assistants (founder 2026-10-30) — the teacher's alone, saved the moment it flips.
  const setHidden = useSetCourseHidden(id);
  const setSlotHidden = useSetScheduleHidden(id);

  // Editable settings mirror the web edit form; seeded once the detail loads.
  const [name, setName] = useState('');
  const [radius_, setRadius] = useState(20);
  const [geofence, setGeofence] = useState(true);
  const [allowSwap, setAllowSwap] = useState(true);
  const [privateLesson, setPrivateLesson] = useState(false);
  const [sheetDefault, setSheetDefault] = useState(false);
  const [sheetMax, setSheetMax] = useState('');
  const [capacity, setCapacity] = useState('');
  const [perCycle, setPerCycle] = useState<number | null>(null);
  const [cyclePrice, setCyclePrice] = useState('');
  const [bookletPrice, setBookletPrice] = useState('');
  const [bookingPrice, setBookingPrice] = useState('');
  const [hasBooklet, setHasBooklet] = useState(false);
  const [hasBooking, setHasBooking] = useState(false);
  // «يوم الفاتورة»
  const [billingMode, setBillingMode] = useState<'sessions' | 'date'>('sessions');
  const [billingDay, setBillingDay] = useState('');
  const [capturing, setCapturing] = useState(false);
  const [seeded, setSeeded] = useState(false);
  // Optional venue — the same list the create form uses; without venues the field is not offered.
  const [venueId, setVenueId] = useState<string | null>(null);
  const { data: formOptions } = useQuery({ queryKey: ['course-form-options'], queryFn: getCourseFormOptions, staleTime: 300_000 });
  const venues = formOptions?.venues ?? [];

  useEffect(() => {
    if (course && !seeded) {
      setName(course.name ?? '');
      setRadius(course.radius_horizontal_meters ?? 20);
      setGeofence(course.phone_checkin_enabled ?? true);
      setAllowSwap(course.allow_session_swap ?? true);
      setPrivateLesson(course.attendance_mode === 'none');
      setSheetDefault(course.sheet_expected_by_default);
      setSheetMax(course.sheet_max_mark != null ? String(course.sheet_max_mark) : '');
      setCapacity(course.capacity != null ? String(course.capacity) : '');
      setPerCycle(course.sessions_per_billing_cycle);
      setBillingMode(course.billing_mode === 'date' ? 'date' : 'sessions');
      setBillingDay(String(course.billing_day ?? course.suggested_billing_day ?? 1));
      setCyclePrice(course.cycle_price != null ? String(course.cycle_price) : '');
      setBookletPrice(course.booklet_price != null ? String(course.booklet_price) : '');
      setBookingPrice(course.booking_price != null ? String(course.booking_price) : '');
      setHasBooklet(course.booklet_price != null);
      setHasBooking(course.booking_price != null);
      setVenueId(course.teacher_location_id ?? null);
      setSeeded(true);
    }
  }, [course, seeded]);

  const onSaveSettings = () => {
    if (!name.trim()) { Alert.alert(t('common.error'), t('teacher.course_name_required')); return; }
    const day = Number(billingDay.trim());
    if (billingMode === 'date' && !(day >= 1 && day <= 31)) { Alert.alert(t('common.error'), t('course_ui.billing_day_invalid')); return; }
    saveSettings.mutate(
      {
        name: name.trim(),
        teacher_location_id: venueId,
        radius_horizontal_meters: radius_,
        phone_checkin_enabled: privateLesson ? false : geofence,
        allow_session_swap: privateLesson ? false : allowSwap,
        attendance_mode: privateLesson ? 'none' : 'door',
        sheet_expected_by_default: sheetDefault,
        sheet_max_mark: sheetMax.trim() ? Number(sheetMax.trim()) : null,
        sessions_per_billing_cycle: perCycle ?? undefined,
        // Only when the server knows the setting — an older server would ignore it anyway.
        ...(course?.billing_mode !== undefined ? { billing_mode: billingMode, ...(billingMode === 'date' ? { billing_day: day } : {}) } : {}),
        cycle_price: cyclePrice.trim() ? Number(cyclePrice.trim()) : null,
        booklet_price: hasBooklet && bookletPrice.trim() ? Number(bookletPrice.trim()) : null,
        booking_price: hasBooking && !bookletIsDownPayment && bookingPrice.trim() ? Number(bookingPrice.trim()) : null,
        // Only when the server sent it: an older server's page must never clear the course's seats.
        ...(course?.capacity !== undefined ? { capacity: capacity.trim() && Number(capacity.trim()) > 0 ? Number(capacity.trim()) : null } : {}),
      },
      {
        onSuccess: () => Alert.alert(t('teacher.course_saved')),
        // The server's own words when it says why (e.g. seats below the students already in it).
        onError: (e) => Alert.alert(t('common.error'), getFriendlyErrorMessage(e) || t('teacher.course_save_failed')),
      },
    );
  };

  const captureLocation = async () => {
    setCapturing(true);
    try {
      // 1) OS-level location services must be on.
      const enabled = await Location.hasServicesEnabledAsync();
      if (!enabled) { Alert.alert(t('teacher.location_services_off_title'), t('teacher.location_services_off_hint')); return; }
      // 2) App permission.
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') { Alert.alert(t('teacher.location_denied_title'), t('teacher.location_denied_hint')); return; }
      // 3) A fresh fix. 'High' (not 'Highest') is far more reliable INDOORS — a classroom —
      //    where Highest can hang/throw. Fall back to the last known fix so a slow GPS
      //    never blocks the teacher entirely.
      let pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => null);
      if (!pos) pos = await Location.getLastKnownPositionAsync();
      if (!pos) { Alert.alert(t('teacher.location_no_fix_title'), t('teacher.location_no_fix_hint')); return; }

      const acc = pos.coords.accuracy ?? undefined;
      saveLocation.mutate(
        { latitude: pos.coords.latitude, longitude: pos.coords.longitude, location_accuracy_meters: acc, location_source: acc != null && acc > PREFERRED_ACCURACY ? 'gps_low' : 'gps' },
        {
          onSuccess: (fresh) => Alert.alert(t('teacher.location_saved'), fresh.location_low_confidence ? t('teacher.location_low_confidence') : t('teacher.phone_checkin_on')),
          // Surface the server's own reason (validation / auth) instead of a generic line.
          onError: (e: any) => Alert.alert(t('common.error'), e?.response?.data?.message ?? t('teacher.location_save_failed')),
        },
      );
    } catch (e: any) {
      // Surface the real device error so a persistent failure is diagnosable.
      Alert.alert(t('common.error'), e?.message ? String(e.message) : t('teacher.location_capture_failed'));
    } finally {
      setCapturing(false);
    }
  };

  // Hard-delete the whole course (schedule master). Server blocks it while active students remain (422).
  const confirmDeleteCourse = () => {
    Alert.alert(t('enroll_ui.delete_course_title'), t('enroll_ui.delete_course_body'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('enroll_ui.delete_forever'), style: 'destructive', onPress: () => deleteCourse.mutate(undefined, { onSuccess: () => router.back(), onError: (e: any) => Alert.alert(t('common.error'), e?.response?.data?.message ?? t('enroll_ui.delete_course_failed')) }) },
    ]);
  };

  const toggleHidden = (hidden: boolean) => setHidden.mutate(hidden, {
    onSuccess: () => Alert.alert('', t(hidden ? 'course_ui.hidden_course_on' : 'course_ui.hidden_course_off')),
    onError: (e: any) => Alert.alert(t('common.error'), e?.response?.data?.message ?? t('course_ui.hidden_failed')),
  });
  const toggleSlotHidden = (slot: CourseSchedule) => {
    const hidden = !slot.hidden_from_assistants;
    setSlotHidden.mutate({ scheduleId: slot.id, hidden }, {
      onSuccess: () => Alert.alert('', t(hidden ? 'course_ui.hidden_group_on' : 'course_ui.hidden_group_off')),
      onError: (e: any) => Alert.alert(t('common.error'), e?.response?.data?.message ?? t('course_ui.hidden_failed')),
    });
  };

  const retireSlot = (slot: CourseSchedule) => {
    Alert.alert(t('teacher.retire_slot_title'), `${slot.day_label} ${formatTime12(slot.start_time)}`, [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('teacher.retire_slot_confirm'), style: 'destructive', onPress: () => removeSlot.mutate(slot.id, { onError: (e: any) => Alert.alert(t('common.error'), e?.response?.data?.message ?? t('teacher.retire_slot_failed')) }) },
    ]);
  };

  if (isLoading || !course) {
    return <FormScreen title={t('teacher.courses_title')} loading><View /></FormScreen>;
  }

  const located = course.has_location;
  // A private lesson (no door): offered while the server allows it, or while the course
  // already is one — so it can always be put back on a door.
  const privateOptions = course.private_courses;
  const canChoosePrivate = !!privateOptions?.enabled || course.attendance_mode === 'none';
  const venueOptions = [{ key: '', label: t('enroll_ui.no_venue') }, ...venues.map((v) => ({ key: v.id, label: v.address ? `${v.name} — ${v.address}` : v.name }))];

  return (
    <Surface id="screen.teacher.courses.detail" screen>
    <FormScreen title={course.name} subtitle={course.grade_name ?? undefined}>
      {/* Where the phone check-in anchors — the card's colour IS the status. */}
      {onboarding?.active && !privateLesson ? <Surface id="teacher.course_detail.onboarding_banner"><Banner tone="info" text={t('onboarding.location_hint')} /></Surface> : null}
      {canChoosePrivate ? (
        <Surface id="teacher.course_detail.attendance_mode" assistantNeeds="manage_courses">
        <FormCard icon="attendance" title={t('course_ui.private_section')} tint={privateLesson ? colors.brand : colors.borderStrong}
          hint={privateLesson ? privateOptions?.note : undefined}>
          <SwitchRow first title={t('course_ui.private_label')}
            hint={privateLesson ? `${privateOptions?.hint ?? ''} ${t('course_ui.private_max', { n: formatNumber(privateOptions?.max_students ?? 0) })}` : t('course_ui.private_off_hint')}
            value={privateLesson} onChange={setPrivateLesson} />
        </FormCard>
        </Surface>
      ) : null}
      {privateLesson ? null : (
      <Surface id="teacher.course_detail.location">
      <FormCard icon="location"
        title={t(!geofence ? 'course_ui.geofence_off_title' : located ? 'teacher.phone_checkin_auto_on' : 'teacher.phone_checkin_off')}
        hint={t(!geofence ? 'course_ui.geofence_off_card_hint' : located ? 'teacher.location_set_hint' : 'teacher.location_missing_hint')}
        tint={!geofence ? colors.borderStrong : located ? colors.success : colors.warning}>
          <Surface id="teacher.course_detail.location.geofence" assistantNeeds="manage_courses">
          <View style={{ marginBottom: spacing.md }}>
            <SwitchRow title={t('course_ui.geofence_label')} hint={t(geofence ? 'course_ui.geofence_hint' : 'course_ui.geofence_off_hint')} value={geofence} onChange={setGeofence} first />
            {geofence ? (
              <Field label={t('teacher.radius_label')}>
                <Stepper value={radius_} min={5} max={50} step={5} onChange={setRadius} suffix={t('teacher.meters')} />
              </Field>
            ) : null}
          </View>
          </Surface>
        {located && course.latitude != null ? (
          <Text style={{ alignSelf: 'flex-start', fontFamily: fonts.medium, fontSize: 12, color: colors.textTertiary, writingDirection: 'ltr' }}>
            {course.latitude.toFixed(6)}, {course.longitude?.toFixed(6)}{course.location_accuracy_meters != null ? ` · ±${Math.round(course.location_accuracy_meters)}m` : ''}
          </Text>
        ) : null}
        {located && course.location_low_confidence ? <Banner tone="warn" text={t('teacher.location_low_confidence')} style={{ marginTop: spacing.sm, marginBottom: 0 }} /> : null}
          <Surface id="teacher.course_detail.location.capture_button" assistantNeeds="teacher">
          <View style={{ marginTop: spacing.md }}>
            <Button title={t(located ? 'teacher.recapture_location' : 'teacher.capture_location')} onPress={captureLocation} loading={capturing || saveLocation.isPending} variant={located ? 'outline' : 'primary'} />
          </View>
          </Surface>
      </FormCard>
      </Surface>
      )}

          <Surface id="teacher.course_detail.basics" assistantNeeds="manage_courses">
          <FormCard icon="book" title={t('teacher.section_basics')}>
            <Field label={t('teacher.course_name_label')} first>
              <Input value={name} onChangeText={setName} placeholder={t('teacher.course_name_label')} maxLength={255} />
            </Field>
            {/* «الفترة» is filed from the groups' times (founder 2026-11-07) — shown, not chosen. */}
            <Field label={t('course_shift.label')} hint={t('course_shift.auto_hint')}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: course?.shift ? colors.brand : colors.textSecondary }}>
                {course?.shift_label ?? (course?.shift ? t(`course_shift.${course.shift}`) : t('course_shift.none'))}
              </Text>
            </Field>
            <Field label={t('enroll_ui.venue_label')} hint={t('form_ui.optional')}>
              {venues.length > 0 ? (
                <SelectField value={venueId ?? ''} options={venueOptions} placeholder={t('enroll_ui.no_venue')} onChange={(v) => setVenueId(v || null)} />
              ) : (
                <Surface id="teacher.course_detail.basics.add_venues_link" assistantNeeds="teacher">
                <TouchableOpacity onPress={() => router.push('/(teacher)/venues' as Href)} activeOpacity={0.8}
                  style={{ minHeight: 48, borderRadius: radius.lg, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.brand, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: spacing.sm, backgroundColor: colors.brandTint }}>
                  <Icon name="add" size={16} color={colors.brand} />
                  <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: colors.brand }}>{t('enroll_ui.add_venues_first')}</Text>
                </TouchableOpacity>
                </Surface>
              )}
            </Field>
          </FormCard>
          </Surface>

          <Surface id="teacher.course_detail.settings" assistantNeeds="manage_courses">
          <FormCard icon="attendance" title={t('teacher.settings_section')} tint={colors.accent}>
            {privateLesson ? null : <SwitchRow first title={t('teacher.allow_swap_label')} hint={t('teacher.allow_swap_hint')} value={allowSwap} onChange={setAllowSwap} />}
            <SwitchRow first={privateLesson} title={t('teacher.sheet_default_label')} hint={t('teacher.sheet_default_hint')} value={sheetDefault} onChange={setSheetDefault} />
            <Field label={t('teacher.sheet_max_label')} hint={t('form_ui.optional')}>
              <NumberInput value={sheetMax} onChangeText={setSheetMax} decimals placeholder={t('teacher.optional')} />
            </Field>
            {course.capacity !== undefined ? (
              <Field label={t('teacher.capacity')} hint={t('course_ui.capacity_hint', { n: formatNumber(course.students_count) })}>
                <NumberInput value={capacity} onChangeText={setCapacity} placeholder={t('course_ui.capacity_none')} maxLength={4} suffix={t('course_ui.capacity_unit')} />
              </Field>
            ) : null}
          </FormCard>
          </Surface>

          <Surface id="teacher.course_detail.billing" assistantNeeds="manage_courses">
          <FormCard icon="money" title={t('teacher.billing_section')} tint={colors.success}>
            {course.billing_mode !== undefined ? (
              <Field label={t('course_ui.billing_when')} first>
                <Chips fill tint={colors.success} value={billingMode} onChange={setBillingMode}
                  options={[{ key: 'sessions', label: t('course_ui.billing_by_sessions') }, { key: 'date', label: t('course_ui.billing_by_date') }]} />
              </Field>
            ) : null}
            {billingMode === 'date' ? (
              <Field label={t('course_ui.billing_day_label')}
                hint={course.billing_mode === 'date' && course.next_billing_date
                  ? t('course_ui.billing_next', { date: formatDateOnly(course.next_billing_date, { day: 'numeric', month: 'long' }) })
                  : t('course_ui.billing_day_suggested', { n: formatNumber(course.suggested_billing_day ?? 1) })}>
                <NumberInput value={billingDay} onChangeText={setBillingDay} maxLength={2} suffix={t('course_ui.billing_day_unit')} />
                <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textSecondary, marginTop: spacing.xs, lineHeight: 18 }}>{t('course_ui.billing_day_hint')}</Text>
              </Field>
            ) : null}
            {billingMode === 'date' ? (
              <Field label={t('course_ui.per_month_label')}>
                <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: colors.textPrimary, lineHeight: 21 }}>
                  {course.billing_mode === 'date' && course.sessions_this_month
                    ? t('course_ui.per_month_counted', { n: formatNumber(course.sessions_this_month) })
                    : t('course_ui.per_month_auto', { n: formatNumber(Math.max(1, course.weekly_sessions ?? 0) * 4) })}
                </Text>
              </Field>
            ) : (
            <Field label={t('teacher.per_cycle_label')} first={course.billing_mode === undefined}>
              <Stepper value={perCycle ?? course.min_sessions_per_cycle} min={course.min_sessions_per_cycle} max={course.max_sessions_per_cycle} step={1} onChange={setPerCycle} suffix={t('teacher.sessions_unit')} />
            </Field>
            )}
            <Field label={t('teacher.cycle_price_label')}>
              <NumberInput value={cyclePrice} onChangeText={setCyclePrice} decimals placeholder={t('teacher.egp')} suffix={t('teacher.egp')} />
            </Field>
            <SwitchRow title={t('teacher.booklet_price_label')} value={hasBooklet} onChange={(v) => { setHasBooklet(v); if (!v) setBookletPrice(''); }} />
            {hasBooklet ? <View style={{ marginTop: spacing.sm }}><NumberInput value={bookletPrice} onChangeText={setBookletPrice} decimals placeholder={t('teacher.egp')} suffix={t('teacher.egp')} /></View> : null}
            <SwitchRow title={t('teacher.booking_price_label')} hint={bookletIsDownPayment ? t('teacher.booking_is_booklet') : undefined}
              value={hasBooking && !bookletIsDownPayment} disabled={bookletIsDownPayment} onChange={(v) => { setHasBooking(v); if (!v) setBookingPrice(''); }} />
            {hasBooking && !bookletIsDownPayment ? <View style={{ marginTop: spacing.sm }}><NumberInput value={bookingPrice} onChangeText={setBookingPrice} decimals placeholder={t('teacher.egp')} suffix={t('teacher.egp')} /></View> : null}
          </FormCard>
          </Surface>

          <Surface id="teacher.course_detail.save_button" assistantNeeds="manage_courses">
          <View style={{ marginBottom: spacing.lg }}>
            <Button title={t('teacher.save_settings')} onPress={onSaveSettings} loading={saveSettings.isPending} variant="primary" />
          </View>
          </Surface>

      {/* Kept from assistants — the teacher's alone; a hidden course never reaches an assistant. */}
      <Surface id="teacher.course_detail.hidden_from_assistants" assistantNeeds="teacher">
      <FormCard icon="eyeOff" title={t('course_ui.hidden_section')} tint={course.hidden_from_assistants ? colors.brand : colors.borderStrong}>
        <SwitchRow first title={t('course_ui.hidden_label')}
          hint={t(course.hidden_from_assistants ? 'course_ui.hidden_on_hint' : 'course_ui.hidden_off_hint')}
          value={!!course.hidden_from_assistants} disabled={setHidden.isPending} onChange={toggleHidden} />
      </FormCard>
      </Surface>

      {/* Weekly slots */}
      <Surface id="teacher.course_detail.slots">
      <FormCard icon="calendar" title={t('teacher.slots_section')} tint={colors.accent}
        action={(
          <Surface id="teacher.course_detail.slots.add_button" assistantNeeds="manage_sessions">
          <TouchableOpacity onPress={() => router.push({ pathname: '/(teacher)/schedule-new', params: { courseId: id } } as Href)} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: spacing.md, height: 34, borderRadius: radius.full, backgroundColor: colors.accentLight }}>
            <Icon name="add" size={16} color={colors.accentText} />
            <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: colors.accentText }}>{t('teacher.add_slot')}</Text>
          </TouchableOpacity>
          </Surface>
        )}>
        {course.schedules.length === 0 ? (
          <Text style={{ fontFamily: fonts.regular, fontSize: 13, color: colors.textSecondary }}>{t('teacher.no_slots')}</Text>
        ) : (
          course.schedules.map((slot) => (
            <View key={slot.id} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.surfaceSunken, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, borderStartWidth: 4, borderStartColor: colors.accent, padding: spacing.md, marginBottom: spacing.sm }}>
              <View style={{ width: 44, alignItems: 'center' }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: colors.textPrimary }} numberOfLines={1} adjustsFontSizeToFit>{slot.day_label}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: colors.textPrimary }}>{formatTime12(slot.start_time)} – {formatTime12(slot.end_time)}</Text>
                  {slot.hidden_from_assistants ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: colors.brandTint, borderRadius: radius.full, paddingHorizontal: 8, paddingVertical: 1 }}>
                      <Icon name="eyeOff" size={11} color={colors.brand} />
                      <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: colors.brand }}>{t('course_ui.hidden_chip')}</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textSecondary, marginTop: 2 }}>
                  {t('form_ui.students_n', { n: formatNumber(slot.headcount) })}{slot.capacity != null ? ` / ${formatNumber(slot.capacity)}` : ''} · {t('teacher.upcoming_count', { count: slot.upcoming_count })}
                </Text>
              </View>
                <Surface id="teacher.course_detail.slots.hidden_button" assistantNeeds="teacher">
                <TouchableOpacity onPress={() => toggleSlotHidden(slot)} disabled={setSlotHidden.isPending} accessibilityRole="button"
                  accessibilityLabel={t(slot.hidden_from_assistants ? 'course_ui.hidden_group_show' : 'course_ui.hidden_group_hide')}
                  style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: slot.hidden_from_assistants ? colors.brand : colors.surface, borderWidth: 1, borderColor: slot.hidden_from_assistants ? colors.brand : colors.border, justifyContent: 'center', alignItems: 'center' }}>
                  {setSlotHidden.isPending && setSlotHidden.variables?.scheduleId === slot.id
                    ? <ActivityIndicator size="small" color={slot.hidden_from_assistants ? colors.white : colors.brand} />
                    : <Icon name={slot.hidden_from_assistants ? 'eyeOff' : 'eye'} size={18} color={slot.hidden_from_assistants ? colors.white : colors.textSecondary} />}
                </TouchableOpacity>
                </Surface>
                <Surface id="teacher.course_detail.slots.edit_button" assistantNeeds="manage_courses">
                <TouchableOpacity onPress={() => setEditing(slot)} accessibilityRole="button" accessibilityLabel={t('teacher.edit_slot_title')}
                  style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: colors.brandTint, justifyContent: 'center', alignItems: 'center' }}>
                  <Icon name="note" size={18} color={colors.brand} />
                </TouchableOpacity>
                </Surface>
                <Surface id="teacher.course_detail.slots.retire_button" assistantNeeds="manage_courses">
                <TouchableOpacity onPress={() => retireSlot(slot)} disabled={removeSlot.isPending} accessibilityRole="button" accessibilityLabel={t('teacher.retire_slot_confirm')}
                  style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: colors.dangerLight, justifyContent: 'center', alignItems: 'center' }}>
                  {removeSlot.isPending && removeSlot.variables === slot.id ? <ActivityIndicator size="small" color={colors.danger} /> : <Icon name="trash" size={18} color={colors.danger} />}
                </TouchableOpacity>
                </Surface>
            </View>
          ))
        )}
      </FormCard>
      </Surface>

      <Surface id="teacher.course_detail.edit_slot_sheet"><EditSlotSheet courseId={id} slot={editing} onClose={() => setEditing(null)} /></Surface>

      {/* Danger zone — hard-delete the whole course. Teacher only. */}
        <Surface id="teacher.course_detail.danger_zone" assistantNeeds="teacher">
        <FormCard icon="warning" title={t('enroll_ui.danger_zone')} hint={t('enroll_ui.danger_zone_hint')} tint={colors.danger} style={{ borderColor: colors.danger + '55' }}>
          <Button title={deleteCourse.isPending ? t('enroll_ui.deleting') : t('enroll_ui.delete_course_title')} onPress={confirmDeleteCourse} loading={deleteCourse.isPending} variant="destructive" />
        </FormCard>
        </Surface>
    </FormScreen>
    </Surface>
  );
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Change a slot's day, time or capacity (founder 2026-10-04: «I cannot edit the time and day
 * of the week»). Upcoming sessions nothing has touched move with it; held ones stay; the
 * group's families are told — the server does all of that, this only asks.
 */
function EditSlotSheet({ courseId, slot, onClose }: { courseId: string; slot: CourseSchedule | null; onClose: () => void }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const update = useUpdateSchedule(courseId);
  const [day, setDay] = useState(0);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [capacity, setCapacity] = useState('');

  useEffect(() => {
    if (!slot) return;
    setDay(slot.day_of_week);
    setStart(slot.start_time);
    setEnd(slot.end_time);
    setCapacity(slot.capacity != null ? String(slot.capacity) : '');
  }, [slot]);

  const orderBad = TIME_RE.test(start) && TIME_RE.test(end) && end <= start;
  const ready = TIME_RE.test(start) && TIME_RE.test(end) && !orderBad;

  const save = () => {
    if (!slot || !ready) return;
    const cap = capacity.trim() ? Number(capacity.trim()) : null;
    update.mutate(
      { scheduleId: slot.id, payload: { day_of_week: day, start_time: start, end_time: end, capacity: cap && cap > 0 ? cap : null } },
      {
        onSuccess: () => { onClose(); Alert.alert('', t('teacher.edit_slot_done')); },
        // A clash with another group names it — show the server's own sentence.
        onError: (e: any) => Alert.alert(t('common.error'), e?.response?.data?.message ?? t('teacher.edit_slot_failed')),
      },
    );
  };

  return (
    <SheetModal visible={!!slot} onClose={onClose} avoidKeyboard style={{ backgroundColor: colors.surface, padding: spacing.xl, paddingBottom: spacing.xl + insets.bottom }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 18, color: colors.textPrimary, marginBottom: spacing.md }}>{t('teacher.edit_slot_title')}</Text>
      <DayPicker value={day} onChange={setDay} tint={colors.accent} />
      <Field label={t('teacher.schedule_start')} required>
        <TimeRangeRow>
          <View style={{ flex: 1 }}><TimePicker value={start || null} onChange={setStart} /></View>
          <Text style={{ fontFamily: fonts.bold, color: colors.textTertiary }}>–</Text>
          <View style={{ flex: 1 }}><TimePicker value={end || null} onChange={setEnd} invalid={orderBad} /></View>
        </TimeRangeRow>
      </Field>
      {orderBad ? <Banner tone="danger" text={t('teacher.schedule_end_after')} style={{ marginTop: spacing.sm, marginBottom: 0 }} /> : null}
      <Field label={t('teacher.schedule_capacity')}>
        <NumberInput value={capacity} onChangeText={setCapacity} placeholder={t('teacher.optional')} maxLength={4} />
      </Field>
      <Banner tone="info" text={t('teacher.edit_slot_hint')} style={{ marginTop: spacing.md }} />
      <Button title={t('teacher.edit_slot_save')} onPress={save} loading={update.isPending} disabled={!ready} variant="primary" />
    </SheetModal>
  );
}
