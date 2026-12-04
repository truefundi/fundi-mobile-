import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Feather, Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Image, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { AppTextInput } from '@/components/ui/AppTextInput';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { LocationPickerMap, type MapCoordinates } from '@/components/ui/LocationPickerMap';
import { useColors } from '@/hooks/useColors';
import { useFundi } from '@/context/FundiContext';
import { useAuth } from '@/context/AuthContext';
import { formatMoney } from '@/constants/jobs';
import { normalisePhone } from '@/constants/auth';
import { FundiApiError } from '@/services/fundi-api';
import {
  addSavedLocation,
  parseSavedLocations,
  SAVED_LOCATIONS_KEY,
  type SavedLocation,
} from '@/services/saved-locations';

type Urgency = 'Emergency' | 'Today' | 'Schedule';

type PaymentProvider = {
  provider: 'MTN' | 'AIRTEL';
  isEnabled: boolean;
  mode: 'API' | 'MANUAL';
  paymentCode: string | null;
  instructions: string | null;
};

type PaymentAvailability = {
  validPayment: {
    id: string;
    amount: number;
    validUntil: string;
    status: 'VALID' | 'RESUMED';
  } | null;
  latestClaim: {
    id: string;
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
    paymentMethod: 'MTN' | 'AIRTEL' | 'CREDIT_CARD';
    reviewNote: string | null;
    createdAt: string;
    bookingPaymentId: string | null;
  } | null;
};

type MatchingTechnician = {
  technicianId: string;
  fullName: string;
  matchAccuracy: number;
  distanceMeters: number | null;
  yearsOfExperience: number;
  publicLocationLabel: string | null;
  availabilityStatus: 'ONLINE' | 'OFFLINE';
};

type JobPhoneStatus = {
  phoneNumber: string | null;
  verified: boolean;
  emailAddress: string | null;
};

type LocationSuggestion = MapCoordinates & {
  query: string;
  displayName: string;
};

function normalizeCoordinates(coordinates: MapCoordinates): MapCoordinates {
  return {
    latitude: Number(coordinates.latitude.toFixed(6)),
    longitude: Number(coordinates.longitude.toFixed(6)),
  };
}

function createUuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/gu, (character) => {
    const random = Math.floor(Math.random() * 16);
    return (character === 'x' ? random : (random & 0x3) | 0x8).toString(16);
  });
}

function dateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function providerForPhone(phone: string): PaymentProvider['provider'] | null {
  const digits = phone.replace(/\D/gu, '');
  const prefix = digits.startsWith('250') ? digits.slice(3, 5) : digits.slice(-9, -7);
  if ((prefix === '72' || prefix === '73') && digits.length >= 9) return 'AIRTEL';
  if ((prefix === '78' || prefix === '79') && digits.length >= 9) return 'MTN';
  return null;
}

export default function RequestScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { service: serviceParam, emergency } = useLocalSearchParams<{ service?: string; emergency?: string }>();
  const service = serviceParam || 'General Maintenance';
  const { addRequest, getBookingQuote } = useFundi();
  const { account, apiRequest, updateVerifiedPhone } = useAuth();
  const [step, setStep] = useState(1);
  const [problem, setProblem] = useState('');
  const [urgency, setUrgency] = useState<Urgency>(emergency === 'true' ? 'Emergency' : 'Today');
  const [scheduledFor, setScheduledFor] = useState<string | null>(null);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [matchingTechnicians, setMatchingTechnicians] = useState<MatchingTechnician[]>([]);
  const [isMatchingTechnicians, setIsMatchingTechnicians] = useState(false);
  const [matchingTechniciansError, setMatchingTechniciansError] = useState('');
  const [selectedTechnicianId, setSelectedTechnicianId] = useState<string | null>(null);
  const [photoUri, setPhotoUri] = useState<string>();
  const [locationLabel, setLocationLabel] = useState('');
  const [locationCoordinates, setLocationCoordinates] = useState<MapCoordinates | null>(null);
  const [locationSearch, setLocationSearch] = useState('');
  const [locationSuggestions, setLocationSuggestions] = useState<LocationSuggestion[]>([]);
  const [isLoadingSuggestions, setIsLoadingSuggestions] = useState(false);
  const [suggestionError, setSuggestionError] = useState('');
  const selectedSearchValue = useRef<string | null>(null);
  const suggestionRequestId = useRef(0);
  const [savedLocations, setSavedLocations] = useState<SavedLocation[]>([]);
  const [isLocating, setIsLocating] = useState(false);
  const [isValidatingStep, setIsValidatingStep] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [bookingQuote, setBookingQuote] = useState<{ customerTotal: number; currency: string } | null>(null);
  const [isQuoteLoading, setIsQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState('');
  const [paymentProviders, setPaymentProviders] = useState<PaymentProvider[]>([]);
  const [isPaymentLoading, setIsPaymentLoading] = useState(false);
  const [paymentError, setPaymentError] = useState('');
  const [selectedProvider, setSelectedProvider] = useState<PaymentProvider['provider'] | null>(null);
  const [paymentPhone, setPaymentPhone] = useState(account?.phone ?? '');
  const [paymentStage, setPaymentStage] = useState<'review' | 'options' | 'pending' | 'phone' | 'sending'>('review');
  const [paymentAvailability, setPaymentAvailability] = useState<PaymentAvailability | null>(null);
  const [isCheckingPayment, setIsCheckingPayment] = useState(false);
  const [serviceCategoryId, setServiceCategoryId] = useState<string | null>(null);
  const [phoneStatus, setPhoneStatus] = useState<JobPhoneStatus | null>(null);
  const [phoneNumberInput, setPhoneNumberInput] = useState(account?.phone ?? '');
  const [phoneVerificationId, setPhoneVerificationId] = useState<string | null>(null);
  const [phoneOtp, setPhoneOtp] = useState('');
  const [developmentOtp, setDevelopmentOtp] = useState<string | null>(null);
  const [phoneDeliveryMethod, setPhoneDeliveryMethod] = useState<'email' | 'sms' | 'development' | null>(null);
  const [isPhoneVerificationPending, setIsPhoneVerificationPending] = useState(false);
  const isSos = urgency === 'Emergency';
  const paymentStep = isSos ? 4 : 5;
  const stepCount = paymentStep;
  const enabledProviders = useMemo(
    () => paymentProviders.filter((provider) => provider.isEnabled),
    [paymentProviders],
  );
  const activeProvider = useMemo(
    () => enabledProviders.find((provider) => provider.provider === selectedProvider) ?? null,
    [enabledProviders, selectedProvider],
  );
  const daysInCalendarMonth = new Date(
    calendarMonth.getFullYear(),
    calendarMonth.getMonth() + 1,
    0,
  ).getDate();
  const calendarStartDay = new Date(
    calendarMonth.getFullYear(),
    calendarMonth.getMonth(),
    1,
  ).getDay();
  const calendarCells: (Date | null)[] = [
    ...Array.from({ length: calendarStartDay }, () => null),
    ...Array.from(
      { length: daysInCalendarMonth },
      (_, index) => new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), index + 1),
    ),
  ];
  while (calendarCells.length % 7 !== 0) calendarCells.push(null);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  useEffect(() => {
    if (Platform.OS !== 'android' || step === 1) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isSubmitting || isCheckingPayment) return true;
      setError('');
      if (step === paymentStep && paymentStage !== 'review') {
        setPaymentStage('review');
        return true;
      }
      setStep((current) => Math.max(1, current - 1));
      return true;
    });
    return () => subscription.remove();
  }, [isCheckingPayment, isSubmitting, paymentStage, paymentStep, step]);

  const loadPaymentProviders = useCallback(async () => {
    setIsPaymentLoading(true);
    setPaymentError('');
    try {
      const providers = await apiRequest<PaymentProvider[]>('/api/v1/payments/providers', {
        method: 'GET',
      });
      setPaymentProviders(providers);
      const phoneProvider = providerForPhone(paymentPhone);
      const preferredProvider = providers.find((provider) => provider.provider === phoneProvider)
        ?? providers[0];
      setSelectedProvider(
        (currentSelection) =>
        currentSelection && providers.some((provider) => provider.provider === currentSelection)
          ? currentSelection
          : preferredProvider?.provider ?? null,
      );
    } catch (failure) {
      setPaymentError(failure instanceof Error ? failure.message : 'Could not load payment methods.');
    } finally {
      setIsPaymentLoading(false);
    }
  }, [apiRequest, paymentPhone]);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(SAVED_LOCATIONS_KEY)
      .then((raw) => {
        if (active) setSavedLocations(parseSavedLocations(raw));
      })
      .catch((failure: unknown) => {
        console.error('Could not load saved service locations.', failure);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const query = locationSearch.trim();
    const requestId = ++suggestionRequestId.current;
    if (query.length < 3 || query === selectedSearchValue.current) {
      setLocationSuggestions([]);
      setIsLoadingSuggestions(false);
      setSuggestionError('');
      return;
    }

    setIsLoadingSuggestions(true);
    setSuggestionError('');
    const timer = setTimeout(() => {
      void apiRequest<LocationSuggestion[]>('/api/v1/jobs/location-suggestions', {
        body: {
          query,
          latitude: locationCoordinates?.latitude ?? -1.9441,
          longitude: locationCoordinates?.longitude ?? 30.0619,
        },
      })
        .then((suggestions) => {
          if (requestId === suggestionRequestId.current) {
            setLocationSuggestions(suggestions);
          }
        })
        .catch((failure: unknown) => {
          if (requestId === suggestionRequestId.current) {
            setLocationSuggestions([]);
            setSuggestionError(
              failure instanceof Error
                ? failure.message
                : 'Could not load matching places. Try again.',
            );
          }
        })
        .finally(() => {
          if (requestId === suggestionRequestId.current) {
            setIsLoadingSuggestions(false);
          }
        });
    }, 550);

    return () => clearTimeout(timer);
  }, [apiRequest, locationCoordinates, locationSearch]);

  useEffect(() => {
    if (account?.phone) {
      setPaymentPhone(account.phone);
      setPhoneNumberInput(account.phone);
    }
  }, [account?.phone]);

  useEffect(() => {
    if (step !== paymentStep) return;
    let active = true;
    setPaymentStage('review');
    setPaymentAvailability(null);
    setServiceCategoryId(null);
    setBookingQuote(null);
    setQuoteError('');
    setIsQuoteLoading(true);
    void getBookingQuote(service, urgency === 'Emergency' ? 'SOS' : 'NORMAL')
      .then((quote) => {
        if (active) setBookingQuote(quote);
      })
      .catch((quoteFailure: unknown) => {
        if (active) {
          setQuoteError(
            quoteFailure instanceof Error
              ? quoteFailure.message
              : 'We could not load the current booking fee.',
          );
        }
      })
      .finally(() => {
        if (active) setIsQuoteLoading(false);
      });
    void loadPaymentProviders();
    return () => {
      active = false;
    };
  }, [getBookingQuote, loadPaymentProviders, paymentStep, service, step, urgency]);

  const addPhoto = async () => {
    setError('');
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      setError('Camera access is needed to add a photo.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.78 });
    if (!result.canceled && result.assets[0]?.uri) {
      setPhotoUri(result.assets[0].uri);
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  };

  /**
   * Coordinates are useless to a technician on the doorstep, so turn them into
   * a street address where the platform supports it. Reverse geocoding is not
   * available on web and can fail offline, in which case the coordinates stand
   * in and the customer can still type over them.
   */
  const describeCoordinates = async (latitude: number, longitude: number) => {
    const fallback = `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
    if (Platform.OS === 'web') return fallback;
    try {
      const [place] = await Location.reverseGeocodeAsync({ latitude, longitude });
      if (!place) return fallback;
      const parts = [
        [place.streetNumber, place.street].filter(Boolean).join(' '),
        place.district,
        place.city,
        place.region,
      ].filter((part): part is string => !!part && part.trim().length > 0);
      const unique = parts.filter((part, index) => parts.indexOf(part) === index);
      return unique.length > 0 ? unique.join(', ') : fallback;
    } catch {
      return fallback;
    }
  };

  const useCurrentLocation = async () => {
    setError('');
    setIsLocating(true);
    try {
      if (Platform.OS === 'web') {
        navigator.geolocation.getCurrentPosition(
          async (position) => {
            const coordinates = normalizeCoordinates({
              latitude: position.coords.latitude,
              longitude: position.coords.longitude,
            });
            setLocationCoordinates(coordinates);
            const address = await describeCoordinates(coordinates.latitude, coordinates.longitude);
            setLocationLabel(address);
            selectedSearchValue.current = address;
            setLocationSearch(address);
            setLocationSuggestions([]);
            setIsLocating(false);
          },
          () => {
            setError('Allow location access to use your current location.');
            setIsLocating(false);
          },
        );
        return;
      }
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        setError('Allow location access to use your current location.');
        setIsLocating(false);
        return;
      }
      const current = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const coordinates = normalizeCoordinates({
        latitude: current.coords.latitude,
        longitude: current.coords.longitude,
      });
      setLocationCoordinates(coordinates);
      const address = await describeCoordinates(coordinates.latitude, coordinates.longitude);
      setLocationLabel(address);
      selectedSearchValue.current = address;
      setLocationSearch(address);
      setLocationSuggestions([]);
    } catch {
      setError('We could not read your location. Try again.');
    } finally {
      setIsLocating(false);
    }
  };

  const chooseMapLocation = (coordinates: MapCoordinates) => {
    setLocationCoordinates(normalizeCoordinates(coordinates));
    selectedSearchValue.current = null;
    setLocationSearch('');
    setLocationSuggestions([]);
    if (!locationLabel.trim()) {
      setLocationLabel(`${coordinates.latitude.toFixed(5)}, ${coordinates.longitude.toFixed(5)}`);
    }
    setError('');
  };

  const chooseLocationSuggestion = (suggestion: LocationSuggestion) => {
    const coordinates = normalizeCoordinates(suggestion);
    selectedSearchValue.current = suggestion.displayName;
    setLocationCoordinates(coordinates);
    setLocationLabel(suggestion.displayName);
    setLocationSearch(suggestion.displayName);
    setLocationSuggestions([]);
    setSuggestionError('');
    setError('');
  };

  const chooseSavedLocation = (location: SavedLocation) => {
    setLocationLabel(location.address);
    selectedSearchValue.current = location.address;
    setLocationSearch(location.address);
    setLocationSuggestions([]);
    setLocationCoordinates(normalizeCoordinates({
      latitude: location.latitude,
      longitude: location.longitude,
    }));
    setError('');
  };

  const validateLocation = async (): Promise<MapCoordinates> => {
    const address = locationLabel.trim();
    if (address.length < 3) {
      throw new Error('Enter a service address with at least 3 characters.');
    }
    if (address.length > 255) {
      throw new Error('Keep the service address under 256 characters.');
    }

    let coordinates = locationCoordinates;
    if (!coordinates) {
      if (address.length > 200) {
        throw new Error('This address is too long to search on the map. Select an approximate pin or use your current location, then keep the full directions here.');
      }
      let geocoded: MapCoordinates;
      try {
        geocoded = await apiRequest<MapCoordinates>('/api/v1/jobs/geocode-location', {
          body: { location: address },
        });
      } catch (failure) {
        const reason = failure instanceof Error ? ` ${failure.message}` : '';
        throw new Error(`This address could not be located on the map.${reason} Select an approximate pin or use your current location, then keep the full directions here.`);
      }
      coordinates = normalizeCoordinates(geocoded);
      setLocationCoordinates(coordinates);
    }

    const catalog = await apiRequest<{ id: string; name: string }[]>(
      `/api/v1/catalog/services/search?name=${encodeURIComponent(service)}`,
      { method: 'GET' },
    );
    const serviceRecord = catalog.find(
      (item) => item.name.trim().toLowerCase() === service.trim().toLowerCase(),
    );
    if (!serviceRecord) throw new Error('This service is not available in the Fundi catalog.');

    const matches = await apiRequest<{ technicianId: string }[]>(
      `/api/v1/jobs/matching-technicians?serviceCategoryId=${encodeURIComponent(serviceRecord.id)}&latitude=${coordinates.latitude}&longitude=${coordinates.longitude}&includeOffline=true`,
      { method: 'GET' },
    );
    if (matches.length === 0) {
      throw new Error('Fundi cannot currently serve this location for the selected service. Choose another location or service.');
    }
    return coordinates;
  };

  const loadMatchingTechnicians = async (): Promise<boolean> => {
    if (!locationCoordinates) {
      setError('Confirm a service location before choosing a technician.');
      return false;
    }
    setIsMatchingTechnicians(true);
    setMatchingTechniciansError('');
    setSelectedTechnicianId(null);
    try {
      const catalog = await apiRequest<{ id: string; name: string }[]>(
        `/api/v1/catalog/services/search?name=${encodeURIComponent(service)}`,
        { method: 'GET' },
      );
      const serviceRecord = catalog.find(
        (item) => item.name.trim().toLowerCase() === service.trim().toLowerCase(),
      );
      if (!serviceRecord) throw new Error('This service is not available in the Fundi catalog.');
      setServiceCategoryId(serviceRecord.id);
      const matches = await apiRequest<MatchingTechnician[]>(
        `/api/v1/jobs/matching-technicians?serviceCategoryId=${encodeURIComponent(serviceRecord.id)}&latitude=${locationCoordinates.latitude}&longitude=${locationCoordinates.longitude}&includeOffline=true`,
        { method: 'GET' },
      );
      setMatchingTechnicians(matches);
      if (matches.length === 0) {
        setMatchingTechniciansError('No approved technician currently matches this service and location.');
        return false;
      }
      return true;
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'Could not load matching technicians.';
      setMatchingTechniciansError(message);
      setError(message);
      return false;
    } finally {
      setIsMatchingTechnicians(false);
    }
  };

  const continueToNextStep = async () => {
    setError('');
    if (step === 1) {
      const length = problem.trim().length;
      if (length < 10) {
        setError('Describe the problem in at least 10 characters.');
        return;
      }
      if (length > 5000) {
        setError('Keep the problem description under 5,001 characters.');
        return;
      }
    }
    if (step === 2) {
      setIsValidatingStep(true);
      try {
        await validateLocation();
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : 'This service location could not be verified.');
        setIsValidatingStep(false);
        return;
      }
      setIsValidatingStep(false);
    }
    if (step === 3 && !(['Emergency', 'Today', 'Schedule'] as string[]).includes(urgency)) {
      setError('Choose when you need the service.');
      return;
    }
    if (step === 3 && urgency === 'Schedule' && !scheduledFor) {
      setError('Choose a future date for your scheduled service.');
      return;
    }
    if (step === 3 && urgency !== 'Emergency') {
      const matchesLoaded = await loadMatchingTechnicians();
      if (!matchesLoaded) return;
    }
    if (step === 4 && !isSos && !selectedTechnicianId) {
      setError('Choose a technician to receive your request.');
      return;
    }
    if (step === 3 || (step === 4 && !isSos)) {
      setStep((value) => value + 1);
      return;
    }
    if (step < stepCount) setStep((value) => value + 1);
  };

  const retryQuote = async () => {
    setQuoteError('');
    setBookingQuote(null);
    setIsQuoteLoading(true);
    try {
      setBookingQuote(await getBookingQuote(service, urgency === 'Emergency' ? 'SOS' : 'NORMAL'));
    } catch (failure) {
      setQuoteError(failure instanceof Error ? failure.message : 'We could not load the current booking fee.');
    } finally {
      setIsQuoteLoading(false);
    }
  };

  const resolveServiceCategoryId = async () => {
    if (serviceCategoryId) return serviceCategoryId;
    const catalog = await apiRequest<{ id: string; name: string }[]>(
      `/api/v1/catalog/services/search?name=${encodeURIComponent(service)}`,
      { method: 'GET' },
    );
    const serviceRecord = catalog.find(
      (item) => item.name.trim().toLowerCase() === service.trim().toLowerCase(),
    );
    if (!serviceRecord) throw new Error('This service is not available in the Fundi catalog.');
    setServiceCategoryId(serviceRecord.id);
    return serviceRecord.id;
  };

  const submitJob = async (paymentId: string) => {
    setError('');
    if (problem.trim().length < 10 || problem.trim().length > 5000) {
      setError('Enter a problem description between 10 and 5,000 characters.');
      setStep(1);
      return;
    }
    if (locationLabel.trim().length < 3 || locationLabel.trim().length > 255 || !locationCoordinates) {
      setError('Confirm a service address and map location before submitting.');
      setStep(2);
      return;
    }
    const selectedMatch = matchingTechnicians.find(
      (technician) => technician.technicianId === selectedTechnicianId,
    );
    if (!isSos && !selectedMatch) {
      setError('Choose an approved technician to receive your request.');
      setStep(4);
      return;
    }
    setIsSubmitting(true);
    try {
      const jobId = await addRequest({
        service,
        problem: problem.trim(),
        urgency,
        locationLabel: locationLabel.trim(),
        photoUri,
        ...normalizeCoordinates(locationCoordinates),
        paymentId,
        requestType: isSos ? 'SOS' : 'NORMAL',
        technicianId: selectedMatch?.technicianId,
        availabilityStatus: selectedMatch?.availabilityStatus,
        companyId: null,
        scheduledFor: urgency === 'Schedule' ? scheduledFor ?? undefined : undefined,
      });
      const nextSaved = addSavedLocation(
        savedLocations,
        locationLabel,
        locationCoordinates,
      );
      setSavedLocations(nextSaved);
      void AsyncStorage.setItem(SAVED_LOCATIONS_KEY, JSON.stringify(nextSaved)).catch((failure: unknown) => {
        console.error('Could not save this service location on the device.', failure);
      });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      // Hand straight over to the job screen, which picks the stage to show.
      router.replace(`/job/${jobId}`);
    } catch (error) {
      if (
        error instanceof FundiApiError &&
        error.status === 409 &&
        typeof error.payload === 'object' &&
        error.payload !== null &&
        'existingJobId' in error.payload &&
        typeof error.payload.existingJobId === 'string'
      ) {
        router.replace(`/job/${error.payload.existingJobId}`);
        return;
      }
      setError(error instanceof Error ? error.message : 'Your request could not be sent. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const requestPhoneVerification = async () => {
    const phoneNumber = normalisePhone(phoneNumberInput);
    if (!phoneNumber) throw new Error('Enter a valid Rwandan mobile number.');
    const response = await apiRequest<{
      verificationId?: string;
      phoneNumber: string;
      deliveryMethod?: 'email' | 'sms' | 'development';
      emailAddress?: string;
      developmentOtp?: string;
      verified?: boolean;
    }>('/api/v1/jobs/phone-verification/request', {
      body: { phoneNumber },
    });
    if (response.verified) {
      setPhoneStatus({ phoneNumber: response.phoneNumber, verified: true, emailAddress: null });
      setPhoneNumberInput(response.phoneNumber);
      setPaymentStage('review');
      return;
    }
    if (!response.verificationId) {
      throw new Error('The phone verification request did not return a verification ID.');
    }
    setPhoneVerificationId(response.verificationId);
    setPhoneNumberInput(response.phoneNumber);
    setPhoneDeliveryMethod(response.deliveryMethod ?? 'sms');
    setDevelopmentOtp(response.developmentOtp ?? null);
    const emailAddress = response.emailAddress;
    if (emailAddress) {
      setPhoneStatus((current) =>
        current ? { ...current, emailAddress } : current,
      );
    }
    setPhoneOtp('');
  };

  const verifyJobPhone = async () => {
    if (!phoneVerificationId) throw new Error('Request a verification code first.');
    const otp = phoneOtp.replace(/\D/gu, '');
    if (!/^\d{6}$/u.test(otp)) throw new Error('Enter the 6-digit verification code.');
    const verified = await apiRequest<{ phoneNumber: string; verifiedAt: string }>(
      '/api/v1/jobs/phone-verification/verify',
      { body: { verificationId: phoneVerificationId, otp } },
    );
    await updateVerifiedPhone(verified.phoneNumber);
    setPhoneNumberInput(verified.phoneNumber);
    setPhoneStatus({
      phoneNumber: verified.phoneNumber,
      verified: true,
      emailAddress: null,
    });
    setPhoneVerificationId(null);
    setDevelopmentOtp(null);
    setPhoneOtp('');
    setPaymentStage('review');
  };

  const handlePaymentAction = async () => {
    setError('');
    setIsCheckingPayment(true);
    try {
      if (paymentStage === 'phone') {
        setIsPhoneVerificationPending(true);
        if (phoneVerificationId) await verifyJobPhone();
        else await requestPhoneVerification();
        return;
      }
      if (!bookingQuote) {
        await retryQuote();
        return;
      }
      if (paymentStage === 'review' || paymentStage === 'pending') {
        if (paymentStage === 'review' && !phoneStatus?.verified) {
          const status = await apiRequest<JobPhoneStatus>(
            '/api/v1/jobs/phone-verification/status',
            { method: 'GET' },
          );
          setPhoneStatus(status);
          if (!status.verified) {
            setPhoneNumberInput(status.phoneNumber ?? '');
            setPaymentStage('phone');
            return;
          }
        }
        const categoryId = await resolveServiceCategoryId();
        const requestType = urgency === 'Emergency' ? 'SOS' : 'NORMAL';
        const availability = await apiRequest<PaymentAvailability>(
          `/api/v1/payments/availability?serviceCategoryId=${encodeURIComponent(categoryId)}&requestType=${requestType}`,
          { method: 'GET' },
        );
        setPaymentAvailability(availability);
        if (availability.validPayment) {
          setPaymentStage('sending');
          await new Promise((resolve) => setTimeout(resolve, 350));
          await submitJob(availability.validPayment.id);
          return;
        }
        if (availability.latestClaim?.status === 'PENDING') {
          setPaymentStage('pending');
          return;
        }
        setPaymentStage('options');
        if (availability.latestClaim?.status === 'REJECTED') {
          setError(availability.latestClaim.reviewNote || 'Your previous payment claim was not approved. Review the instructions and submit a new claim.');
        } else if (availability.latestClaim?.status === 'APPROVED') {
          setError('Your claim was approved, but its booking payment is no longer available. Contact Fundi support.');
        }
        return;
      }

      const provider = activeProvider;
      if (!provider) {
        setError(paymentError || 'No payment methods are currently available. Please try again later.');
        return;
      }
      const phoneNumber = normalisePhone(paymentPhone);
      if (!phoneNumber) {
        setError('Enter a valid Rwandan mobile number used to make the payment.');
        return;
      }
      const phoneProvider = providerForPhone(paymentPhone);
      if (phoneProvider && phoneProvider !== provider.provider) {
        setError(`The phone number entered is not registered with ${provider.provider === 'MTN' ? 'MTN' : 'Airtel'}.`);
        return;
      }

      const categoryId = await resolveServiceCategoryId();
      const requestType = urgency === 'Emergency' ? 'SOS' : 'NORMAL';
      if (provider.mode === 'API') {
        const payment = await apiRequest<{ bookingPaymentId: string }>(
          '/api/v1/payments/initiate',
          {
            body: {
              provider: provider.provider,
              serviceCategoryId: categoryId,
              requestType,
              phoneNumber,
              idempotencyKey: createUuid(),
            },
          },
        );
        await submitJob(payment.bookingPaymentId);
        return;
      }

      if (!provider.paymentCode) {
        setError('This manual payment method is not fully configured. Choose another method or try again later.');
        return;
      }

      const claim = await apiRequest<PaymentAvailability['latestClaim']>(
        '/api/v1/payments/claims',
        {
          body: {
            serviceCategoryId: categoryId,
            requestType,
            amount: bookingQuote.customerTotal,
            paymentMethod: provider.provider,
            paymentNumber: phoneNumber,
          },
        },
      );
      if (!claim) throw new Error('The payment claim could not be confirmed by the server.');
      setPaymentAvailability((current) => ({
        validPayment: current?.validPayment ?? null,
        latestClaim: claim,
      }));
      setError('');
      setPaymentStage('pending');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Payment could not be completed. Please try again.');
    } finally {
      setIsPhoneVerificationPending(false);
      setIsCheckingPayment(false);
    }
  };

  const goBack = () => {
    if (isSubmitting || isCheckingPayment) return;
    setError('');
    if (step === paymentStep && paymentStage !== 'review') {
      setPaymentStage('review');
      return;
    }
    if (step > 1) {
      setStep((current) => current - 1);
      return;
    }
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/services');
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ gestureEnabled: step === 1 }} />
      <View style={[styles.topBar, { paddingTop: Platform.OS === 'web' ? 67 : insets.top + 8 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" testID="request-back-button" onPress={goBack} disabled={isSubmitting} style={styles.backButton}>
          <Feather name="arrow-left" size={21} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.stepText, { color: colors.mutedForeground }]}>Step {step} of {stepCount}</Text>
        <View style={styles.backButton} />
      </View>
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { backgroundColor: colors.primary, width: `${(step / stepCount) * 100}%` }]} />
      </View>
      <KeyboardAwareScrollViewCompat
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: Platform.OS === 'web' ? 34 : insets.bottom + 28 }}
        showsVerticalScrollIndicator={false}
      >
        {step === 1 && (
          <>
            <Text style={[styles.eyebrow, { color: colors.primary }]}>{service.toUpperCase()}</Text>
            <Text style={[styles.title, { color: colors.foreground }]}>Tell us what happened</Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>A few details help us find the right person for the job.</Text>
            <AppTextInput
              accessibilityLabel="Describe the problem"
              testID="problem-input"
              value={problem}
              onChangeText={setProblem}
              placeholder="Describe the problem..."
              placeholderTextColor={colors.mutedForeground}
              maxLength={5000}
              multiline
              textAlignVertical="top"
              style={[styles.problemInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
            />
            <Text style={[styles.characterCount, { color: colors.mutedForeground }]}>
              {problem.trim().length}/5000 · At least 10 characters
            </Text>
            <View style={styles.mediaRow}>
              <Pressable accessibilityRole="button" testID="add-photo-button" onPress={addPhoto} style={[styles.mediaButton, { borderColor: colors.border, backgroundColor: colors.card }]}>
                {photoUri ? <Image source={{ uri: photoUri }} style={styles.thumbnail} /> : <Ionicons name="camera-outline" size={21} color={colors.primary} />}
                <Text style={[styles.mediaText, { color: colors.foreground }]}>{photoUri ? 'Photo added' : 'Add photo'}</Text>
              </Pressable>
              <View style={[styles.mediaButton, { borderColor: colors.border, backgroundColor: colors.muted }]}>
                <Ionicons name="videocam-outline" size={21} color={colors.mutedForeground} />
                <Text style={[styles.mediaText, { color: colors.mutedForeground }]}>Add video</Text>
              </View>
            </View>
          </>
        )}
        {step === 2 && (
          <>
            <Text style={[styles.eyebrow, { color: colors.primary }]}>SERVICE LOCATION</Text>
            <Text style={[styles.title, { color: colors.foreground }]}>Where is the service needed?</Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Search for a place, use your current location, or choose a pin. You can enter directions that do not appear on the map.</Text>
            <View style={[styles.locationSearchCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Ionicons name="search-outline" size={20} color={colors.primary} />
              <AppTextInput
                accessibilityLabel="Search map locations"
                testID="location-search-input"
                value={locationSearch}
                onChangeText={(value) => {
                  selectedSearchValue.current = null;
                  setLocationSearch(value);
                  setLocationSuggestions([]);
                  setError('');
                }}
                returnKeyType="search"
                maxLength={200}
                placeholder="Search a place or address"
                placeholderTextColor={colors.mutedForeground}
                style={[styles.locationSearchInput, { color: colors.foreground }]}
              />
              {isLoadingSuggestions ? <ActivityIndicator size="small" color={colors.primary} /> : null}
            </View>
            {isLoadingSuggestions ? (
              <View style={styles.suggestionStatus}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={[styles.suggestionStatusText, { color: colors.mutedForeground }]}>
                  Finding places…
                </Text>
              </View>
            ) : null}
            {locationSuggestions.length > 0 ? (
              <View style={[styles.suggestionsCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                {locationSuggestions.map((suggestion, index) => (
                  <Pressable
                    key={`${suggestion.latitude}-${suggestion.longitude}-${suggestion.displayName}`}
                    accessibilityRole="button"
                    testID={`location-suggestion-${index}`}
                    onPress={() => chooseLocationSuggestion(suggestion)}
                    style={[
                      styles.suggestionRow,
                      index < locationSuggestions.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.border },
                    ]}
                  >
                    <Ionicons name="location-outline" size={18} color={colors.primary} />
                    <Text style={[styles.suggestionText, { color: colors.foreground }]}>
                      {suggestion.displayName}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : suggestionError ? (
              <Text style={[styles.suggestionStatusText, { color: colors.destructive }]}>{suggestionError}</Text>
            ) : locationSearch.trim().length >= 3 && !isLoadingSuggestions ? (
              <Text style={[styles.suggestionStatusText, { color: colors.mutedForeground }]}>
                No matching places found. You can still enter directions below.
              </Text>
            ) : null}
            <Text style={[styles.attribution, { color: colors.mutedForeground }]}>
              © OpenStreetMap contributors · Search by Photon
            </Text>
            {savedLocations.length > 0 ? (
              <View style={styles.savedLocations}>
                <Text style={[styles.savedTitle, { color: colors.foreground }]}>Recent locations</Text>
                <View style={styles.savedLocationList}>
                  {savedLocations.map((location, index) => (
                    <Pressable
                      key={`${location.address}-${index}`}
                      accessibilityRole="button"
                      testID={`saved-location-${index}`}
                      onPress={() => chooseSavedLocation(location)}
                      style={[
                        styles.savedLocation,
                        {
                          backgroundColor: locationLabel === location.address ? colors.secondary : colors.card,
                          borderColor: locationLabel === location.address ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      <Ionicons name="time-outline" size={15} color={colors.primary} />
                      <Text style={[styles.savedLocationText, { color: colors.foreground }]} numberOfLines={1}>
                        {location.address}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}
            <View style={[styles.mapFrame, { borderColor: colors.border }]}>
              {Platform.OS === 'web' ? (
                <View style={[styles.webMapFallback, { backgroundColor: colors.secondary }]}>
                  <Ionicons name="map-outline" size={26} color={colors.primary} />
                  <Text style={[styles.mapFallbackText, { color: colors.foreground }]}>
                    Use your current location or enter an address below.
                  </Text>
                </View>
              ) : (
                <LocationPickerMap value={locationCoordinates} onChange={chooseMapLocation} />
              )}
            </View>
            <Text style={[styles.mapHint, { color: colors.mutedForeground }]}>
              {locationCoordinates
                ? `Map area selected · ${locationCoordinates.latitude.toFixed(5)}, ${locationCoordinates.longitude.toFixed(5)}. Type any extra directions below.`
                : 'Tap the map to choose an approximate service area, even if your written directions cannot be found.'}
            </Text>
            <View style={[styles.addressCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Ionicons name="location-outline" size={22} color={colors.primary} />
              <AppTextInput
                accessibilityLabel="Service address"
                testID="address-input"
                value={locationLabel}
                onChangeText={(value) => {
                  setLocationLabel(value);
                  setError('');
                }}
                maxLength={255}
                placeholder="Type the service address"
                placeholderTextColor={colors.mutedForeground}
                style={[styles.addressText, { color: colors.foreground }]}
              />
              <Pressable accessibilityRole="button" testID="use-current-location-button" onPress={useCurrentLocation}>
                {isLocating ? <ActivityIndicator size="small" color={colors.primary} /> : <Text style={[styles.useText, { color: colors.primary }]}>Use current</Text>}
              </Pressable>
            </View>
          </>
        )}
        {step === 3 && (
          <>
            <Text style={[styles.eyebrow, { color: colors.primary }]}>TIMING</Text>
            <Text style={[styles.title, { color: colors.foreground }]}>How urgent is it?</Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Choose when you would like a qualified technician to arrive.</Text>
            {(['Emergency', 'Today', 'Schedule'] as Urgency[]).map((option) => (
              <Pressable
                key={option}
                accessibilityRole="radio"
                accessibilityState={{ selected: urgency === option }}
                testID={`urgency-${option}`}
                onPress={() => setUrgency(option)}
                style={[styles.urgencyCard, { backgroundColor: colors.card, borderColor: urgency === option ? colors.primary : colors.border }]}
              >
                <View style={[styles.radio, { borderColor: urgency === option ? colors.primary : colors.input }]}>
                  {urgency === option && <View style={[styles.radioFill, { backgroundColor: colors.primary }]} />}
                </View>
                <View style={styles.urgencyCopy}>
                  <Text style={[styles.urgencyTitle, { color: colors.foreground }]}>{option}</Text>
                  <Text style={[styles.urgencyText, { color: colors.mutedForeground }]}>{option === 'Emergency' ? 'Need someone immediately' : option === 'Today' ? 'As soon as possible today' : 'Choose a preferred time'}</Text>
                </View>
                <Ionicons name={option === 'Emergency' ? 'flash-outline' : option === 'Today' ? 'sunny-outline' : 'calendar-outline'} size={22} color={urgency === option ? colors.primary : colors.mutedForeground} />
              </Pressable>
            ))}
            {urgency === 'Schedule' ? (
              <View style={[styles.calendarCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={styles.calendarHeader}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Previous month"
                    disabled={
                      calendarMonth.getFullYear() === today.getFullYear() &&
                      calendarMonth.getMonth() === today.getMonth()
                    }
                    onPress={() => setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1))}
                    style={styles.calendarNavButton}
                  >
                    <Ionicons name="chevron-back" size={18} color={colors.primary} />
                  </Pressable>
                  <Text style={[styles.calendarMonth, { color: colors.foreground }]}>
                    {calendarMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Next month"
                    onPress={() => setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1))}
                    style={styles.calendarNavButton}
                  >
                    <Ionicons name="chevron-forward" size={18} color={colors.primary} />
                  </Pressable>
                </View>
                <View style={styles.calendarGrid}>
                  {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
                    <Text key={day} style={[styles.calendarWeekday, { color: colors.mutedForeground }]}>{day}</Text>
                  ))}
                  {calendarCells.map((date, index) => {
                    if (!date) return <View key={`empty-${index}`} style={styles.calendarCell} />;
                    const key = dateKey(date);
                    const isPast = date < today;
                    const isSelected = scheduledFor === key;
                    return (
                      <Pressable
                        key={key}
                        accessibilityRole="button"
                        accessibilityState={{ disabled: isPast, selected: isSelected }}
                        testID={`schedule-date-${key}`}
                        disabled={isPast}
                        onPress={() => {
                          setScheduledFor(key);
                          setError('');
                        }}
                        style={[
                          styles.calendarCell,
                          styles.calendarDate,
                          {
                            backgroundColor: isSelected ? colors.primary : 'transparent',
                            opacity: isPast ? 0.35 : 1,
                          },
                        ]}
                      >
                        <Text style={[styles.calendarDateText, { color: isSelected ? colors.primaryForeground : colors.foreground }]}>
                          {date.getDate()}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                <Text style={[styles.paymentDescription, { color: colors.mutedForeground }]}>
                  {scheduledFor
                    ? `Service date: ${new Date(`${scheduledFor}T00:00:00`).toLocaleDateString()}`
                    : 'Select a service date. Past dates are unavailable.'}
                </Text>
              </View>
            ) : null}
          </>
        )}
        {step === 4 && !isSos && (
          <>
            <Text style={[styles.eyebrow, { color: colors.primary }]}>CHOOSE A TECHNICIAN</Text>
            <Text style={[styles.title, { color: colors.foreground }]}>Who should receive your request?</Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
              Select an approved technician for this service within 50 km. Online technicians receive a quick offer; offline technicians get up to two hours to respond.
            </Text>
            {isMatchingTechnicians ? (
              <View style={styles.paymentLoading}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={[styles.paymentDescription, { color: colors.mutedForeground }]}>Finding approved matches…</Text>
              </View>
            ) : matchingTechnicians.length > 0 ? (
              <View style={styles.providerList}>
                {matchingTechnicians.map((technician) => {
                  const selected = selectedTechnicianId === technician.technicianId;
                  return (
                    <Pressable
                      key={technician.technicianId}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      testID={`matching-technician-${technician.technicianId}`}
                      onPress={() => {
                        setSelectedTechnicianId(technician.technicianId);
                        setError('');
                      }}
                      style={[
                        styles.technicianMatchCard,
                        {
                          backgroundColor: selected ? colors.secondary : colors.card,
                          borderColor: selected ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      <View style={styles.providerCopy}>
                        <Text style={[styles.providerName, { color: colors.foreground }]}>
                          {technician.fullName}
                        </Text>
                        <Text style={[styles.paymentDescription, { color: colors.mutedForeground }]}>
                          {technician.availabilityStatus === 'ONLINE' ? 'Online · quick response' : 'Offline · up to 2 hours to respond'}
                          {technician.distanceMeters !== null ? ` · ${(technician.distanceMeters / 1000).toFixed(1)} km away` : ''}
                        </Text>
                        <Text style={[styles.paymentDescription, { color: colors.mutedForeground }]}>
                          {technician.yearsOfExperience} years experience
                          {technician.publicLocationLabel ? ` · ${technician.publicLocationLabel}` : ''}
                        </Text>
                      </View>
                      <Ionicons
                        name={selected ? 'checkmark-circle' : 'ellipse-outline'}
                        size={20}
                        color={selected ? colors.primary : colors.mutedForeground}
                      />
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <View style={[styles.paymentNotice, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.paymentDescription, { color: colors.destructive }]}>
                  {matchingTechniciansError || 'No matches were found for this location.'}
                </Text>
                <Pressable accessibilityRole="button" onPress={() => void loadMatchingTechnicians()}>
                  <Text style={[styles.paymentRetry, { color: colors.primary }]}>Search again</Text>
                </Pressable>
              </View>
            )}
            {urgency === 'Schedule' && scheduledFor ? (
              <Text style={[styles.paymentDescription, { color: colors.mutedForeground, marginTop: 12 }]}>
                Scheduled for {new Date(`${scheduledFor}T00:00:00`).toLocaleDateString()}
              </Text>
            ) : null}
          </>
        )}
        {step === paymentStep && (
          <>
            <Text style={[styles.eyebrow, { color: colors.primary }]}>ALMOST THERE</Text>
            <Text style={[styles.title, { color: colors.foreground }]}>Review your request</Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Make sure everything looks right before we start matching.</Text>
            <View style={[styles.reviewCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <ReviewRow label="Service" value={service} colors={colors} />
              <ReviewRow label="Problem" value={problem} colors={colors} />
              <ReviewRow label="Location" value={locationLabel} colors={colors} />
              <ReviewRow label="Urgency" value={urgency} colors={colors} />
              {urgency === 'Schedule' && scheduledFor ? (
                <ReviewRow label="Date" value={new Date(`${scheduledFor}T00:00:00`).toLocaleDateString()} colors={colors} />
              ) : null}
              {!isSos && selectedTechnicianId ? (
                <ReviewRow
                  label="Technician"
                  value={
                    matchingTechnicians.find((item) => item.technicianId === selectedTechnicianId)?.fullName
                    ?? 'Selected technician'
                  }
                  colors={colors}
                />
              ) : null}
              <ReviewRow
                label="Booking fee"
                value={isQuoteLoading ? 'Loading…' : bookingQuote ? formatMoney(bookingQuote.customerTotal) : 'Unavailable'}
                colors={colors}
                last
              />
            </View>
            {paymentStage === 'review' ? (
              <>
                <View style={[styles.trustNote, { backgroundColor: colors.secondary }]}>
                  <Ionicons name="shield-checkmark-outline" size={19} color={colors.primary} />
                  <Text style={[styles.trustText, { color: colors.foreground }]}>
                    We’ll first check for an existing valid payment for this service.
                  </Text>
                </View>
                {!!quoteError && (
                  <View style={[styles.paymentNotice, { backgroundColor: colors.card, borderColor: colors.border }]}>
                    <Text style={[styles.paymentDescription, { color: colors.destructive }]}>{quoteError}</Text>
                    <Pressable accessibilityRole="button" onPress={() => void retryQuote()}>
                      <Text style={[styles.paymentRetry, { color: colors.primary }]}>Retry booking fee</Text>
                    </Pressable>
                  </View>
                )}
              </>
            ) : paymentStage === 'phone' ? (
              <>
                <Text style={[styles.paymentHeading, { color: colors.foreground }]}>Verify your phone number</Text>
                <View style={[styles.paymentNotice, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <Text style={[styles.paymentDescription, { color: colors.mutedForeground }]}>
                    Phone verification is required before we send this job request. Your verified number will be saved to your account for future requests.
                  </Text>
                  {!phoneVerificationId ? (
                    <Text style={[styles.paymentDescription, { color: colors.foreground }]}>
                      Request a code to continue. During development it appears here; otherwise it uses your configured delivery method.
                    </Text>
                  ) : null}
                </View>
                {isPhoneVerificationPending ? (
                  <View style={styles.paymentLoading}>
                    <ActivityIndicator size="small" color={colors.primary} />
                    <Text style={[styles.paymentDescription, { color: colors.mutedForeground }]}>
                      {phoneVerificationId ? 'Verifying your number…' : 'Requesting a verification code…'}
                    </Text>
                  </View>
                ) : null}
                <Text style={[styles.paymentPhoneLabel, { color: colors.foreground }]}>Phone number to verify</Text>
                <AppTextInput
                  accessibilityLabel="Phone number to verify"
                  testID="job-verification-phone-input"
                  value={phoneNumberInput}
                  onChangeText={(value) => {
                    setPhoneNumberInput(value);
                    setPhoneVerificationId(null);
                    setDevelopmentOtp(null);
                    setPhoneOtp('');
                  }}
                  keyboardType="phone-pad"
                  placeholder="+250 78 000 0000"
                  placeholderTextColor={colors.mutedForeground}
                  style={[styles.paymentPhoneInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
                />
                {phoneVerificationId ? (
                  <>
                    {phoneDeliveryMethod === 'development' && developmentOtp ? (
                      <View style={[styles.paymentNotice, { backgroundColor: colors.secondary, borderColor: colors.border, marginTop: 10 }]}>
                        <Text style={[styles.paymentDescription, { color: colors.foreground }]}>
                          Development verification code: {developmentOtp}
                        </Text>
                      </View>
                    ) : (
                      <Text style={[styles.paymentDescription, { color: colors.mutedForeground, marginTop: 8 }]}>
                        {phoneDeliveryMethod === 'email' && phoneStatus?.emailAddress
                          ? `Enter the 6-digit code sent to ${phoneStatus.emailAddress}.`
                          : 'Enter the 6-digit code sent to your phone.'}
                      </Text>
                    )}
                    <AppTextInput
                      accessibilityLabel="Phone verification code"
                      testID="job-verification-otp-input"
                      value={phoneOtp}
                      onChangeText={(value) => setPhoneOtp(value.replace(/\D/gu, '').slice(0, 6))}
                      keyboardType="number-pad"
                      maxLength={6}
                      placeholder="6-digit code"
                      placeholderTextColor={colors.mutedForeground}
                      style={[styles.paymentPhoneInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground, marginTop: 10 }]}
                    />
                  </>
                ) : null}
              </>
            ) : paymentStage === 'pending' ? (
              <>
                <Text style={[styles.paymentHeading, { color: colors.foreground }]}>Payment confirmation</Text>
                <View style={[styles.paymentNotice, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <View style={styles.paymentStatusHeading}>
                    <ActivityIndicator size="small" color={colors.primary} />
                    <Text style={[styles.providerName, { color: colors.foreground }]}>
                      {paymentAvailability?.latestClaim?.status === 'PENDING'
                        ? 'Status: Waiting for admin approval'
                        : 'Checking the latest payment status…'}
                    </Text>
                  </View>
                  <Text style={[styles.paymentDescription, { color: colors.mutedForeground }]}>
                    Your job request will be sent automatically when the payment is approved. Tap “Check payment approval” to refresh the claim status.
                  </Text>
                  {paymentAvailability?.latestClaim?.reviewNote ? (
                    <Text style={[styles.paymentDescription, { color: colors.destructive }]}>
                      {paymentAvailability.latestClaim.reviewNote}
                    </Text>
                  ) : null}
                </View>
              </>
            ) : paymentStage === 'sending' ? (
              <>
                <Text style={[styles.paymentHeading, { color: colors.foreground }]}>Payment approved</Text>
                <View style={[styles.paymentNotice, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <View style={styles.paymentStatusHeading}>
                    <ActivityIndicator size="small" color={colors.primary} />
                    <Text style={[styles.providerName, { color: colors.foreground }]}>Approved · Sending your request</Text>
                  </View>
                  <Text style={[styles.paymentDescription, { color: colors.mutedForeground }]}>
                    We’re sending the request to your selected {isSos ? 'automatic SOS dispatch queue' : 'technician'} now.
                  </Text>
                </View>
              </>
            ) : (
              <>
                {paymentAvailability?.latestClaim?.status === 'REJECTED' ? (
                  <View style={[styles.paymentNotice, { backgroundColor: colors.card, borderColor: colors.destructive, marginBottom: 12 }]}>
                    <Text style={[styles.providerName, { color: colors.destructive }]}>Status: Payment claim rejected</Text>
                    <Text style={[styles.paymentDescription, { color: colors.foreground }]}>
                      {paymentAvailability.latestClaim.reviewNote || 'The payment could not be verified. Check the payment details and submit a new claim.'}
                    </Text>
                  </View>
                ) : null}
                <Text style={[styles.paymentHeading, { color: colors.foreground }]}>Choose a payment method</Text>
                {isPaymentLoading ? (
                  <View style={styles.paymentLoading}>
                    <ActivityIndicator size="small" color={colors.primary} />
                    <Text style={[styles.paymentDescription, { color: colors.mutedForeground }]}>
                      Loading available methods…
                    </Text>
                  </View>
                ) : paymentError ? (
                  <View style={[styles.paymentNotice, { backgroundColor: colors.card, borderColor: colors.border }]}>
                    <Text style={[styles.paymentDescription, { color: colors.destructive }]}>{paymentError}</Text>
                    <Pressable
                      accessibilityRole="button"
                      testID="payment-methods-retry"
                      onPress={() => void loadPaymentProviders()}
                    >
                      <Text style={[styles.paymentRetry, { color: colors.primary }]}>Try again</Text>
                    </Pressable>
                  </View>
                ) : enabledProviders.length === 0 ? (
                  <View style={[styles.paymentNotice, { backgroundColor: colors.card, borderColor: colors.border }]}>
                    <Text style={[styles.paymentDescription, { color: colors.mutedForeground }]}>
                      No payment methods are currently enabled. Please try again later.
                    </Text>
                  </View>
                ) : (
                  <>
                    <View style={styles.providerList}>
                      {enabledProviders.map((provider) => {
                        const selected = selectedProvider === provider.provider;
                        return (
                          <Pressable
                            key={provider.provider}
                            accessibilityRole="radio"
                            accessibilityState={{ selected }}
                            testID={`payment-provider-${provider.provider.toLowerCase()}`}
                            onPress={() => setSelectedProvider(provider.provider)}
                            style={[
                              styles.providerCard,
                              {
                                backgroundColor: selected ? colors.secondary : colors.card,
                                borderColor: selected ? colors.primary : colors.border,
                              },
                            ]}
                          >
                            <View style={[styles.providerIcon, { backgroundColor: colors.background }]}>
                              <Ionicons name="phone-portrait-outline" size={19} color={colors.primary} />
                            </View>
                            <View style={styles.providerCopy}>
                              <Text style={[styles.providerName, { color: colors.foreground }]}>
                                {provider.provider === 'MTN' ? 'MTN Mobile Money' : 'Airtel Money'}
                              </Text>
                              <Text style={[styles.paymentDescription, { color: colors.mutedForeground }]}>
                                {provider.mode === 'API' ? 'Secure checkout' : 'Manual payment'}
                              </Text>
                            </View>
                            <Ionicons
                              name={selected ? 'checkmark-circle' : 'ellipse-outline'}
                              size={20}
                              color={selected ? colors.primary : colors.mutedForeground}
                            />
                          </Pressable>
                        );
                      })}
                    </View>
                    {activeProvider?.mode === 'MANUAL' ? (
                      <View style={[styles.manualPaymentCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                        <Text style={[styles.paymentPhoneLabel, { color: colors.foreground }]}>
                          Pay {formatMoney(bookingQuote?.customerTotal ?? 0)} using this code
                        </Text>
                        <Text selectable style={[styles.paymentCode, { color: colors.primary }]}>
                          {activeProvider.paymentCode || 'Payment code not configured'}
                        </Text>
                        {activeProvider.instructions ? (
                          <Text style={[styles.paymentDescription, { color: colors.mutedForeground }]}>
                            {activeProvider.instructions}
                          </Text>
                        ) : null}
                        {activeProvider.paymentCode ? (
                          <Pressable
                            accessibilityRole="button"
                            testID="dial-to-pay-button"
                            onPress={() => {
                              const dialCode = activeProvider.paymentCode?.replace(/#/gu, '%23');
                              if (dialCode) {
                                void Linking.openURL(`tel:${dialCode}`).catch((failure: unknown) => {
                                  setError(failure instanceof Error ? failure.message : 'Could not open the phone dialer.');
                                });
                              }
                            }}
                            style={[styles.dialButton, { borderColor: colors.primary }]}
                          >
                            <Text style={[styles.paymentRetry, { color: colors.primary }]}>Dial to pay</Text>
                          </Pressable>
                        ) : null}
                      </View>
                    ) : null}
                    <Text style={[styles.paymentPhoneLabel, { color: colors.foreground }]}>Phone number used to pay</Text>
                    <AppTextInput
                      accessibilityLabel="Phone number used to pay"
                      testID="payment-phone-input"
                      value={paymentPhone}
                      onChangeText={(value) => {
                        setPaymentPhone(value);
                        const phoneProvider = providerForPhone(value);
                        if (phoneProvider && enabledProviders.some((item) => item.provider === phoneProvider)) {
                          setSelectedProvider(phoneProvider);
                        }
                      }}
                      keyboardType="phone-pad"
                      placeholder="+250 78 000 0000"
                      placeholderTextColor={colors.mutedForeground}
                      style={[styles.paymentPhoneInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
                    />
                  </>
                )}
              </>
            )}
          </>
        )}
        {!!error && <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text>}
        <View style={styles.footerActions}>
          {step > 1 && <Pressable accessibilityRole="button" testID="request-previous-button" onPress={goBack} disabled={isSubmitting || isCheckingPayment || isMatchingTechnicians} style={[styles.secondaryButton, { borderColor: colors.border }]}><Text style={[styles.secondaryText, { color: colors.foreground }]}>Back</Text></Pressable>}
          <Pressable
            accessibilityRole="button"
            testID={step === paymentStep ? 'submit-request-button' : 'request-continue-button'}
            onPress={() => (step === paymentStep ? void handlePaymentAction() : void continueToNextStep())}
            disabled={isSubmitting || isCheckingPayment || isValidatingStep || isMatchingTechnicians || (step === paymentStep && isQuoteLoading)}
            style={[styles.primaryButton, { backgroundColor: colors.primary, flex: step > 1 ? 1 : undefined, opacity: isValidatingStep || isCheckingPayment || isMatchingTechnicians ? 0.75 : 1 }]}
          >
            {isSubmitting || isCheckingPayment || isValidatingStep || isMatchingTechnicians || (step === paymentStep && isQuoteLoading) ? <ActivityIndicator color={colors.primaryForeground} /> : <Text style={[styles.primaryText, { color: colors.primaryForeground }]}>{step === paymentStep ? paymentStage === 'phone' ? phoneVerificationId ? 'Verify phone' : 'Send verification code' : paymentStage === 'pending' ? 'Check payment approval' : paymentStage === 'options' && activeProvider?.mode === 'MANUAL' ? 'I have paid' : paymentStage === 'sending' ? 'Sending request' : !bookingQuote ? quoteError ? 'Retry booking fee' : 'Loading booking fee' : 'Pay & find technician' : step === 4 && !isSos ? selectedTechnicianId ? 'Continue' : 'Choose a technician' : urgency === 'Schedule' && step === 3 && !scheduledFor ? 'Choose a date' : 'Continue'}</Text>}
            {!isSubmitting && !isCheckingPayment && !isQuoteLoading && !isMatchingTechnicians && <Ionicons name="arrow-forward" size={18} color={colors.primaryForeground} />}
          </Pressable>
        </View>
      </KeyboardAwareScrollViewCompat>
    </View>
  );
}

function ReviewRow({ label, value, colors, last = false }: { label: string; value: string; colors: ReturnType<typeof useColors>; last?: boolean }) {
  return (
    <View style={[styles.reviewRow, !last && { borderBottomWidth: 1, borderBottomColor: colors.border }]}>
      <Text style={[styles.reviewLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <Text style={[styles.reviewValue, { color: colors.foreground }]} numberOfLines={2}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: { paddingHorizontal: 20, minHeight: 59, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  progressTrack: { height: 3, backgroundColor: '#e5e7eb' },
  progressFill: { height: 3 },
  eyebrow: { fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 1.4, marginTop: 27, marginBottom: 7 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 29, letterSpacing: -0.8 },
  subtitle: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 21, marginTop: 9, maxWidth: 345 },
  problemInput: { minHeight: 155, borderWidth: 1, borderRadius: 15, padding: 14, fontFamily: 'Inter_400Regular', fontSize: 14, marginTop: 22 },
  characterCount: { fontFamily: 'Inter_400Regular', fontSize: 11, textAlign: 'right', marginTop: 6 },
  mediaRow: { flexDirection: 'row', gap: 10, marginTop: 13 },
  mediaButton: { flex: 1, height: 56, borderWidth: 1, borderRadius: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  mediaText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  thumbnail: { width: 34, height: 34, borderRadius: 8 },
  locationSearchCard: { minHeight: 53, borderWidth: 1, borderRadius: 14, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 11, marginTop: 17 },
  locationSearchInput: { flex: 1, minHeight: 48, fontFamily: 'Inter_400Regular', fontSize: 12 },
  suggestionStatus: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 },
  suggestionStatusText: { fontFamily: 'Inter_400Regular', fontSize: 11, lineHeight: 16, paddingHorizontal: 5, paddingVertical: 6 },
  suggestionsCard: { borderWidth: 1, borderRadius: 13, marginTop: 6, overflow: 'hidden' },
  suggestionRow: { minHeight: 48, paddingHorizontal: 12, paddingVertical: 9, flexDirection: 'row', alignItems: 'center', gap: 10 },
  suggestionText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 12, lineHeight: 17 },
  attribution: { fontFamily: 'Inter_400Regular', fontSize: 9, textAlign: 'right', marginTop: 4 },
  savedLocations: { marginTop: 18 },
  savedTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 12, marginBottom: 8 },
  savedLocationList: { gap: 7 },
  savedLocation: { minHeight: 39, borderWidth: 1, borderRadius: 11, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 8 },
  savedLocationText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 11 },
  mapFrame: { height: 230, borderRadius: 16, borderWidth: 1, overflow: 'hidden', marginTop: 18 },
  webMapFallback: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20, gap: 9 },
  mapFallbackText: { fontFamily: 'Inter_500Medium', fontSize: 12, textAlign: 'center', lineHeight: 17 },
  mapHint: { fontFamily: 'Inter_400Regular', fontSize: 10, marginTop: 7 },
  addressCard: { minHeight: 62, borderWidth: 1, borderRadius: 14, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 13, marginTop: 13 },
  addressText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 12, lineHeight: 17 },
  useText: { fontFamily: 'Inter_700Bold', fontSize: 11 },
  urgencyCard: { minHeight: 80, borderWidth: 1.5, borderRadius: 15, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 11, marginTop: 12 },
  calendarCard: { borderWidth: 1, borderRadius: 15, padding: 12, marginTop: 12 },
  calendarHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  calendarNavButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  calendarMonth: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  calendarGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calendarWeekday: { width: '14.2857%', textAlign: 'center', fontFamily: 'Inter_500Medium', fontSize: 10, paddingVertical: 8 },
  calendarCell: { width: '14.2857%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center' },
  calendarDate: { borderRadius: 20 },
  calendarDateText: { fontFamily: 'Inter_500Medium', fontSize: 12 },
  technicianMatchCard: { minHeight: 66, borderWidth: 1, borderRadius: 13, paddingHorizontal: 12, paddingVertical: 10, marginTop: 9, flexDirection: 'row', alignItems: 'center', gap: 10 },
  radio: { width: 21, height: 21, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioFill: { width: 11, height: 11, borderRadius: 6 },
  urgencyCopy: { flex: 1 },
  urgencyTitle: { fontFamily: 'Inter_700Bold', fontSize: 14 },
  urgencyText: { fontFamily: 'Inter_400Regular', fontSize: 11, marginTop: 5 },
  reviewCard: { borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, marginTop: 22 },
  reviewRow: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 16 },
  reviewLabel: { width: 72, fontFamily: 'Inter_500Medium', fontSize: 11 },
  reviewValue: { flex: 1, fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  paymentHeading: { fontFamily: 'Inter_700Bold', fontSize: 14, marginTop: 19, marginBottom: 9 },
  paymentLoading: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 9 },
  paymentNotice: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 8 },
  paymentStatusHeading: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  paymentDescription: { fontFamily: 'Inter_400Regular', fontSize: 11, lineHeight: 16 },
  paymentRetry: { fontFamily: 'Inter_700Bold', fontSize: 12 },
  providerList: { gap: 8 },
  providerCard: { minHeight: 64, borderWidth: 1.5, borderRadius: 13, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 10 },
  providerIcon: { width: 37, height: 37, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  providerCopy: { flex: 1, gap: 3 },
  providerName: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  paymentPhoneLabel: { fontFamily: 'Inter_600SemiBold', fontSize: 12, marginTop: 13, marginBottom: 7 },
  paymentPhoneInput: { minHeight: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, fontFamily: 'Inter_500Medium', fontSize: 14 },
  manualPaymentCard: { borderWidth: 1, borderRadius: 13, padding: 14, marginTop: 12, gap: 8 },
  paymentCode: { fontFamily: 'Inter_700Bold', fontSize: 20, letterSpacing: 0.4 },
  dialButton: { alignSelf: 'flex-start', borderWidth: 1, borderRadius: 20, paddingHorizontal: 15, paddingVertical: 9, marginTop: 3 },
  trustNote: { borderRadius: 13, padding: 13, flexDirection: 'row', gap: 9, alignItems: 'center', marginTop: 13 },
  trustText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 11, lineHeight: 16 },
  error: { fontFamily: 'Inter_500Medium', fontSize: 12, lineHeight: 17, marginTop: 15 },
  footerActions: { flexDirection: 'row', gap: 10, marginTop: 26, marginBottom: 16 },
  primaryButton: { minHeight: 54, borderRadius: 27, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, paddingHorizontal: 18 },
  primaryText: { fontFamily: 'Inter_700Bold', fontSize: 14 },
  secondaryButton: { minHeight: 54, minWidth: 82, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 17 },
  secondaryText: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
});