import { Contact, requestPermissionsAsync } from 'expo-contacts';
import { Platform } from 'react-native';
import { tr } from '@/i18n';
import type { ChatContactPayload } from '@/lib/chat-rooms-api';

/** The most numbers one shared contact can carry; the API checks it too. */
const MAX_NUMBERS = 5;

/**
 * Lets the person choose one contact from the phone's own list. Returns null
 * when they cancel; throws a message for them when it cannot be shared.
 */
export async function pickContact(): Promise<ChatContactPayload | null> {
  if (Platform.OS === 'web') throw new Error(tr().chat.contactsOnPhoneOnly);
  const permission = await requestPermissionsAsync();
  if (!permission.granted) throw new Error(tr().chat.allowContacts);
  const contact = await Contact.presentPicker();
  if (!contact) return null;
  const [name, phones] = await Promise.all([contact.getFullName(), contact.getPhones()]);
  const numbers = phones
    // Some address books keep a note next to the number ("0788… ext 4").
    .map((phone) => (phone.number ?? '').replace(/[^\d\s+().-]/g, '').trim())
    .filter((number) => number.replace(/\D/g, '').length >= 3);
  const phoneNumbers = [...new Set(numbers)].slice(0, MAX_NUMBERS);
  if (!phoneNumbers.length) throw new Error(tr().chat.contactWithoutNumber);
  return { name: name?.trim().slice(0, 120) || phoneNumbers[0], phoneNumbers };
}
