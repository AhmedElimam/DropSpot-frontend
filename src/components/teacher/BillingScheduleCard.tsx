import { useState } from 'react';
import { View, Text } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert } from '@/ui/dialog';
import { fonts } from '@/theme/typography';
import { colors, spacing, radius } from '@/theme/index';
import { Icon } from '@/components/ui/Icon';
import { Button } from '@/components/ui/Button';
import { Chips, NumberInput } from '@/components/ui/Form';
import { setBillingSchedule, type PaymentMethods } from '@/api/paymentMethods';
import { getFriendlyErrorMessage } from '@/utils/errors';
import { formatNumber } from '@/utils/format';

/**
 * «يوم الفاتورة» on payment settings (founder 2026-12-04): when the monthly bill comes up for
 * every course — every N sessions, or a fixed day of the month. Saved on its own (the server
 * applies it to every course and new ones); one course can still differ on its own page.
 */
export function BillingScheduleCard({ data }: { data: PaymentMethods }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [mode, setMode] = useState<'sessions' | 'date'>(data.billing_mode === 'date' ? 'date' : 'sessions');
  const [day, setDay] = useState(String(data.billing_day ?? data.suggested_billing_day ?? 1));

  const save = useMutation({
    mutationFn: () => setBillingSchedule(mode, Number(day.trim())),
    onSuccess: (r) => {
      qc.setQueryData(['payment-methods'], r.data);
      void qc.invalidateQueries({ queryKey: ['teacher-course'] });
      Alert.alert('', r.message || t('billing_settings.saved'));
    },
    onError: (e) => Alert.alert(t('common.error'), getFriendlyErrorMessage(e)),
  });

  const submit = () => {
    const n = Number(day.trim());
    if (mode === 'date' && !(n >= 1 && n <= 31)) { Alert.alert(t('common.error'), t('course_ui.billing_day_invalid')); return; }
    save.mutate();
  };

  const mixed = (data.billing_courses_dated ?? 0) > 0 && (data.billing_courses_dated ?? 0) < (data.billing_courses ?? 0);

  return (
    <View style={{ backgroundColor: colors.surface, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, marginBottom: spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md }}>
        <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: colors.success + '18', justifyContent: 'center', alignItems: 'center' }}>
          <Icon name="calendar" size={18} color={colors.success} />
        </View>
        <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 16, color: colors.textPrimary }}>{t('course_ui.billing_when')}</Text>
      </View>
      <Chips fill tint={colors.success} value={mode} onChange={setMode}
        options={[{ key: 'sessions', label: t('course_ui.billing_by_sessions') }, { key: 'date', label: t('course_ui.billing_by_date') }]} />
      {mode === 'date' ? (
        <View style={{ marginTop: spacing.md }}>
          <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: colors.textPrimary, marginBottom: spacing.xs }}>{t('course_ui.billing_day_label')}</Text>
          <NumberInput value={day} onChangeText={setDay} maxLength={2} suffix={t('course_ui.billing_day_unit')} />
          {data.billing_mode !== 'date' ? (
            <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textSecondary, marginTop: spacing.xs }}>
              {t('course_ui.billing_day_suggested', { n: formatNumber(data.suggested_billing_day ?? 1) })}
            </Text>
          ) : null}
        </View>
      ) : null}
      <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textSecondary, marginTop: spacing.md, lineHeight: 18 }}>
        {t(mode === 'date' ? 'billing_settings.schedule_date_hint' : 'billing_settings.schedule_sessions_hint')}
      </Text>
      {mixed ? (
        <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.warningText, marginTop: spacing.xs }}>
          {t('billing_settings.schedule_mixed', { n: formatNumber(data.billing_courses_dated ?? 0), total: formatNumber(data.billing_courses ?? 0) })}
        </Text>
      ) : null}
      <View style={{ marginTop: spacing.md }}>
        <Button title={t('billing_settings.schedule_save')} onPress={submit} loading={save.isPending} variant="primary" />
      </View>
    </View>
  );
}
