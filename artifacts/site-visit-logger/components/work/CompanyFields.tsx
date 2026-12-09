import React from 'react';
import { Feather, Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';
import { tr } from '@/i18n';
import type { BusinessType, CompanyDraft, MyCompany } from '@/lib/companies-api';

type Errors = Partial<Record<keyof CompanyDraft, string>>;

/** How a company's review status reads to its owner. Labels are read in the current language when accessed. */
export const COMPANY_STATUS: Record<MyCompany['verificationStatus'], { label: string; tone: 'success' | 'warning' | 'destructive'; icon: React.ComponentProps<typeof Feather>['name']; hint: string }> = {
  PENDING: { get label() { return tr().work.companyPendingLabel; }, tone: 'warning', icon: 'clock', get hint() { return tr().work.companyPendingHint; } },
  APPROVED: { get label() { return tr().work.companyApprovedLabel; }, tone: 'success', icon: 'check-circle', get hint() { return tr().work.companyApprovedHint; } },
  REJECTED: { get label() { return tr().work.companyRejectedLabel; }, tone: 'destructive', icon: 'alert-circle', get hint() { return tr().work.companyRejectedHint; } },
};


const OPTIONS: Array<{ value: BusinessType; icon: keyof typeof Ionicons.glyphMap }> = [
  { value: 'INDIVIDUAL', icon: 'person-outline' },
  { value: 'COMPANY', icon: 'business-outline' },
];

/** "How do you work?": individual or company owner. */
export function BusinessTypeChoice({ value, onChange }: { value: BusinessType; onChange: (value: BusinessType) => void }) {
  const colors = useColors();
  const { t } = useLanguage();
  return (
    <View style={styles.choiceRow} accessibilityRole="radiogroup">
      {OPTIONS.map((option) => {
        const selected = option.value === value;
        const title = option.value === 'COMPANY' ? t.work.asCompanyTitle : t.work.onMyOwnTitle;
        const hint = option.value === 'COMPANY' ? t.work.asCompanyHint : t.work.onMyOwnHint;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            onPress={() => onChange(option.value)}
            testID={`business-type-${option.value.toLowerCase()}`}
            style={[
              styles.choice,
              {
                borderColor: selected ? colors.primary : colors.border,
                backgroundColor: selected ? colors.primary + '12' : colors.background,
              },
            ]}
          >
            <Ionicons name={option.icon} size={20} color={selected ? colors.primary : colors.mutedForeground} />
            <Text style={[styles.choiceTitle, { color: colors.foreground }]}>{title}</Text>
            <Text style={[styles.choiceHint, { color: colors.mutedForeground }]}>{hint}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

type FieldsProps = {
  value: CompanyDraft;
  onChange: (next: CompanyDraft) => void;
  errors?: Errors;
  editable?: boolean;
};

/** Company name, location, contact and description, as the API requires them. */
export function CompanyFields({ value, onChange, errors = {}, editable = true }: FieldsProps) {
  const colors = useColors();
  const { t } = useLanguage();
  const field = (
    key: keyof CompanyDraft,
    label: string,
    props: TextInputProps & { optional?: boolean },
  ) => {
    const { optional, ...inputProps } = props;
    return (
      <View style={styles.field} key={key}>
        <Text style={[styles.label, { color: colors.foreground }]}>
          {label}{' '}
          {optional ? (
            <Text style={[styles.optional, { color: colors.mutedForeground }]}>{t.work.optional}</Text>
          ) : (
            <Text style={{ color: colors.destructive }}>*</Text>
          )}
        </Text>
        <TextInput
          value={value[key]}
          onChangeText={(text) => onChange({ ...value, [key]: text })}
          editable={editable}
          placeholderTextColor={colors.mutedForeground}
          accessibilityLabel={label}
          testID={`company-${key}`}
          {...inputProps}
          style={[
            styles.input,
            inputProps.multiline && styles.multiline,
            {
              backgroundColor: colors.background,
              borderColor: errors[key] ? colors.destructive : colors.border,
              color: colors.foreground,
              opacity: editable ? 1 : 0.7,
            },
          ]}
        />
        {errors[key] ? <Text style={[styles.error, { color: colors.destructive }]}>{errors[key]}</Text> : null}
      </View>
    );
  };

  return (
    <View style={styles.fields}>
      {field('name', t.work.companyNameLabel, { placeholder: t.work.companyNamePlaceholder, maxLength: 160 })}
      {field('location', t.work.companyLocationLabel, { placeholder: t.work.companyLocationPlaceholder, maxLength: 255 })}
      {field('email', t.work.companyEmailLabel, {
        placeholder: 'info@company.rw',
        keyboardType: 'email-address',
        autoCapitalize: 'none',
        autoCorrect: false,
        maxLength: 254,
      })}
      {field('phoneNumber', t.work.companyPhoneLabel, { placeholder: '078 123 4567', keyboardType: 'phone-pad' })}
      {field('description', t.work.companyDescriptionLabel, {
        optional: true,
        placeholder: t.work.companyDescriptionPlaceholder,
        multiline: true,
        maxLength: 2000,
        textAlignVertical: 'top',
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  choiceRow: { flexDirection: 'row', gap: 10 },
  choice: { flex: 1, borderWidth: 1.5, borderRadius: 14, padding: 12, gap: 4 },
  choiceTitle: { fontFamily: 'Inter_700Bold', fontSize: 14, marginTop: 2 },
  choiceHint: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 16 },
  fields: { gap: 10 },
  field: { gap: 6 },
  label: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  optional: { fontFamily: 'Inter_400Regular', fontSize: 12 },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: 'Inter_500Medium',
    fontSize: 14,
  },
  multiline: { minHeight: 96 },
  error: { fontFamily: 'Inter_500Medium', fontSize: 12 },
});
