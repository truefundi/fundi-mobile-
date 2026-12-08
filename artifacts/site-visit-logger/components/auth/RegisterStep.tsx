import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { normaliseName, PIN_LENGTH } from "@/constants/auth";
import { DEFAULT_COUNTRY, type Country } from "@/constants/countries";
import { PhoneField } from "@/components/auth/PhoneField";
import { PinField } from "@/components/auth/PinField";
import { AppTextInput } from "@/components/ui/AppTextInput";
import { BackButton } from "@/components/ui/BackButton";
import { Button } from "@/components/ui/Button";
import { PageHeading } from "@/components/ui/PageHeading";
import { useAuth, type GoogleRegistrationDraft } from "@/context/AuthContext";
import { useColors } from "@/hooks/useColors";

type Props = {
  onBack: () => void;
  onLogin: () => void;
};

/**
 * Registration: full name, phone number with country code, 5-digit PIN, and PIN confirmation.
 * Registers directly through backend PIN authentication API.
 */
export function RegisterStep({ onBack, onLogin }: Props) {
  const colors = useColors();
  const { register, startGoogleRegistration, completeGoogleRegistration } =
    useAuth();

  const [name, setName] = useState("");
  const [digits, setDigits] = useState("");
  const [selectedCountry, setSelectedCountry] =
    useState<Country>(DEFAULT_COUNTRY);
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [googleDraft, setGoogleDraft] =
    useState<GoogleRegistrationDraft | null>(null);
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false);

  // Phone validation based on selected country
  const minPhoneDigits = selectedCountry.nationalDigits
    ? selectedCountry.nationalDigits - 1
    : 7;
  const phoneValid = digits.length >= minPhoneDigits;

  // PIN validation
  const pinValid = pin.length === PIN_LENGTH;
  const confirmPinValid = confirmPin.length === PIN_LENGTH;
  const pinsMatch = pin === confirmPin;
  const pinMismatch = confirmPin.length === PIN_LENGTH && !pinsMatch;

  const ready =
    name.trim().length >= 3 &&
    phoneValid &&
    pinValid &&
    confirmPinValid &&
    pinsMatch;

  const submit = async () => {
    if (!ready || isSubmitting) return;

    if (!pinsMatch) {
      setError("PINs do not match. Please re-enter.");
      return;
    }

    setIsSubmitting(true);
    setError("");

    try {
      const fullPhoneNumber = `${selectedCountry.dialCode}${digits.replace(/^0+/, "")}`;
      await register(name, fullPhoneNumber, pin, "CUSTOMER");
    } catch (problem) {
      setError(
        problem instanceof Error
          ? problem.message
          : "Registration failed. Please try again.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const submitWithGoogle = async () => {
    if (isGoogleSubmitting || isSubmitting) return;
    setIsGoogleSubmitting(true);
    setError("");
    try {
      if (googleDraft) {
        await completeGoogleRegistration(
          googleDraft,
          name,
          digits
            ? `${selectedCountry.dialCode}${digits.replace(/^0+/, "")}`
            : undefined,
        );
        return;
      }

      const draft = await startGoogleRegistration();
      if (!draft) return;
      const suggestedName = normaliseName(draft.displayName ?? "");
      const registrationName = name.trim() || suggestedName;
      if (!registrationName) {
        setGoogleDraft(draft);
        setError(
          "Google verified your account. Enter your full name, then tap Finish with Google.",
        );
        return;
      }
      if (!name.trim()) setName(registrationName);
      await completeGoogleRegistration(
        draft,
        registrationName,
        digits
          ? `${selectedCountry.dialCode}${digits.replace(/^0+/, "")}`
          : undefined,
      );
    } catch (problem) {
      setError(
        problem instanceof Error
          ? problem.message
          : "Google registration failed. Try again.",
      );
    } finally {
      setIsGoogleSubmitting(false);
    }
  };

  return (
    <View style={styles.step}>
      <BackButton onPress={onBack} testID="register-back-button" />

      <PageHeading
        eyebrow="Create your account"
        title="Register"
        subtitle="Set up your profile and create a secure 5-digit PIN."
        style={styles.heading}
      />

      <View
        style={[
          styles.formCard,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <Button
          label={googleDraft ? "Finish with Google" : "Continue with Google"}
          onPress={submitWithGoogle}
          disabled={isSubmitting}
          loading={isGoogleSubmitting}
          icon="logo-google"
          variant="outline"
          testID="register-google-button"
          style={styles.googleButton}
        />
        <View style={styles.alternativeRow}>
          <View
            style={[styles.alternativeLine, { backgroundColor: colors.border }]}
          />
          <Text
            style={[styles.alternativeText, { color: colors.mutedForeground }]}
          >
            OR REGISTER WITH PHONE
          </Text>
          <View
            style={[styles.alternativeLine, { backgroundColor: colors.border }]}
          />
        </View>

        {/* Full name */}
        <Text style={[styles.label, { color: colors.foreground }]}>
          Full name
        </Text>
        <View
          style={[
            styles.nameField,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Ionicons name="person-outline" size={20} color={colors.primary} />
          <AppTextInput
            accessibilityLabel="Full name"
            testID="name-input"
            value={name}
            onChangeText={(value) => {
              setName(value);
              setError("");
            }}
            placeholder="First and last name"
            placeholderTextColor={colors.mutedForeground}
            returnKeyType="next"
            autoCapitalize="words"
            autoComplete="name"
            textContentType="name"
            autoFocus={Platform.OS !== "web"}
            style={[styles.nameInput, { color: colors.foreground }]}
          />
        </View>

        {/* Phone number */}
        <Text style={[styles.label, { color: colors.foreground }]}>
          Phone number
        </Text>
        <PhoneField
          value={digits}
          onChange={(value) => {
            setDigits(value);
            setError("");
          }}
          selectedCountry={selectedCountry}
          onCountryChange={(country) => {
            setSelectedCountry(country);
            setError("");
          }}
          placeholder={selectedCountry.sampleNumber ?? "7XX XXX XXX"}
          testID="register-phone-input"
        />
        <View
          style={[
            styles.infoCard,
            { backgroundColor: colors.background, borderColor: colors.border },
          ]}
        >
          <Ionicons
            name="information-circle-outline"
            size={17}
            color={colors.primary}
          />
          <Text style={[styles.googleHint, { color: colors.mutedForeground }]}>
            Standard registration needs a phone number. Google customers can add
            and verify one before their first job or technician application.
          </Text>
        </View>

        {/* Account PIN */}
        <View style={styles.pinSection}>
          <PinField
            value={pin}
            onChange={(val) => {
              setPin(val);
              setError("");
            }}
            label="Create a 5-digit PIN"
            testID="create-pin-input"
          />
        </View>

        {/* PIN confirmation */}
        <View style={styles.pinSection}>
          <PinField
            value={confirmPin}
            onChange={(val) => {
              setConfirmPin(val);
              setError("");
            }}
            label="Confirm your 5-digit PIN"
            error={pinMismatch ? "PINs do not match" : undefined}
            testID="confirm-pin-input"
          />
        </View>

        {/* Error Message */}
        {error ? (
          <Text
            testID="register-error"
            style={[styles.error, { color: colors.destructive }]}
          >
            {error}
          </Text>
        ) : null}

        {/* Submit Button */}
        <Button
          label="Register"
          onPress={submit}
          disabled={!ready || isGoogleSubmitting}
          loading={isSubmitting}
          testID="register-button"
          style={styles.primaryButton}
        />
      </View>

      {/* Switch to Login */}
      <Pressable
        accessibilityRole="button"
        testID="go-to-login-button"
        onPress={onLogin}
        hitSlop={8}
        style={styles.switchRow}
      >
        <Text style={[styles.switchText, { color: colors.mutedForeground }]}>
          Already have an account?{" "}
        </Text>
        <Text style={[styles.switchAction, { color: colors.primary }]}>
          Sign in
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  step: { flex: 1 },
  heading: { marginTop: 14, marginBottom: 8 },
  formCard: { borderWidth: 1, borderRadius: 24, padding: 18, marginTop: 8 },
  label: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 13,
    marginTop: 18,
    marginBottom: 8,
  },
  nameField: {
    minHeight: 58,
    borderWidth: 1,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
  },
  nameInput: {
    flex: 1,
    fontFamily: "Inter_600SemiBold",
    fontSize: 15,
    height: "100%",
  },
  googleButton: { marginTop: 12 },
  alternativeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 18,
  },
  alternativeLine: { height: StyleSheet.hairlineWidth, flex: 1 },
  alternativeText: {
    fontFamily: "Inter_700Bold",
    fontSize: 10,
    letterSpacing: 0.8,
  },
  infoCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    padding: 11,
    marginTop: 12,
  },
  googleHint: {
    flex: 1,
    fontFamily: "Inter_400Regular",
    fontSize: 12,
    lineHeight: 17,
  },
  pinSection: { marginTop: 12 },
  error: {
    fontFamily: "Inter_500Medium",
    fontSize: 13,
    lineHeight: 18,
    marginTop: 12,
  },
  primaryButton: { marginTop: 22 },
  switchRow: {
    flexDirection: "row",
    justifyContent: "center",
    marginTop: 20,
    paddingVertical: 10,
  },
  switchText: { fontFamily: "Inter_400Regular", fontSize: 14 },
  switchAction: { fontFamily: "Inter_700Bold", fontSize: 14 },
});
