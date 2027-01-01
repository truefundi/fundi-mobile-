import { Feather, Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import React, { useState, useEffect, useRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  type TextInputInstance,
  View,
} from 'react-native';
import { isWorkRejected } from '@/constants/work';
import { Button } from '@/components/ui/Button';
import { useCategories } from '@/lib/categories-api';
import { inferUploadMimeType, MAX_UPLOAD_SIZE_BYTES, MAX_UPLOAD_SIZE_LABEL } from '@/constants/uploads';
import { OTP_LENGTH, RESEND_AFTER_MS } from '@/constants/auth';
import { useWork } from '@/context/WorkContext';
import { useAuth } from '@/context/AuthContext';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';
import { tr } from '@/i18n';
import { useTheme } from '@/context/ThemeContext';
import { cleanAndNormalizePhone } from '@/lib/auth-api';
import { fetchJobPhoneStatus, requestJobPhoneVerification, verifyJobPhone } from '@/lib/jobs-api';
import { BusinessTypeChoice, CompanyFields } from '@/components/work/CompanyFields';
import { LocationPicker } from '@/components/ui/LocationPicker';
import { useMediaSourceDialog } from '@/components/ui/MediaSourceDialog';
import { launchPhotoPicker, pickMedia, type MediaSource } from '@/lib/media-source';
import { pickRecoverably, recoverPickedFiles, takePickerRecovery, type PickerSlot } from '@/lib/picker-recovery';
import { useMounted } from '@/hooks/useMounted';
import { usePathname } from 'expo-router';
import {
  companyIssues,
  draftFromCompany,
  EMPTY_COMPANY,
  fetchMyCompany,
  type BusinessType,
  type CompanyDraft,
} from '@/lib/companies-api';
import {
  keepApplicationFile,
  loadApplicationDraft,
  saveApplicationDraft,
  type ApplicationDraft,
  type ApplicationFile as FileData,
  type TradeEntry,
} from '@/lib/application-draft';

/** Typing is saved after this pause; leaving the form saves at once. */
const SAVE_DELAY_MS = 400;

const OTHER_TRADE = 'Others';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const GENDER_OPTIONS: Array<{ value: 'FEMALE' | 'MALE' | 'NON_BINARY' | 'PREFER_NOT_TO_SAY'; labelKey: 'genderFemale' | 'genderMale' | 'genderNonBinary' | 'genderPreferNotToSay' }> = [
  { value: 'FEMALE', labelKey: 'genderFemale' },
  { value: 'MALE', labelKey: 'genderMale' },
  { value: 'NON_BINARY', labelKey: 'genderNonBinary' },
  { value: 'PREFER_NOT_TO_SAY', labelKey: 'genderPreferNotToSay' },
];

const PAYOUT_OPTIONS: Array<{ value: 'MOMO' | 'BANK_TRANSFER' | 'CASH' | 'OTHER'; labelKey: 'payoutMomo' | 'payoutBank' | 'payoutCash' | 'payoutOther' }> = [
  { value: 'MOMO', labelKey: 'payoutMomo' },
  { value: 'BANK_TRANSFER', labelKey: 'payoutBank' },
  { value: 'CASH', labelKey: 'payoutCash' },
  { value: 'OTHER', labelKey: 'payoutOther' },
];

async function readBrowserFileMetadata(file: FileData): Promise<FileData> {
  if (Platform.OS !== 'web') return file;
  try {
    const response = await fetch(file.uri);
    if (!response.ok) throw new Error(tr().work.readFileFailed);
    const blob = await response.blob();
    return {
      ...file,
      size: blob.size,
      mimeType: inferUploadMimeType(file.name ?? file.uri, file.mimeType ?? blob.type),
    };
  } catch (error) {
    console.error('Web file reading error:', error);
    return file;
  }
}

async function capture(): Promise<FileData | null> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) throw new Error(tr().work.allowCameraForPhoto);
  const result = await launchPhotoPicker('camera', { mediaTypes: ['images'], quality: 0.78 });
  if (result.canceled || !result.assets[0]?.uri) return null;
  const asset = result.assets[0];
  if (asset.type && asset.type !== 'image' && asset.type !== 'livePhoto') {
    throw new Error(tr().work.choosePhotoForField);
  }
  return readBrowserFileMetadata({
    uri: asset.uri,
    name: asset.fileName ?? undefined,
    size: asset.fileSize ?? undefined,
    mimeType:
      inferUploadMimeType(asset.fileName ?? asset.uri, asset.mimeType) ??
      (asset.type === 'image' ? 'image/jpeg' : undefined),
  });
}

/**
 * The application form, opened where the technician left it. It is laid out in the
 * page's own scroll view, which keeps the box being typed in above the keypad.
 */
export function WorkApplication({ onScrollTop }: { onScrollTop?: () => void }) {
  const colors = useColors();
  const { account } = useAuth();
  const accountId = account?.id ?? '';
  const [loaded, setLoaded] = useState<{ accountId: string; draft: ApplicationDraft | null } | null>(null);

  useEffect(() => {
    let active = true;
    loadApplicationDraft(accountId)
      .catch(() => null)
      .then((draft) => {
        if (active) setLoaded({ accountId, draft });
      });
    return () => {
      active = false;
    };
  }, [accountId]);

  if (loaded?.accountId !== accountId) return <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />;
  return <ApplicationForm key={accountId} accountId={accountId} draft={loaded.draft} onScrollTop={onScrollTop} />;
}

type ApplicationFormProps = { accountId: string; draft: ApplicationDraft | null; onScrollTop?: () => void };

function ApplicationForm({ accountId, draft, onScrollTop }: ApplicationFormProps) {
  const colors = useColors();
  const { t } = useLanguage();
  const { isDark } = useTheme();
  const cardBg = isDark ? '#141416' : '#f8fafc';
  const cardBorder = isDark ? '#27272a' : '#e2e8f0';
  const inputBg = isDark ? '#1e1e22' : '#ffffff';
  const inputBorder = isDark ? '#34343a' : '#cbd5e1';
  const chipBg = isDark ? '#202024' : '#ffffff';
  const chipBorder = isDark ? '#3a3a42' : '#cbd5e1';
  const dropzoneBg = isDark ? '#1c140c' : '#fff7ed';
  const dropzoneBorder = colors.primary + '88';
  const { apply, applying, profile, applicationError, status } = useWork();
  // After a full rejection this form sends a brand-new application to review.
  const reapplying = isWorkRejected(status);
  const { account, adoptVerifiedPhone } = useAuth();

  /**
   * Set once the technician changes something (or a draft is reopened). From then on
   * the form is theirs: it is saved, and account or server data no longer fills it in.
   * State setters named `fill…` are for that filling in; `set…` are the technician's edits.
   */
  const edited = useRef(draft !== null);
  const edit =
    <T,>(fill: (value: T) => void) =>
    (value: T) => {
      edited.current = true;
      fill(value);
    };

  // ── Step Navigation ───────────────────────────────────────────────────────
  const [currentStep, fillCurrentStep] = useState<1 | 2>(draft?.step ?? 1);

  // ── Step 1: Personal Details, Location & Trades ───────────────────────────
  const [fullName, fillFullName] = useState(draft?.fullName ?? account?.name ?? '');
  const [phoneNumber, fillPhoneNumber] = useState(draft?.phoneNumber ?? account?.phone ?? '');
  const [email, fillEmail] = useState(draft?.email ?? account?.email ?? '');
  const [gender, fillGender] = useState<'FEMALE' | 'MALE' | 'NON_BINARY' | 'PREFER_NOT_TO_SAY' | undefined>(draft?.gender);
  const [baseAddress, fillBaseAddress] = useState(draft?.baseAddress ?? '');
  const [baseLatitude, fillBaseLatitude] = useState<number | null>(draft?.baseLatitude ?? null);
  const [baseLongitude, fillBaseLongitude] = useState<number | null>(draft?.baseLongitude ?? null);
  const [paymentMethod, fillPaymentMethod] = useState<'MOMO' | 'BANK_TRANSFER' | 'CASH' | 'OTHER'>(draft?.paymentMethod ?? 'MOMO');
  const [paymentNumber, fillPaymentNumber] = useState(draft?.paymentNumber ?? account?.phone ?? '');
  const [profilePicture, fillProfilePicture] = useState<FileData | null>(draft?.profilePicture ?? null);
  const [profilePictureSelectionError, setProfilePictureSelectionError] = useState('');

  const [serviceExperiences, fillServiceExperiences] = useState<TradeEntry[]>(
    draft?.serviceExperiences ?? [{ categoryId: null, trade: '', customName: '', yearsOfExperience: 1 }],
  );
  // The trades a technician can register come from the service catalog.
  const {
    categories: catalog,
    isLoading: catalogLoading,
    error: catalogError,
    refresh: refreshCatalog,
  } = useCategories();
  const tradeOptions = catalog.filter((service) => service.id && UUID.test(service.id));

  // ── Step 2: Verification & KYC Documents ─────────────────────────────────
  const [nationalIdNumber, fillNationalIdNumber] = useState(draft?.nationalIdNumber ?? '');
  /**
   * The API never sends a saved ID number back in full, only "****1234". That
   * is kept here as the last four digits instead of filling the field with an
   * invalid value; leaving the field empty keeps the number on file.
   */
  const [idOnFileLast4, setIdOnFileLast4] = useState<string | null>(null);
  const [idPhoto, fillIdPhoto] = useState<FileData | null>(draft?.idPhoto ?? null);
  const [idPhotoSelectionError, setIdPhotoSelectionError] = useState('');

  const [certificates, fillCertificates] = useState<FileData[]>(draft?.certificates ?? []);
  const [certificateSelectionError, setCertificateSelectionError] = useState('');

  // ── Phone Verification ────────────────────────────────────────────────────
  // Only the server knows whether this number was ever confirmed by SMS; signing in with a PIN does not.
  const [isPhoneVerified, setIsPhoneVerified] = useState(false);
  /** The account number as last confirmed verified by the server. */
  const [verifiedNumber, setVerifiedNumber] = useState<string | null>(null);
  const [verificationId, setVerificationId] = useState<string | null>(null);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [developmentOtp, setDevelopmentOtp] = useState<string | undefined>();
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpError, setOtpError] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const otpInputRef = useRef<TextInputInstance>(null);

  // ── General State ─────────────────────────────────────────────────────────
  const [step1Errors, setStep1Errors] = useState<{ [key: string]: string }>({});
  // How the technician works: alone, or as the owner of a registered company.
  const [businessType, fillBusinessType] = useState<BusinessType>(draft?.businessType ?? 'INDIVIDUAL');
  const [company, fillCompany] = useState<CompanyDraft>(draft?.company ?? EMPTY_COMPANY);
  const [companyErrors, setCompanyErrors] = useState<Partial<Record<keyof CompanyDraft, string>>>({});
  const [companyOnFileRejected, setCompanyOnFileRejected] = useState(false);
  const [companyRejectionReason, setCompanyRejectionReason] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState('');
  const [sending, setSending] = useState(false);
  // Still being sent from before the form was left and reopened.
  const submitting = sending || applying;

  // ── The technician's own edits ────────────────────────────────────────────
  const setCurrentStep = edit(fillCurrentStep);
  const setFullName = edit(fillFullName);
  const setPhoneNumber = edit(fillPhoneNumber);
  const setEmail = edit(fillEmail);
  const setGender = edit(fillGender);
  const setBaseAddress = edit(fillBaseAddress);
  const setBaseLatitude = edit(fillBaseLatitude);
  const setBaseLongitude = edit(fillBaseLongitude);
  const setPaymentMethod = edit(fillPaymentMethod);
  const setPaymentNumber = edit(fillPaymentNumber);
  const setProfilePicture = edit(fillProfilePicture);
  const setServiceExperiences = edit(fillServiceExperiences);
  const setNationalIdNumber = edit(fillNationalIdNumber);
  const setIdPhoto = edit(fillIdPhoto);
  const setCertificates = edit(fillCertificates);
  const setBusinessType = edit(fillBusinessType);
  const setCompany = edit(fillCompany);

  // ── Saved draft ───────────────────────────────────────────────────────────
  const unsaved = useRef<ApplicationDraft | null>(null);
  const saveNow = useRef(() => {
    const pending = unsaved.current;
    unsaved.current = null;
    if (!pending) return;
    saveApplicationDraft(accountId, pending).catch((error: unknown) => {
      console.warn('Could not save the application draft:', error);
    });
  }).current;

  useEffect(() => {
    if (!edited.current || !accountId) return;
    const typedNumber = cleanAndNormalizePhone(phoneNumber);
    unsaved.current = {
      step: currentStep,
      fullName,
      phoneNumber: typedNumber && typedNumber !== cleanAndNormalizePhone(account?.phone) ? phoneNumber : undefined,
      email,
      gender,
      baseAddress,
      baseLatitude,
      baseLongitude,
      paymentMethod,
      paymentNumber,
      // A picture already on the server has a short-lived address; it comes from the profile.
      profilePicture: profilePicture && !/^https?:/i.test(profilePicture.uri) ? profilePicture : null,
      serviceExperiences,
      nationalIdNumber,
      idPhoto,
      certificates,
      businessType,
      company,
    };
    const timer = setTimeout(saveNow, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [
    account?.phone, accountId, baseAddress, baseLatitude, baseLongitude, businessType, certificates, company,
    currentStep, email, fullName, gender, idPhoto, nationalIdNumber, paymentMethod, paymentNumber, phoneNumber,
    profilePicture, saveNow, serviceExperiences,
  ]);

  // Leaving the form (switching modes, another screen) saves what was just typed.
  useEffect(() => saveNow, [saveNow]);

  // Pre-fill from account
  useEffect(() => {
    if (account && !edited.current) {
      if (account.name && !fullName) fillFullName(account.name);
      if (account.email) fillEmail(account.email);
      if (account.phone) {
        fillPhoneNumber(account.phone);
        if (!paymentNumber) fillPaymentNumber(account.phone);
      }
    }
  }, [account]);

  // Ask the server whether the account phone has been verified by SMS.
  useEffect(() => {
    if (!account) return;
    let cancelled = false;
    fetchJobPhoneStatus()
      .then((result) => {
        if (cancelled) return;
        // A different number typed into the draft still has to be confirmed.
        const typed = draft?.phoneNumber;
        setIsPhoneVerified(result.verified && (!typed || cleanAndNormalizePhone(typed) === result.phoneNumber));
        setVerifiedNumber(result.verified ? result.phoneNumber : null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [account?.id]);

  // A company owner re-applying sees the company details already on file.
  useEffect(() => {
    if (profile?.businessType !== 'COMPANY' || profile.company) return;
    let cancelled = false;
    fetchMyCompany()
      .then((found) => {
        if (cancelled || !found) return;
        if (!edited.current) fillCompany(draftFromCompany(found));
        setCompanyOnFileRejected(found.verificationStatus === 'REJECTED');
        setCompanyRejectionReason(found.verificationStatus === 'REJECTED' ? found.rejectionReason?.trim() || null : null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [profile?.businessType, profile?.company]);

  // Pre-fill from existing profile draft
  useEffect(() => {
    if (!profile) return;
    const masked = /^\*+(\d{4})$/.exec(profile.nationalIdNumber?.trim() ?? '');
    if (masked) setIdOnFileLast4(masked[1]);
    if (edited.current) {
      const pictureOnFile = profile.profilePictureUrl;
      if (pictureOnFile) fillProfilePicture((current) => current ?? { uri: pictureOnFile });
      return;
    }
    if (profile.fullName) fillFullName(profile.fullName);
    if (profile.email) fillEmail(profile.email);
    if (profile.gender) fillGender(profile.gender);
    if (profile.nationalIdNumber && !masked) fillNationalIdNumber(profile.nationalIdNumber);
    if (profile.baseAddress) fillBaseAddress(profile.baseAddress);
    fillBaseLatitude(profile.baseLatitude ?? null);
    fillBaseLongitude(profile.baseLongitude ?? null);
    if (profile.businessType) fillBusinessType(profile.businessType);
    if (profile.company) fillCompany(profile.company);
    if (profile.paymentMethod) fillPaymentMethod(profile.paymentMethod);
    if (profile.paymentNumber) fillPaymentNumber(profile.paymentNumber);

    if (profile.profilePictureUri || profile.profilePictureUrl) {
      fillProfilePicture({
        uri: profile.profilePictureUri || profile.profilePictureUrl!,
        size: profile.profilePictureSizeBytes,
        mimeType: profile.profilePictureMimeType,
      });
    }

    if (profile.idPhotoUri) {
      fillIdPhoto({
        uri: profile.idPhotoUri,
        size: profile.idPhotoSizeBytes,
        mimeType: profile.idPhotoMimeType,
      });
    }

    if (profile.certificateUris?.length) {
      fillCertificates(
        profile.certificateUris.map((uri, index) => ({
          uri,
          size: profile.certificateSizeBytes?.[index],
          mimeType: profile.certificateMimeTypes?.[index],
        })),
      );
    }

    if (profile.serviceExperiences?.length) {
      fillServiceExperiences(
        profile.serviceExperiences.map((exp) => ({
          categoryId: exp.categoryId ?? null,
          trade: exp.trade,
          customName: exp.customName,
          yearsOfExperience: exp.yearsOfExperience,
        })),
      );
    }
  }, [profile]);

  // Older applications saved catalog trades by name: link them to the catalog
  // service of that name, and keep any other name as the technician's own trade.
  useEffect(() => {
    if (!tradeOptions.length) return;
    fillServiceExperiences((current) => {
      let changed = false;
      const next = current.map((exp) => {
        if (exp.categoryId || !exp.trade || exp.trade === OTHER_TRADE) return exp;
        changed = true;
        const name = (exp.customName || exp.trade).trim().toLowerCase();
        const match = tradeOptions.find((service) => service.label.toLowerCase() === name);
        return match
          ? { ...exp, categoryId: match.id!, trade: match.label, customName: '' }
          : { ...exp, categoryId: null, trade: OTHER_TRADE, customName: exp.customName || exp.trade };
      });
      return changed ? next : current;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, serviceExperiences.length]);

  // Resend cooldown timer
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  // ── Validation Helpers ────────────────────────────────────────────────────
  const emailError =
    email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? t.work.invalidEmail : '';

  const idError =
    nationalIdNumber.trim() && !/^\d{16}$/.test(nationalIdNumber.trim())
      ? t.work.nationalIdDigits
      : '';

  const getFileError = (file: FileData | null, allowPdf = false) => {
    if (!file) return '';
    if (/^https?:\/\//i.test(file.uri)) return '';
    if (file.size === undefined || !Number.isFinite(file.size) || file.size < 0) {
      return t.work.fileSizeCheckUnavailable(MAX_UPLOAD_SIZE_LABEL);
    }
    if (file.size > MAX_UPLOAD_SIZE_BYTES) {
      return t.work.fileExceeds(MAX_UPLOAD_SIZE_LABEL);
    }
    const mimeType = inferUploadMimeType(file.name ?? file.uri, file.mimeType);
    if (mimeType?.startsWith('image/')) return '';
    if (allowPdf && mimeType === 'application/pdf') return '';
    return allowPdf ? t.work.choosePhotoOrPdfFile : t.work.choosePhotoFile;
  };

  // ── File Pickers ──────────────────────────────────────────────────────────
  /** Gallery (pictures only) or files app (pictures, and PDFs for documents). */
  async function pickFromSource(source: Exclude<MediaSource, 'camera'>, imagesOnly: boolean): Promise<FileData | null> {
    const [file] = await pickMedia(source, { allowPdf: !imagesOnly });
    return file ? readBrowserFileMetadata(file) : null;
  }

  const fileSource = useMediaSourceDialog();
  const pathname = usePathname();
  const mounted = useMounted();
  function chooseSource(
    onChosen: (file: FileData) => void,
    setSourceError: (message: string) => void,
    slot: PickerSlot,
    imagesOnly = false,
  ) {
    const select = (source: MediaSource) => {
      setSourceError('');
      // The draft is what brings the form back if Android closes the app meanwhile.
      saveNow();
      return addFile(onChosen, setSourceError, imagesOnly, () =>
        pickRecoverably(
          { accountId, slot, source, pathname, params: {} },
          () => mounted.current,
          async () => {
            const file = source === 'camera' ? await capture() : await pickFromSource(source, imagesOnly);
            return file ? [file] : [];
          },
        ),
      );
    };
    fileSource.choose(imagesOnly ? t.work.addAPhoto : t.work.addADocument, (source) => void select(source));
  }

  async function addFile(
    onChosen: (file: FileData) => void,
    setSourceError: (message: string) => void,
    imagesOnly: boolean,
    getFiles: () => Promise<FileData[]>,
  ) {
    try {
      const [file] = await getFiles();
      if (!file) return;
      const validationError = getFileError(file, !imagesOnly);
      if (validationError) {
        setSourceError(validationError);
        return;
      }
      onChosen(await keepApplicationFile(accountId, file));
      setSourceError('');
    } catch (err) {
      setSourceError(err instanceof Error ? err.message : t.work.openFileFailed);
    }
  }

  // The app was closed behind the picker: add the file chosen then.
  useEffect(() => {
    const note = takePickerRecovery(['application-picture', 'application-id', 'application-certificate']);
    if (!note) return;
    const [onChosen, setSourceError, imagesOnly] =
      note.slot === 'application-picture'
        ? ([setProfilePicture, setProfilePictureSelectionError, true] as const)
        : note.slot === 'application-id'
          ? ([setIdPhoto, setIdPhotoSelectionError, false] as const)
          : ([
              (file: FileData) => {
                edited.current = true;
                fillCertificates((current) => [...current, file]);
              },
              setCertificateSelectionError,
              false,
            ] as const);
    void addFile(onChosen, setSourceError, imagesOnly, async () => {
      const files = await recoverPickedFiles(note);
      if (!files.length) setSourceError(t.common.pickerRestarted);
      return files;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Trades Helpers ────────────────────────────────────────────────────────
  const addServiceExperience = () => {
    if (serviceExperiences.length >= 10) return;
    // A new entry starts empty: the technician picks its trade.
    setServiceExperiences([...serviceExperiences, { categoryId: null, trade: '', customName: '', yearsOfExperience: 1 }]);
  };

  const updateServiceExperience = (
    index: number,
    field: 'customName' | 'yearsOfExperience',
    value: string | number,
  ) => {
    const updated = [...serviceExperiences];
    updated[index] = { ...updated[index], [field]: value };
    setServiceExperiences(updated);
  };

  /** Picks a catalog trade (by id) or "Others" (categoryId null) for one entry. */
  const selectTrade = (index: number, categoryId: string | null, trade: string) => {
    const updated = [...serviceExperiences];
    updated[index] = { ...updated[index], categoryId, trade };
    setServiceExperiences(updated);
  };

  const removeServiceExperience = (index: number) => {
    if (serviceExperiences.length <= 1) return;
    setServiceExperiences(serviceExperiences.filter((_, i) => i !== index));
  };

  // ── Step 1 Validation & Transition ────────────────────────────────────────
  /** What step 1 still needs, by field; the Continue button stays off until it is empty. */
  const step1Problems = (): { [key: string]: string } => {
    const errors: { [key: string]: string } = {};

    if (!fullName.trim() || fullName.trim().length < 2) {
      errors.fullName = t.work.enterFullName;
    }

    if (!baseAddress.trim()) {
      errors.baseAddress = t.work.enterBaseAddress;
    }

    if (emailError) {
      errors.email = emailError;
    }

    const companyProblems = businessType === 'COMPANY' ? companyIssues(company) : {};
    if (Object.keys(companyProblems).length > 0) {
      errors.company = t.work.completeCompanyDetails;
    }

    const chosen = serviceExperiences.map((exp) =>
      exp.categoryId ? `cat:${exp.categoryId}` : `own:${exp.customName.trim().toLowerCase()}`,
    );
    if (serviceExperiences.some((exp) => !exp.categoryId && exp.trade !== OTHER_TRADE)) {
      errors.trades = t.work.chooseTradeEach;
    } else if (serviceExperiences.some((exp) => exp.trade === OTHER_TRADE && exp.customName.trim().length < 2)) {
      errors.trades = t.work.nameCustomTrade;
    } else if (new Set(chosen).size !== chosen.length) {
      errors.trades = t.work.tradeListedOnce;
    }
    return errors;
  };

  const step1Missing = step1Problems();
  const step1Ready = Object.keys(step1Missing).length === 0;

  const handleProceedToStep2 = async () => {
    const errors = step1Problems();
    if (businessType === 'COMPANY') setCompanyErrors(companyIssues(company));

    if (Object.keys(errors).length > 0) {
      setStep1Errors(errors);
      onScrollTop?.();
      return;
    }

    setStep1Errors({});
    setGeneralError('');
    setCurrentStep(2);
    onScrollTop?.();

  };

  // ── OTP Helpers (Step 2) ──────────────────────────────────────────────────
  const changeVerifyNumber = (value: string) => {
    setPhoneNumber(value);
    setOtpSent(false);
    setOtpCode('');
    setOtpError('');
    setDevelopmentOtp(undefined);
    setVerificationId(null);
    setIsPhoneVerified(Boolean(verifiedNumber) && cleanAndNormalizePhone(value) === verifiedNumber);
  };

  const handleSendOtp = async () => {
    const target = cleanAndNormalizePhone(phoneNumber.trim() || account?.phone || '');
    if (!/^\+2507[2389]\d{7}$/.test(target)) {
      setOtpError(t.work.enterValidRwandanMobile);
      return;
    }
    setOtpSending(true);
    setOtpError('');
    setOtpCode('');
    try {
      // The code goes to the number in the field; once confirmed it becomes the sign-in number.
      const result = await requestJobPhoneVerification(target);
      if ((result as { verified?: boolean }).verified) {
        setIsPhoneVerified(true);
        setVerifiedNumber(target);
        return;
      }
      setVerificationId(result.verificationId);
      setDevelopmentOtp(result.developmentOtp);
      setOtpSent(true);
      setResendCooldown(30);
      setTimeout(() => otpInputRef.current?.focus(), 300);
    } catch (err) {
      setOtpError(err instanceof Error ? err.message : t.work.sendCodeFailed);
    } finally {
      setOtpSending(false);
    }
  };

  const handleVerifyOtp = async (enteredCode: string) => {
    if (!verificationId) {
      setOtpError(t.work.sendCodeFirst);
      return;
    }
    setOtpVerifying(true);
    setOtpError('');
    try {
      const result = await verifyJobPhone(verificationId, enteredCode);
      const verified = cleanAndNormalizePhone(result.phoneNumber || phoneNumber);
      const previous = account?.phone;
      // The server has made this the account's sign-in number; mirror that here.
      await adoptVerifiedPhone(verified);
      if (previous && cleanAndNormalizePhone(paymentNumber) === cleanAndNormalizePhone(previous)) {
        setPaymentNumber(verified);
      }
      setPhoneNumber(verified);
      setVerifiedNumber(verified);
      setIsPhoneVerified(true);
      setOtpSent(false);
      setVerificationId(null);
    } catch (err) {
      setOtpError(err instanceof Error ? err.message : t.work.incorrectCode);
      setOtpCode('');
    } finally {
      setOtpVerifying(false);
    }
  };

  // ── Final Application Submit (Step 2) ────────────────────────────────────
  const handleFinalSubmit = async () => {
    if (!isPhoneVerified) {
      setGeneralError(t.work.verifyPhoneWithSms);
      return;
    }
    const cleanPhone = cleanAndNormalizePhone(
      verifiedNumber || account?.phone || phoneNumber.trim(),
    );
    if (!cleanPhone) {
      setGeneralError(t.work.verifyValidPhone);
      return;
    }
    if ((!nationalIdNumber.trim() && !idOnFileLast4) || idError) {
      setGeneralError(t.work.enterValidNationalId);
      return;
    }
    if (!idPhoto) {
      setGeneralError(t.work.uploadNationalIdDoc);
      return;
    }

    setGeneralError('');
    setSending(true);
    saveNow();

    try {
      const activePayment = cleanAndNormalizePhone(paymentNumber.trim() || cleanPhone);

      await apply({
        fullName: fullName.trim() || account?.name || 'Technician',
        phoneNumber: cleanPhone,
        trade: serviceExperiences[0]?.trade ?? 'Plumbing',
        yearsExperience: Number(serviceExperiences[0]?.yearsOfExperience) || 1,
        profilePictureUri: profilePicture?.uri,
        profilePictureSizeBytes: profilePicture?.size,
        profilePictureMimeType: profilePicture?.mimeType,
        idPhotoUri: idPhoto.uri,
        idPhotoSizeBytes: idPhoto.size,
        idPhotoMimeType: idPhoto.mimeType,
        certificateUris: certificates.map((c) => c.uri),
        certificateSizeBytes: certificates.map((c) => c.size),
        certificateMimeTypes: certificates.map((c) => c.mimeType),
        email: email.trim() || undefined,
        gender: gender || 'PREFER_NOT_TO_SAY',
        // Empty keeps the number already on file (only allowed when there is one).
        nationalIdNumber: nationalIdNumber.trim(),
        baseAddress: baseAddress.trim(),
        paymentMethod,
        paymentNumber: activePayment,
        baseLatitude,
        baseLongitude,
        serviceExperiences: serviceExperiences.map((exp) => ({
          categoryId: exp.trade === OTHER_TRADE ? null : exp.categoryId,
          trade: exp.trade,
          customName: exp.trade === 'Others' ? (exp.customName.trim() || 'Other') : exp.trade,
          yearsOfExperience: Number(exp.yearsOfExperience) || 0,
        })),
        businessType,
        ...(businessType === 'COMPANY' ? { company } : {}),
      });

    } catch (err) {
      setGeneralError(err instanceof Error ? err.message : t.work.applicationSubmitRetry);
    } finally {
      setSending(false);
    }
  };

  return (
    <>
    {fileSource.dialog}
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* ── Top Header & 2-Step Progress Indicator ──────────────────────── */}
      <View style={styles.headerBlock}>
        <Text style={[styles.mainTitle, { color: colors.foreground }]}>{t.work.technicianApplication}</Text>

        {/* Stepper Wizard Bar */}
        <View style={styles.stepperRow}>
          {/* Step 1 Pill */}
          <Pressable
            accessibilityRole="button"
            onPress={() => setCurrentStep(1)}
            style={[
              styles.stepBadge,
              {
                backgroundColor: currentStep === 1 ? colors.primary : colors.card,
                borderColor: currentStep === 1 ? colors.primary : colors.border,
              },
            ]}
          >
            <View
              style={[
                styles.stepNumberCircle,
                {
                  backgroundColor:
                    currentStep === 1
                      ? colors.primaryForeground
                      : isPhoneVerified
                      ? colors.success
                      : colors.muted,
                },
              ]}
            >
              {currentStep === 2 ? (
                <Feather name="check" size={13} color="#ffffff" />
              ) : (
                <Text
                  style={[
                    styles.stepNumberText,
                    { color: currentStep === 1 ? colors.primary : colors.mutedForeground },
                  ]}
                >
                  1
                </Text>
              )}
            </View>
            <Text
              style={[
                styles.stepBadgeLabel,
                {
                  color: currentStep === 1 ? colors.primaryForeground : colors.foreground,
                },
              ]}
            >
              {t.work.stepProfileTrades}
            </Text>
          </Pressable>

          {/* Connecting Connector Line */}
          <View
            style={[
              styles.stepConnector,
              { backgroundColor: currentStep === 2 ? colors.primary : colors.border },
            ]}
          />

          {/* Step 2 Pill */}
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              if (currentStep === 1) void handleProceedToStep2();
            }}
            style={[
              styles.stepBadge,
              {
                backgroundColor: currentStep === 2 ? colors.primary : colors.card,
                borderColor: currentStep === 2 ? colors.primary : colors.border,
              },
            ]}
          >
            <View
              style={[
                styles.stepNumberCircle,
                {
                  backgroundColor: currentStep === 2 ? colors.primaryForeground : colors.muted,
                },
              ]}
            >
              <Text
                style={[
                  styles.stepNumberText,
                  { color: currentStep === 2 ? colors.primary : colors.mutedForeground },
                ]}
              >
                2
              </Text>
            </View>
            <Text
              style={[
                styles.stepBadgeLabel,
                {
                  color: currentStep === 2 ? colors.primaryForeground : colors.mutedForeground,
                },
              ]}
            >
              {t.work.stepVerifyDocs}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* ── STEP 1: Personal Details, Location & Trades ─────────────────── */}
      {currentStep === 1 && (
        <View style={styles.stepContent}>
          {/* Profile Picture Card */}
          <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
            <Text style={[styles.cardTitle, { color: colors.foreground }]}>
              {t.work.profilePhoto} <Text style={[styles.optionalHint, { color: colors.mutedForeground }]}>{t.work.optional}</Text>
            </Text>

            <View style={styles.avatarRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={profilePicture ? t.work.changeProfilePhoto : t.work.uploadProfilePhoto}
                onPress={() =>
                  chooseSource(
                    (file) => setProfilePicture(file),
                    setProfilePictureSelectionError,
                    'application-picture',
                    true,
                  )
                }
                style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
              >
                {profilePicture?.uri ? (
                  <Image source={{ uri: profilePicture.uri }} style={[styles.avatarPreview, { borderWidth: 2, borderColor: colors.primary }]} contentFit="cover" />
                ) : (
                  <View style={[styles.avatarPlaceholder, { backgroundColor: dropzoneBg, borderWidth: 1.5, borderStyle: 'dashed', borderColor: dropzoneBorder }]}>
                    <Feather name="camera" size={24} color={colors.primary} />
                  </View>
                )}
              </Pressable>

              <View style={styles.avatarActions}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    chooseSource(
                      (file) => setProfilePicture(file),
                      setProfilePictureSelectionError,
                      'application-picture',
                      true,
                    )
                  }
                  style={({ pressed }) => [styles.uploadActionPill, { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 }]}
                >
                  <Feather name="upload" size={14} color={colors.primaryForeground} />
                  <Text style={[styles.uploadActionPillText, { color: colors.primaryForeground }]}>
                    {profilePicture ? t.work.changePhoto : t.work.uploadPhoto}
                  </Text>
                </Pressable>

                {profilePicture ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setProfilePicture(null)}
                    style={({ pressed }) => [styles.smallBtnOutline, { borderColor: colors.destructive, opacity: pressed ? 0.75 : 1 }]}
                  >
                    <Feather name="trash-2" size={14} color={colors.destructive} />
                    <Text style={[styles.smallBtnText, { color: colors.destructive }]}>{t.work.remove}</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
            {profilePictureSelectionError ? (
              <Text style={[styles.fieldError, { color: colors.destructive }]}>
                {profilePictureSelectionError}
              </Text>
            ) : null}
          </View>

          {/* How the technician works */}
          <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]} testID="work-business-type-card">
            <Text style={[styles.cardTitle, { color: colors.foreground }]}>{t.work.howDoYouWork}</Text>
            <BusinessTypeChoice
              value={businessType}
              onChange={(next) => {
                setBusinessType(next);
                setCompanyErrors({});
                if (step1Errors.company) setStep1Errors({ ...step1Errors, company: '' });
              }}
            />
            {businessType === 'COMPANY' && companyOnFileRejected ? (
              <Text style={[styles.fieldError, { color: colors.destructive }]} testID="company-not-approved-note">
                {t.work.companyDetailsNotApproved(companyRejectionReason ?? '')}
              </Text>
            ) : null}
            {businessType === 'COMPANY' ? (
              <CompanyFields
                value={company}
                onChange={(next) => {
                  setCompany(next);
                  if (Object.keys(companyErrors).length) setCompanyErrors(companyIssues(next));
                }}
                errors={companyErrors}
              />
            ) : null}
            {step1Errors.company ? (
              <Text style={[styles.fieldError, { color: colors.destructive }]}>{step1Errors.company}</Text>
            ) : null}
          </View>

          {/* Identity Information Card */}
          <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
            <Text style={[styles.cardTitle, { color: colors.foreground }]}>{t.work.personalInformation}</Text>

            {/* Full Name */}
            <Text style={[styles.label, { color: colors.foreground }]}>
              {t.work.fullName} <Text style={{ color: colors.destructive }}>*</Text>
            </Text>
            <TextInput
              value={fullName}
              onChangeText={(text) => {
                setFullName(text);
                if (step1Errors.fullName) setStep1Errors({ ...step1Errors, fullName: '' });
              }}
              placeholder={t.work.firstAndLastName}
              placeholderTextColor={colors.mutedForeground}
              style={[
                styles.input,
                {
                  backgroundColor: inputBg,
                  borderColor: step1Errors.fullName ? colors.destructive : inputBorder,
                  color: colors.foreground,
                },
              ]}
            />
            {step1Errors.fullName ? (
              <Text style={[styles.fieldError, { color: colors.destructive }]}>{step1Errors.fullName}</Text>
            ) : null}

            {/* Email Address */}
            <Text style={[styles.label, { color: colors.foreground }]}>
              {t.work.emailAddress} <Text style={[styles.optionalHint, { color: colors.mutedForeground }]}> {t.work.optional}</Text>
            </Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              placeholder="technician@example.com"
              placeholderTextColor={colors.mutedForeground}
              style={[
                styles.input,
                {
                  backgroundColor: inputBg,
                  borderColor: emailError ? colors.destructive : inputBorder,
                  color: colors.foreground,
                },
              ]}
            />
            {emailError ? (
              <Text style={[styles.fieldError, { color: colors.destructive }]}>{emailError}</Text>
            ) : null}

            {/* Gender Selection */}
            <Text style={[styles.label, { color: colors.foreground }]}>
              {t.work.gender} <Text style={[styles.optionalHint, { color: colors.mutedForeground }]}>{t.work.optional}</Text>
            </Text>
            <View style={styles.rowWrap}>
              {GENDER_OPTIONS.map((option) => {
                const selected = gender === option.value;
                return (
                  <Pressable
                    key={option.value}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    onPress={() => setGender(selected ? undefined : option.value)}
                    style={({ pressed }) => [
                      styles.chip,
                      {
                        borderColor: selected ? colors.primary : chipBorder,
                        backgroundColor: selected ? colors.primary : chipBg,
                        opacity: pressed ? 0.8 : 1,
                      },
                    ]}
                  >
                    <Feather
                      name={selected ? 'check-circle' : 'circle'}
                      size={14}
                      color={selected ? colors.primaryForeground : colors.mutedForeground}
                    />
                    <Text
                      style={[
                        styles.chipText,
                        { color: selected ? colors.primaryForeground : colors.foreground },
                      ]}
                    >
                      {t.work[option.labelKey]}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Location & Payout Card */}
          <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
            <Text style={[styles.cardTitle, { color: colors.foreground }]}>{t.work.locationAndPayout}</Text>

            <Text style={[styles.label, { color: colors.foreground }]}>
              {t.work.location} <Text style={{ color: colors.destructive }}>*</Text>
            </Text>
            <LocationPicker
              purpose="technician"
              hideMap
              value={{
                address: baseAddress,
                latitude: baseLatitude,
                longitude: baseLongitude,
              }}
              hasError={Boolean(step1Errors.baseAddress)}
              onChange={(selection) => {
                setBaseAddress(selection.address);
                setBaseLatitude(selection.latitude);
                setBaseLongitude(selection.longitude);
                if (step1Errors.baseAddress) {
                  setStep1Errors({ ...step1Errors, baseAddress: '' });
                }
              }}
            />
            {step1Errors.baseAddress ? (
              <Text style={[styles.fieldError, { color: colors.destructive }]}>
                {step1Errors.baseAddress}
              </Text>
            ) : null}

            {/* Payment Method */}
            <Text style={[styles.label, { color: colors.foreground }]}>{t.work.payoutMethod}</Text>
            <View style={styles.rowWrap}>
              {PAYOUT_OPTIONS.map((option) => {
                const selected = paymentMethod === option.value;
                return (
                  <Pressable
                    key={option.value}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    onPress={() => setPaymentMethod(option.value)}
                    style={({ pressed }) => [
                      styles.chip,
                      {
                        borderColor: selected ? colors.primary : chipBorder,
                        backgroundColor: selected ? colors.primary : chipBg,
                        opacity: pressed ? 0.8 : 1,
                      },
                    ]}
                  >
                    <Feather
                      name={selected ? 'check-circle' : 'circle'}
                      size={14}
                      color={selected ? colors.primaryForeground : colors.mutedForeground}
                    />
                    <Text
                      style={[
                        styles.chipText,
                        { color: selected ? colors.primaryForeground : colors.foreground },
                      ]}
                    >
                      {t.work[option.labelKey]}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Payment Number */}
            <Text style={[styles.label, { color: colors.foreground }]}>{t.work.payoutPhoneAccount}</Text>
            <TextInput
              value={paymentNumber}
              onChangeText={setPaymentNumber}
              keyboardType="phone-pad"
              placeholder="+250788123456"
              placeholderTextColor={colors.mutedForeground}
              style={[
                styles.input,
                { backgroundColor: inputBg, borderColor: inputBorder, color: colors.foreground },
              ]}
            />
          </View>

          {/* Trades & Experience Card */}
          <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
            <View style={styles.cardHeaderRow}>
              <View style={styles.cardHeaderText}>
                <Text style={[styles.cardTitle, { color: colors.foreground }]}>{t.work.tradesAndSkills}</Text>
              </View>
              {serviceExperiences.length < 10 ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={addServiceExperience}
                  style={({ pressed }) => [styles.addTradeBtn, { backgroundColor: colors.primary + '1A', borderColor: colors.primary, opacity: pressed ? 0.8 : 1 }]}
                >
                  <Feather name="plus" size={14} color={colors.primary} />
                  <Text style={[styles.addTradeText, { color: colors.primary }]}>{t.work.addTrade}</Text>
                </Pressable>
              ) : null}
            </View>

            {serviceExperiences.map((exp, idx) => (
              <View
                key={`trade-${idx}`}
                style={[
                  styles.tradeBlock,
                  { backgroundColor: inputBg, borderColor: cardBorder },
                ]}
              >
                <View style={styles.tradeHeader}>
                  <Text style={[styles.tradeIndexTitle, { color: colors.foreground }]}>
                    {t.work.tradeNumber(idx + 1)}
                  </Text>
                  {serviceExperiences.length > 1 ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => removeServiceExperience(idx)}
                      hitSlop={8}
                    >
                      <Feather name="trash-2" size={16} color={colors.destructive} />
                    </Pressable>
                  ) : null}
                </View>

                {/* Wrapped Trade Picker so every option is visible and unmistakably clickable */}
                <View style={styles.rowWrap}>
                  {catalogLoading && !tradeOptions.length ? (
                    <ActivityIndicator color={colors.primary} style={{ marginHorizontal: 8 }} />
                  ) : null}
                  {[...tradeOptions.map((service) => ({ id: service.id!, label: service.label })), { id: null, label: OTHER_TRADE }].map(
                    (option) => {
                      const isSelected = option.id ? exp.categoryId === option.id : exp.trade === OTHER_TRADE;
                      return (
                        <Pressable
                          key={option.id ?? OTHER_TRADE}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: isSelected }}
                          onPress={() => selectTrade(idx, option.id, option.label)}
                          style={({ pressed }) => [
                            styles.chip,
                            {
                              borderColor: isSelected ? colors.primary : chipBorder,
                              backgroundColor: isSelected ? colors.primary : chipBg,
                              opacity: pressed ? 0.8 : 1,
                            },
                          ]}
                        >
                          <Feather
                            name={isSelected ? 'check-circle' : 'circle'}
                            size={14}
                            color={isSelected ? colors.primaryForeground : colors.mutedForeground}
                          />
                          <Text
                            style={[
                              styles.chipText,
                              { color: isSelected ? colors.primaryForeground : colors.foreground },
                            ]}
                          >
                            {option.id ? option.label : t.work.others}
                          </Text>
                        </Pressable>
                      );
                    },
                  )}
                </View>
                {catalogError && !tradeOptions.length ? (
                  <Pressable accessibilityRole="button" onPress={() => void refreshCatalog()} hitSlop={6}>
                    <Text style={[styles.fieldError, { color: colors.destructive }]}>
                      {t.work.loadTradesTapRetry}
                    </Text>
                  </Pressable>
                ) : null}

                {exp.trade === OTHER_TRADE ? (
                  <TextInput
                    value={exp.customName}
                    onChangeText={(val) => updateServiceExperience(idx, 'customName', val)}
                    placeholder={t.work.customTradePlaceholder}
                    placeholderTextColor={colors.mutedForeground}
                    style={[
                      styles.input,
                      {
                        backgroundColor: colors.card,
                        borderColor: colors.border,
                        color: colors.foreground,
                        marginTop: 8,
                      },
                    ]}
                  />
                ) : null}

                {/* Experience Stepper */}
                <View style={styles.yearsRow}>
                  <Text style={[styles.label, styles.yearsLabel, { color: colors.foreground, marginTop: 0 }]}>
                    {t.work.yearsOfExperience}
                  </Text>
                  <View style={styles.stepperControl}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() =>
                        updateServiceExperience(
                          idx,
                          'yearsOfExperience',
                          Math.max(1, (exp.yearsOfExperience || 1) - 1),
                        )
                      }
                      style={[styles.stepperBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
                    >
                      <Feather name="minus" size={14} color={colors.foreground} />
                    </Pressable>
                    <Text style={[styles.stepperVal, { color: colors.foreground }]}>
                      {t.work.yearsShort(exp.yearsOfExperience)}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() =>
                        updateServiceExperience(
                          idx,
                          'yearsOfExperience',
                          Math.min(40, (exp.yearsOfExperience || 1) + 1),
                        )
                      }
                      style={[styles.stepperBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
                    >
                      <Feather name="plus" size={14} color={colors.foreground} />
                    </Pressable>
                  </View>
                </View>
              </View>
            ))}
            {step1Errors.trades ? (
              <Text style={[styles.fieldError, { color: colors.destructive }]}>{step1Errors.trades}</Text>
            ) : null}
          </View>

          {/* Continue to Step 2 */}
          <View style={[styles.continueCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
            {!step1Ready ? (
              <Text style={[styles.continueHint, { color: colors.mutedForeground }]} testID="step1-missing">
                {Object.values(step1Missing).join(' ')}
              </Text>
            ) : null}
            <Button
              label={t.continue}
              featherIcon="arrow-right"
              iconPosition="trailing"
              disabled={!step1Ready}
              onPress={() => void handleProceedToStep2()}
              testID="continue-to-step2"
            />
          </View>
        </View>
      )}

      {/* ── STEP 2: Phone OTP Verification & KYC Documents ──────────────── */}
      {currentStep === 2 && (
        <View style={styles.stepContent}>
          {/* Phone Verification Card */}
          <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
            <Text style={[styles.cardTitle, { color: colors.foreground }]}>{t.work.phoneVerification}</Text>

            {isPhoneVerified ? (
              <View
                style={[
                  styles.verifiedBadgeRow,
                  { backgroundColor: colors.successMuted, borderColor: colors.success },
                ]}
              >
                <Feather name="check-circle" size={20} color={colors.success} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.verifiedBadgeTitle, { color: colors.success }]}>
                    {t.work.phoneVerified}
                  </Text>
                  <Text style={[styles.verifiedBadgeSubtitle, { color: colors.foreground }]}>
                    {cleanAndNormalizePhone(phoneNumber || account?.phone || '')}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  testID="verify-phone-change"
                  onPress={() => {
                    setIsPhoneVerified(false);
                    setOtpSent(false);
                    setOtpError('');
                  }}
                  hitSlop={8}
                >
                  <Text style={[styles.resendAction, { color: colors.primary }]}>{t.work.useDifferentNumber}</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.otpBlock}>
                <Text style={[styles.label, { color: colors.foreground, marginTop: 4 }]}>
                  {t.work.phoneNumberLabel} <Text style={{ color: colors.destructive }}>*</Text>
                </Text>
                <TextInput
                  testID="verify-phone-input"
                  value={phoneNumber}
                  onChangeText={changeVerifyNumber}
                  editable={!otpSent && !otpSending}
                  keyboardType="phone-pad"
                  placeholder="+250788123456"
                  placeholderTextColor={colors.mutedForeground}
                  style={[
                    styles.input,
                    { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground },
                    otpSent && { opacity: 0.6 },
                  ]}
                />
                {otpSent ? (
                  <Pressable
                    accessibilityRole="button"
                    testID="verify-phone-edit"
                    onPress={() => changeVerifyNumber(phoneNumber)}
                    hitSlop={8}
                  >
                    <Text style={[styles.resendAction, { color: colors.primary }]}>{t.work.changeNumber}</Text>
                  </Pressable>
                ) : (
                  <Text style={[styles.cardHint, { color: colors.mutedForeground }]}>
                    {cleanAndNormalizePhone(phoneNumber) === account?.phone
                      ? t.work.currentSignInNumber
                      : t.work.signInWithNewNumber(account?.phone ?? '')}
                  </Text>
                )}
                {!otpSent && otpError ? (
                  <Text style={[styles.fieldError, { color: colors.destructive }]}>{otpError}</Text>
                ) : null}

                {!otpSent ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void handleSendOtp()}
                    disabled={otpSending}
                    style={[styles.sendCodeBtn, { backgroundColor: colors.primary }]}
                  >
                    {otpSending ? (
                      <ActivityIndicator color={colors.primaryForeground} size="small" />
                    ) : (
                      <>
                        <Feather name="send" size={15} color={colors.primaryForeground} />
                        <Text style={[styles.sendCodeText, { color: colors.primaryForeground }]}>
                          {t.work.sendVerificationCode}
                        </Text>
                      </>
                    )}
                  </Pressable>
                ) : (
                  <View style={styles.otpEntrySection}>
                    <Text style={[styles.label, { color: colors.foreground, marginTop: 10 }]}>
                      {t.work.enterCode(OTP_LENGTH)}
                    </Text>

                    {/* 6-Digit OTP Cells */}
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => otpInputRef.current?.focus()}
                      style={styles.cellRow}
                    >
                      {Array.from({ length: OTP_LENGTH }).map((_, index) => {
                        const digit = otpCode[index] ?? '';
                        const active = index === otpCode.length;
                        return (
                          <View
                            key={index}
                            style={[
                              styles.otpCell,
                              {
                                backgroundColor: colors.background,
                                borderColor: otpError
                                  ? colors.destructive
                                  : active
                                  ? colors.primary
                                  : colors.border,
                              },
                            ]}
                          >
                            <Text style={[styles.otpCellText, { color: colors.foreground }]}>
                              {digit}
                            </Text>
                          </View>
                        );
                      })}
                      <TextInput
                        ref={otpInputRef}
                        accessibilityLabel={t.work.verificationCodeInput}
                        value={otpCode}
                        onChangeText={(val) => {
                          const digits = val.replace(/\D/g, '').slice(0, OTP_LENGTH);
                          setOtpCode(digits);
                          setOtpError('');
                          if (digits.length === OTP_LENGTH) {
                            void handleVerifyOtp(digits);
                          }
                        }}
                        keyboardType="number-pad"
                        maxLength={OTP_LENGTH}
                        style={styles.hiddenInput}
                        caretHidden
                      />
                    </Pressable>

                    {developmentOtp ? (
                      <View
                        accessibilityRole="text"
                        testID="technician-development-otp"
                        style={[styles.developmentOtp, { backgroundColor: colors.warningMuted, borderColor: colors.warning }]}
                      >
                        <Text style={[styles.developmentOtpLabel, { color: colors.mutedForeground }]}>{t.work.developmentCode}</Text>
                        <Text selectable style={[styles.developmentOtpCode, { color: colors.foreground }]}>{developmentOtp}</Text>
                        <Text style={[styles.cardHint, { color: colors.mutedForeground }]}>{t.work.developmentCodeHint}</Text>
                      </View>
                    ) : null}

                    {otpVerifying ? (
                      <View style={styles.verifyingRow}>
                        <ActivityIndicator size="small" color={colors.primary} />
                        <Text style={[styles.verifyingText, { color: colors.primary }]}>
                          {t.work.verifyingCode}
                        </Text>
                      </View>
                    ) : null}

                    {otpError ? (
                      <Text style={[styles.fieldError, { color: colors.destructive }]}>
                        {otpError}
                      </Text>
                    ) : null}

                    {/* Resend Action */}
                    <View style={styles.resendRow}>
                      {resendCooldown > 0 ? (
                        <Text style={[styles.resendText, { color: colors.mutedForeground }]}>
                          {t.work.resendIn(resendCooldown)}
                        </Text>
                      ) : (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => void handleSendOtp()}
                          hitSlop={8}
                        >
                          <Text style={[styles.resendAction, { color: colors.primary }]}>
                            {t.work.resendVerificationCode}
                          </Text>
                        </Pressable>
                      )}
                    </View>
                  </View>
                )}
              </View>
            )}
          </View>

          {/* National ID Document Card (REQUIRED) */}
          <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
            <Text style={[styles.cardTitle, { color: colors.foreground }]}>
              {t.work.nationalId} <Text style={{ color: colors.destructive }}>*</Text>
            </Text>

            {/* 16-Digit National ID Number */}
            <Text style={[styles.label, { color: colors.foreground }]}>
              {t.work.idNumber16} <Text style={{ color: colors.destructive }}>*</Text>
            </Text>
            <TextInput
              value={nationalIdNumber}
              onChangeText={setNationalIdNumber}
              keyboardType="number-pad"
              maxLength={16}
              placeholder={idOnFileLast4 ? t.work.idOnFilePlaceholder(idOnFileLast4) : '1 1990 8 0012345 6 78'}
              placeholderTextColor={colors.mutedForeground}
              style={[
                styles.input,
                {
                  backgroundColor: inputBg,
                  borderColor: idError ? colors.destructive : inputBorder,
                  color: colors.foreground,
                },
              ]}
            />
            {idError ? (
              <Text style={[styles.fieldError, { color: colors.destructive }]}>{idError}</Text>
            ) : idOnFileLast4 && !nationalIdNumber.trim() ? (
              <Text testID="national-id-on-file" style={[styles.cardHint, { color: colors.mutedForeground }]}>
                {t.work.idOnFileHint(idOnFileLast4)}
              </Text>
            ) : null}

            {/* National ID Document Picker */}
            <Text style={[styles.label, { color: colors.foreground, marginTop: 14 }]}>
              {t.work.nationalIdCardDoc} <Text style={{ color: colors.destructive }}>*</Text>
            </Text>

            {idPhoto ? (
              <View
                style={[
                  styles.docPreviewCard,
                  { backgroundColor: inputBg, borderColor: colors.primary + '55' },
                ]}
              >
                <View style={[styles.docIconBox, { backgroundColor: dropzoneBg }]}>
                  <Feather name="file-text" size={22} color={colors.primary} />
                </View>
                <View style={styles.docInfo}>
                  <Text style={[styles.docName, { color: colors.foreground }]} numberOfLines={1}>
                    {idPhoto.name ?? t.work.nationalIdCard}
                  </Text>
                  <Text style={[styles.docMeta, { color: colors.mutedForeground }]}>
                    {idPhoto.size ? `${(idPhoto.size / (1024 * 1024)).toFixed(2)} MB • ` : ''}
                    {idPhoto.mimeType?.includes('pdf') ? t.work.pdfDocument : t.work.idPhoto}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setIdPhoto(null)}
                  hitSlop={8}
                  style={styles.docRemoveBtn}
                >
                  <Feather name="x" size={18} color={colors.destructive} />
                </Pressable>
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  chooseSource((file) => setIdPhoto(file), setIdPhotoSelectionError, 'application-id', false)
                }
                style={({ pressed }) => [
                  styles.uploadDropzone,
                  { backgroundColor: dropzoneBg, borderColor: dropzoneBorder, opacity: pressed ? 0.85 : 1 },
                ]}
              >
                <View style={[styles.uploadIconCircle, { backgroundColor: colors.primary + '22' }]}>
                  <Feather name="upload-cloud" size={24} color={colors.primary} />
                </View>
                <Text style={[styles.uploadDropzoneTitle, { color: colors.foreground }]}>
                  {t.work.tapToUploadNationalId}
                </Text>
                <Text style={[styles.uploadDropzoneHint, { color: colors.mutedForeground }]}>
                  {t.work.takePhotoOrPdfMax(MAX_UPLOAD_SIZE_LABEL)}
                </Text>
                <View style={[styles.uploadActionPill, { backgroundColor: colors.primary, marginTop: 6 }]}>
                  <Feather name="camera" size={14} color={colors.primaryForeground} />
                  <Text style={[styles.uploadActionPillText, { color: colors.primaryForeground }]}>
                    {t.work.choosePhotoOrPdfButton}
                  </Text>
                </View>
              </Pressable>
            )}
            {idPhotoSelectionError ? (
              <Text style={[styles.fieldError, { color: colors.destructive }]}>
                {idPhotoSelectionError}
              </Text>
            ) : null}
          </View>

          {/* TVET & Trade Certificates Card (OPTIONAL) */}
          <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
            <View style={styles.cardHeaderRow}>
              <View style={styles.cardHeaderText}>
                <Text style={[styles.cardTitle, { color: colors.foreground }]}>
                  {t.work.certificates} <Text style={[styles.optionalHint, { color: colors.mutedForeground }]}>{t.work.optionalCount(certificates.length, 5)}</Text>
                </Text>
              </View>
            </View>

            {certificates.map((cert, idx) => (
              <View
                key={`cert-${idx}`}
                style={[
                  styles.docPreviewCard,
                  { backgroundColor: inputBg, borderColor: cardBorder, marginTop: 6 },
                ]}
              >
                <View style={[styles.docIconBox, { backgroundColor: dropzoneBg }]}>
                  <Feather name="award" size={20} color={colors.primary} />
                </View>
                <View style={styles.docInfo}>
                  <Text style={[styles.docName, { color: colors.foreground }]} numberOfLines={1}>
                    {cert.name ?? t.work.certificateNumber(idx + 1)}
                  </Text>
                  <Text style={[styles.docMeta, { color: colors.mutedForeground }]}>
                    {cert.size ? `${(cert.size / (1024 * 1024)).toFixed(2)} MB • ` : ''}
                    {cert.mimeType?.includes('pdf') ? t.work.pdfDocument : t.work.certificateImage}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setCertificates(certificates.filter((_, i) => i !== idx))}
                  hitSlop={8}
                  style={styles.docRemoveBtn}
                >
                  <Feather name="trash-2" size={16} color={colors.destructive} />
                </Pressable>
              </View>
            ))}

            {certificates.length < 5 ? (
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  chooseSource(
                    (file) => setCertificates([...certificates, file]),
                    setCertificateSelectionError,
                    'application-certificate',
                    false,
                  )
                }
                style={({ pressed }) => [
                  styles.uploadDropzone,
                  { backgroundColor: dropzoneBg, borderColor: dropzoneBorder, opacity: pressed ? 0.85 : 1 },
                ]}
              >
                <View style={[styles.uploadIconCircle, { backgroundColor: colors.primary + '22' }]}>
                  <Feather name="award" size={22} color={colors.primary} />
                </View>
                <Text style={[styles.uploadDropzoneTitle, { color: colors.foreground }]}>
                  {certificates.length > 0 ? t.work.addAnotherCertificate : t.work.tapToUploadCertificate}
                </Text>
                <Text style={[styles.uploadDropzoneHint, { color: colors.mutedForeground }]}>
                  {t.work.photoOrPdfUpTo(MAX_UPLOAD_SIZE_LABEL)}
                </Text>
                <View style={[styles.uploadActionPill, { backgroundColor: colors.primary, marginTop: 6 }]}>
                  <Feather name="plus" size={14} color={colors.primaryForeground} />
                  <Text style={[styles.uploadActionPillText, { color: colors.primaryForeground }]}>
                    {t.work.choosePhotoOrPdfButton}
                  </Text>
                </View>
              </Pressable>
            ) : null}
            {certificateSelectionError ? (
              <Text style={[styles.fieldError, { color: colors.destructive }]}>
                {certificateSelectionError}
              </Text>
            ) : null}
          </View>

          {/* General Error or Application Failure */}
          {generalError || applicationError ? (
            <View
              style={[
                styles.errorCard,
                { backgroundColor: colors.destructiveMuted, borderColor: colors.destructive },
              ]}
            >
              <Feather name="alert-triangle" size={18} color={colors.destructive} />
              <Text style={[styles.errorCardText, { color: colors.destructive }]}>
                {generalError || applicationError}
              </Text>
            </View>
          ) : null}

          {/* Action Buttons: Submit & Back */}
          <Pressable
            accessibilityRole="button"
            onPress={() => void handleFinalSubmit()}
            disabled={submitting}
            style={[
              styles.primaryBtn,
              {
                backgroundColor: colors.primary,
                opacity: submitting ? 0.7 : 1,
              },
            ]}
          >
            {submitting ? (
              <ActivityIndicator color={colors.primaryForeground} size="small" />
            ) : (
              <Text style={[styles.primaryBtnText, { color: colors.primaryForeground }]}>
                {reapplying ? t.work.submitNewApplication : t.work.submitApplicationForReview}
              </Text>
            )}
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setCurrentStep(1);
              onScrollTop?.();
            }}
            style={[styles.secondaryBackBtn, { borderColor: colors.border }]}
          >
            <Feather name="arrow-left" size={16} color={colors.foreground} />
            <Text style={[styles.secondaryBackText, { color: colors.foreground }]}>
              {t.work.backToProfileTrades}
            </Text>
          </Pressable>
        </View>
      )}
    </View>
    </>
  );
}

const styles = StyleSheet.create({
  // Home already gives the form its 20pt screen gutter; no second inset here.
  container: {
    paddingBottom: 40,
    gap: 16,
  },
  headerBlock: {
    gap: 6,
    marginBottom: 4,
  },
  mainTitle: {
    fontFamily: 'Inter_700Bold',
    fontSize: 22,
    letterSpacing: -0.4,
  },
  mainSubtitle: {
    fontFamily: 'Inter_400Regular',
    fontSize: 13,
    lineHeight: 18,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    gap: 8,
  },
  stepBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 20,
    paddingVertical: 7,
    paddingHorizontal: 12,
    flex: 1,
    justifyContent: 'center',
  },
  stepNumberCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumberText: {
    fontFamily: 'Inter_700Bold',
    fontSize: 11,
  },
  stepBadgeLabel: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 12,
  },
  stepConnector: {
    width: 16,
    height: 2,
    borderRadius: 1,
  },
  stepContent: {
    gap: 14,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  // The title shrinks and wraps so the button beside it always stays inside the card.
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 4,
  },
  cardHeaderText: {
    flex: 1,
    minWidth: 0,
  },
  cardTitle: {
    fontFamily: 'Inter_700Bold',
    fontSize: 15,
  },
  cardHint: {
    fontFamily: 'Inter_400Regular',
    fontSize: 12,
    lineHeight: 16,
  },
  label: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
    marginTop: 6,
  },
  optionalHint: {
    fontFamily: 'Inter_400Regular',
    fontSize: 12,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: 'Inter_500Medium',
    fontSize: 14,
  },
  fieldError: {
    fontFamily: 'Inter_500Medium',
    fontSize: 12,
    marginTop: 2,
  },
  avatarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginTop: 6,
  },
  avatarPreview: {
    width: 64,
    height: 64,
    borderRadius: 32,
  },
  avatarPlaceholder: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarActions: {
    gap: 8,
  },
  smallBtn: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 9,
  },
  smallBtnOutline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 9,
    borderWidth: 1,
  },
  smallBtnText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 12,
  },
  rowWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  tradeScroll: {
    flexGrow: 0,
    marginTop: 4,
  },
  tradeScrollContent: {
    gap: 8,
    paddingVertical: 2,
  },
  continueCard: { borderWidth: 1, borderRadius: 18, padding: 14, gap: 12, marginTop: 4 },
  continueHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  continueStep: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  continueTitle: { fontFamily: 'Inter_700Bold', fontSize: 14 },
  continueHint: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 17, marginTop: 2 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: 40,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
  },
  uploadIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  uploadActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    minHeight: 40,
    paddingVertical: 9,
    paddingHorizontal: 18,
    borderRadius: 999,
  },
  uploadActionPillText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
  },
  addTradeBtn: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  addTradeText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 12,
  },
  tradeBlock: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 8,
    marginTop: 6,
  },
  tradeHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  tradeIndexTitle: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
  },
  // On narrow cards the stepper drops under the label instead of overflowing the card.
  yearsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    rowGap: 8,
    columnGap: 10,
    marginTop: 6,
  },
  yearsLabel: {
    flexShrink: 1,
  },
  stepperControl: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginLeft: 'auto',
  },
  stepperBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperVal: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
    minWidth: 42,
    textAlign: 'center',
  },
  primaryBtn: {
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  primaryBtnText: {
    fontFamily: 'Inter_700Bold',
    fontSize: 15,
  },
  secondaryBackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  secondaryBackText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 14,
  },
  verifiedBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 6,
  },
  verifiedBadgeTitle: {
    fontFamily: 'Inter_700Bold',
    fontSize: 13,
  },
  verifiedBadgeSubtitle: {
    fontFamily: 'Inter_500Medium',
    fontSize: 13,
  },
  otpBlock: {
    gap: 10,
    marginTop: 4,
  },
  unverifiedNotice: {
    marginBottom: 4,
  },
  bodyText: {
    fontFamily: 'Inter_400Regular',
    fontSize: 13,
    lineHeight: 18,
  },
  sendCodeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    borderRadius: 10,
  },
  sendCodeText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
  },
  otpEntrySection: {
    gap: 8,
  },
  developmentOtp: { alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 16, padding: 14, marginTop: 8 },
  developmentOtpLabel: { fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 1 },
  developmentOtpCode: { fontFamily: 'Inter_700Bold', fontSize: 28, letterSpacing: 8 },
  cellRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    position: 'relative',
    height: 52,
    gap: 8,
    marginVertical: 4,
  },
  otpCell: {
    flex: 1,
    height: 52,
    maxWidth: 52,
    borderWidth: 1.5,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  otpCellText: {
    fontFamily: 'Inter_700Bold',
    fontSize: 20,
  },
  hiddenInput: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    opacity: 0.01,
    height: '100%',
    width: '100%',
    color: 'transparent',
  },
  verifyingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    justifyContent: 'center',
  },
  verifyingText: {
    fontFamily: 'Inter_500Medium',
    fontSize: 12,
  },
  resendRow: {
    alignItems: 'center',
    marginTop: 4,
  },
  resendText: {
    fontFamily: 'Inter_400Regular',
    fontSize: 12,
  },
  resendAction: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 12,
  },
  uploadDropzone: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderRadius: 14,
    paddingVertical: 22,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 6,
  },
  uploadDropzoneTitle: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 14,
  },
  uploadDropzoneHint: {
    fontFamily: 'Inter_400Regular',
    fontSize: 12,
  },
  docPreviewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 6,
  },
  docIconBox: {
    width: 40,
    height: 40,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  docInfo: {
    flex: 1,
    gap: 2,
  },
  docName: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
  },
  docMeta: {
    fontFamily: 'Inter_400Regular',
    fontSize: 11,
  },
  docRemoveBtn: {
    padding: 6,
  },
  errorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  errorCardText: {
    fontFamily: 'Inter_500Medium',
    fontSize: 13,
    flex: 1,
  },
});
