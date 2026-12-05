import { SheetModal } from '@/components/ui/SheetModal';
import { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, RefreshControl } from 'react-native';
import { Alert } from '@/ui/dialog';
import { ScrollView } from '@/components/ui/Refreshable';
import { router, type Href } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { fonts } from '@/theme/typography';
import { colors, spacing, radius, nav, shadows } from '@/theme/index';
import { Icon } from '@/components/ui/Icon';
import { EmptyState } from '@/components/ui/EmptyState';
import { TimePicker } from '@/components/ui/TimePicker';
import { DateStrip, Field, upcomingDays } from '@/components/ui/Form';
import { usePullRefresh } from '@/hooks/usePullRefresh';
import { useActiveAbilities, ABILITY } from '@/hooks/useActiveAbilities';
import { getFriendlyErrorMessage } from '@/utils/errors';
import { getUncheckedSessions, answerUncheckedSession, createMakeupSession, type UncheckedSession } from '@/api/teacherSessions';
import { Surface } from '@/ui/surfaces';

const UNCHECKED_KEY = ['unchecked-sessions'] as const;

/** "HH:mm" of the session's own hour — the makeup starts at the same time by default. */
function hourOf(iso: string | null): string {
  const d = iso ? new Date(iso) : null;
  if (!d || isNaN(d.getTime())) return '16:00';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * «حصص من غير حضور» (founder 2026-12-05). Sessions nobody was checked in at: the ones the
 * system cancelled 12 hours on, and the older ones (last two months) from before that rule,
 * still counted with everyone absent. For each the teacher says it happened (back, counted,
 * then record who came), it didn't, it needs no makeup, or sets a makeup session.
 */
export default function UncheckedSessionsScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const { can } = useActiveAbilities();
  const canAnswer = can(ABILITY.CANCEL_SESSIONS);
  const canMakeup = can(ABILITY.MANAGE_SESSIONS);
  const { data, isLoading, refetch } = useQuery({ queryKey: UNCHECKED_KEY, queryFn: getUncheckedSessions });
  const { refreshing, onRefresh } = usePullRefresh(refetch);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: UNCHECKED_KEY });
    qc.invalidateQueries({ queryKey: ['teacher-session-history'] });
    qc.invalidateQueries({ queryKey: ['teacher-sessions-today'] });
  };

  const answer = useMutation({
    mutationFn: ({ s, action }: { s: UncheckedSession; action: 'held' | 'not_held' | 'dismiss' }) => answerUncheckedSession(s.id, action),
    onSuccess: (message, { s, action }) => {
      invalidate();
      // It happened → straight to its page, to record who came.
      if (action === 'held') {
        qc.invalidateQueries({ queryKey: ['teacher-session-detail', String(s.id)] });
        router.push(`/(teacher)/sessions/${s.id}` as Href);
      }
      else if (message) Alert.alert(message);
    },
    onError: (e) => Alert.alert(t('common.error'), getFriendlyErrorMessage(e)),
  });

  const days = useMemo(() => upcomingDays(21), []);
  const [makeupFor, setMakeupFor] = useState<UncheckedSession | null>(null);
  const [dateIso, setDateIso] = useState(days[1]?.iso ?? days[0].iso);
  const [time, setTime] = useState('16:00');
  const openMakeup = (s: UncheckedSession) => { setDateIso(days[1]?.iso ?? days[0].iso); setTime(hourOf(s.scheduled_at)); setMakeupFor(s); };
  const makeup = useMutation({
    mutationFn: () => createMakeupSession(makeupFor!.id, `${dateIso} ${time}`),
    onSuccess: (r) => { setMakeupFor(null); invalidate(); Alert.alert(t('unchecked.makeup_done'), r.message ?? ''); },
    onError: (e) => Alert.alert(t('common.error'), getFriendlyErrorMessage(e)),
  });

  const confirmHeld = (s: UncheckedSession) => {
    Alert.alert(t('unchecked.held_title'), t('unchecked.held_hint'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('unchecked.held'), onPress: () => answer.mutate({ s, action: 'held' }) },
    ]);
  };
  const confirmNotHeld = (s: UncheckedSession) => {
    Alert.alert(t('unchecked.not_held_title'), t('unchecked.not_held_hint'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('unchecked.not_held'), style: 'destructive', onPress: () => answer.mutate({ s, action: 'not_held' }) },
    ]);
  };

  const rows = data ?? [];
  const busy = answer.isPending || makeup.isPending;

  const Card = ({ s }: { s: UncheckedSession }) => {
    const cancelled = s.state === 'cancelled';
    const tone = cancelled ? colors.warning : colors.textTertiary;
    return (
      <View style={{ backgroundColor: colors.surface, borderRadius: radius.xl, borderWidth: 1, borderColor: cancelled ? colors.warning : colors.borderLight, padding: spacing.lg, marginBottom: spacing.md, ...shadows.sm }}>
        <TouchableOpacity onPress={() => router.push(`/(teacher)/sessions/${s.id}` as Href)} activeOpacity={0.8} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: cancelled ? colors.warningLight : colors.surfaceSunken, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="calendar" size={20} color={tone} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: colors.textPrimary }} numberOfLines={1}>{s.course_name}</Text>
            <Text style={{ fontFamily: fonts.regular, fontSize: 13, color: colors.textSecondary, marginTop: 2 }} numberOfLines={1}>{s.when}</Text>
            <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: tone, marginTop: 2 }}>
              {cancelled ? t('unchecked.state_cancelled') : t('unchecked.state_counted')} · {t('unchecked.students', { count: s.students })}
            </Text>
          </View>
        </TouchableOpacity>

        {canAnswer || canMakeup ? (
          <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md }}>
            {canAnswer ? (
              <TouchableOpacity onPress={() => confirmHeld(s)} disabled={busy} activeOpacity={0.85}
                style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 44, borderRadius: radius.md, backgroundColor: colors.success }}>
                <Icon name="success" size={18} color="#fff" />
                <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: '#fff' }}>{t('unchecked.held')}</Text>
              </TouchableOpacity>
            ) : null}
            {canMakeup ? (
              <TouchableOpacity onPress={() => openMakeup(s)} disabled={busy} activeOpacity={0.85}
                style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 44, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.brand }}>
                <Icon name="calendar" size={18} color={colors.brand} />
                <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: colors.brand }}>{t('unchecked.makeup')}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        {canAnswer ? (
          <View style={{ flexDirection: 'row', justifyContent: 'center', gap: spacing.lg, marginTop: spacing.sm }}>
            {!cancelled ? (
              <TouchableOpacity onPress={() => confirmNotHeld(s)} disabled={busy} hitSlop={8}>
                <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: colors.danger }}>{t('unchecked.not_held')}</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity onPress={() => answer.mutate({ s, action: 'dismiss' })} disabled={busy} hitSlop={8}>
              <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: colors.textSecondary }}>{t('unchecked.dismiss')}</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <Surface id="screen.teacher.unchecked-sessions" screen>
    <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top }}>
      <Surface id="teacher.unchecked.header">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.borderLight }}>
        <TouchableOpacity onPress={() => router.back()} style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: colors.surfaceSunken, justifyContent: 'center', alignItems: 'center' }}>
          <Icon name="forward" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 20, color: colors.textPrimary }}>{t('unchecked.title')}</Text>
      </View>
      </Surface>

      <Surface id="teacher.unchecked.list">
      {isLoading ? (
        <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: spacing.xxl }} />
      ) : (
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: nav.pageEnd + insets.bottom + spacing.xl }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
          showsVerticalScrollIndicator={false}
        >
          <Text style={{ fontFamily: fonts.regular, fontSize: 13, lineHeight: 21, color: colors.textSecondary, marginBottom: spacing.md }}>{t('unchecked.intro')}</Text>
          {rows.length === 0 ? (
            <EmptyState icon="success" title={t('unchecked.none')} message={t('unchecked.none_hint')} />
          ) : (
            rows.map((s) => <Card key={s.id} s={s} />)
          )}
        </ScrollView>
      )}
      </Surface>

      {/* «حصة تعويض»: a day and an hour; same group, same place, the families are told. */}
      <Surface id="teacher.unchecked.makeup_sheet">
      <SheetModal visible={!!makeupFor} onClose={() => setMakeupFor(null)} style={{ backgroundColor: colors.background, paddingBottom: insets.bottom + spacing.lg }}>
        <View style={{ padding: spacing.xl, gap: spacing.md }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 18, color: colors.textPrimary }}>{t('unchecked.makeup_title')}</Text>
          <Text style={{ fontFamily: fonts.regular, fontSize: 14, lineHeight: 22, color: colors.textSecondary }}>
            {makeupFor ? t('unchecked.makeup_hint', { course: makeupFor.course_name, when: makeupFor.when }) : ''}
          </Text>
          <DateStrip days={days} value={dateIso} onChange={setDateIso} />
          <Field label={t('unchecked.makeup_time')}><TimePicker value={time} onChange={setTime} /></Field>
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <TouchableOpacity onPress={() => setMakeupFor(null)} disabled={makeup.isPending} activeOpacity={0.85}
              style={{ flex: 1, height: 50, borderRadius: radius.lg, borderWidth: 1.5, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: colors.textSecondary }}>{t('common.cancel')}</Text>
            </TouchableOpacity>
            <Surface id="teacher.unchecked.makeup_sheet.confirm">
            <TouchableOpacity onPress={() => makeup.mutate()} disabled={makeup.isPending} activeOpacity={0.85}
              style={{ flex: 2, height: 50, borderRadius: radius.lg, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' }}>
              {makeup.isPending ? <ActivityIndicator color="#fff" /> : <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: '#fff' }}>{t('unchecked.makeup_submit')}</Text>}
            </TouchableOpacity>
            </Surface>
          </View>
        </View>
      </SheetModal>
      </Surface>
    </View>
    </Surface>
  );
}
