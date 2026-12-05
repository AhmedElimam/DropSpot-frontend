import { View, Text, TouchableOpacity, ScrollView } from 'react-native';
import { router, type Href } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fonts } from '@/theme/typography';
import { colors, spacing, radius } from '@/theme/index';
import { Icon, type IconName } from '@/components/ui/Icon';
import { SheetModal } from '@/components/ui/SheetModal';
import { formatNumber } from '@/utils/format';
import type { SessionDetail } from '@/api/teacherSessions';

type Previous = NonNullable<SessionDetail['previous_session']>;

/**
 * «الحصة اللي فاتت» (founder 2026-12-05: «a small icon for a nice popup of previous session notes
 * and homework»): what the group heard last time and what it was asked to do, one tap from the
 * session sheet's bar — so the teacher walks in remembering where they left off.
 */
export function PreviousSessionSheet({ p, visible, onClose }: { p: Previous; visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const open = () => { onClose(); router.push(`/(teacher)/sessions/${p.id}` as Href); };

  return (
    <SheetModal visible={visible} onClose={onClose} style={{ backgroundColor: colors.background, maxHeight: '85%', paddingBottom: insets.bottom + spacing.lg }}>
      <ScrollView contentContainerStyle={{ padding: spacing.xl, gap: spacing.md }} showsVerticalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.brandTint, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="previous" size={20} color={colors.brand} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 18, color: colors.textPrimary }}>{t('previous_session.title')}</Text>
            <Text style={{ fontFamily: fonts.regular, fontSize: 13, color: colors.textSecondary }} numberOfLines={1}>
              {p.when ?? ''}{` · ${t('previous_session.present', { n: formatNumber(p.present_count) })}`}
            </Text>
          </View>
        </View>

        <Block icon="chat" title={t('previous_session.notes')} body={p.notes} empty={t('previous_session.notes_none')} />
        <Block icon="list" title={t('previous_session.homework')} body={p.homework} empty={t('previous_session.homework_none')} />

        <TouchableOpacity onPress={open} activeOpacity={0.85} accessibilityRole="button"
          style={{ height: 46, borderRadius: radius.lg, borderWidth: 1.5, borderColor: colors.brand, alignItems: 'center', justifyContent: 'center', marginTop: spacing.xs }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 14.5, color: colors.brand }}>{t('previous_session.open')}</Text>
        </TouchableOpacity>
      </ScrollView>
    </SheetModal>
  );
}

function Block({ icon, title, body, empty }: { icon: IconName; title: string; body: string | null; empty: string }) {
  return (
    <View style={{ backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon name={icon} size={16} color={colors.brand} />
        <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: colors.textPrimary }}>{title}</Text>
      </View>
      <Text selectable style={{ fontFamily: body ? fonts.regular : fonts.medium, fontSize: body ? 15 : 13, lineHeight: body ? 24 : 20, color: body ? colors.textPrimary : colors.textTertiary }}>
        {body ?? empty}
      </Text>
    </View>
  );
}
