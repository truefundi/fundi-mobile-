import { Feather } from '@expo/vector-icons';
import React, { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { inferUploadMimeType, MAX_UPLOAD_SIZE_BYTES, MAX_UPLOAD_SIZE_LABEL } from '@/constants/uploads';
import type { WorkProfile } from '@/constants/work';
import { useWork, type DocumentFile } from '@/context/WorkContext';
import { useColors } from '@/hooks/useColors';
import { useLanguage } from '@/context/LanguageContext';
import { tr } from '@/i18n';
import { CameraPermissionError, pickMedia, type MediaSource } from '@/lib/media-source';
import { useMediaSourceDialog } from '@/components/ui/MediaSourceDialog';

type ReviewDocument = NonNullable<WorkProfile['documents']>[number];

function statusLabel(status: string): string {
  const t = tr().work;
  switch (status) {
    case 'SUBMITTED':
      return t.docStatusSubmitted;
    case 'REVIEWING':
      return t.docStatusReviewing;
    case 'ACCEPTED':
      return t.docStatusAccepted;
    case 'DENIED':
      return t.docStatusDenied;
    default:
      return status;
  }
}

async function withWebSize(file: DocumentFile): Promise<DocumentFile> {
  if (Platform.OS !== 'web' || file.size !== undefined) return file;
  try {
    const blob = await (await fetch(file.uri)).blob();
    return {
      ...file,
      size: blob.size,
      mimeType: inferUploadMimeType(file.name ?? file.uri, file.mimeType ?? blob.type),
    };
  } catch {
    return file;
  }
}

async function pickFile(source: MediaSource): Promise<DocumentFile | null> {
  try {
    const [file] = await pickMedia(source, { allowPdf: true });
    return file ?? null;
  } catch (error) {
    if (error instanceof CameraPermissionError) throw new Error(tr().work.allowCameraForPhoto);
    throw error;
  }
}

function fileProblem(file: DocumentFile): string | null {
  const mimeType = inferUploadMimeType(file.name ?? file.uri, file.mimeType);
  if (!mimeType || (!mimeType.startsWith('image/') && mimeType !== 'application/pdf')) {
    return tr().work.choosePhotoOrPdf;
  }
  if (file.size !== undefined && file.size > MAX_UPLOAD_SIZE_BYTES) {
    return tr().work.fileTooLarge(MAX_UPLOAD_SIZE_LABEL);
  }
  return null;
}

function DocumentRow({ document }: { document: ReviewDocument }) {
  const colors = useColors();
  const { t } = useLanguage();
  const { resubmitDocument } = useWork();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justSent, setJustSent] = useState(false);

  const denied = document.status === 'DENIED';
  const tone = denied ? colors.destructive : document.status === 'ACCEPTED' ? colors.success : colors.warning;
  const icon = denied ? 'alert-circle' : document.status === 'ACCEPTED' ? 'check-circle' : 'clock';

  const send = async (source: MediaSource) => {
    setError(null);
    try {
      const file = await pickFile(source);
      if (!file) return;
      const problem = fileProblem(file);
      if (problem) {
        setError(problem);
        return;
      }
      setBusy(true);
      await resubmitDocument(document.id, file);
      setJustSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.work.documentSendFailed);
    } finally {
      setBusy(false);
    }
  };

  const source = useMediaSourceDialog();
  const chooseSource = () => {
    if (busy) return;
    source.choose(t.work.replaceDocument(document.title), (from) => void send(from), t.work.sendClearPhotoOrPdf);
  };

  return (
    <View
      testID={`document-${document.id}`}
      style={[
        styles.row,
        {
          backgroundColor: colors.card,
          borderColor: denied ? colors.destructive : colors.border,
        },
      ]}
    >
      <View style={styles.rowHeader}>
        <Feather name={icon} size={18} color={tone} />
        <View style={styles.rowText}>
          <Text style={[styles.title, { color: colors.foreground }]} numberOfLines={1}>
            {document.title}
          </Text>
          <Text style={[styles.status, { color: tone }]}>{statusLabel(document.status)}</Text>
        </View>
      </View>

      {denied && document.reviewNote ? (
        <View style={[styles.note, { backgroundColor: colors.destructive + '12' }]}>
          <Text style={[styles.noteLabel, { color: colors.destructive }]}>{t.work.reviewerNote}</Text>
          <Text style={[styles.noteText, { color: colors.foreground }]}>{document.reviewNote}</Text>
        </View>
      ) : null}

      {!denied && justSent ? (
        <Text style={[styles.hint, { color: colors.success }]}>{t.work.newFileSent}</Text>
      ) : null}

      {denied ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.work.replaceDocument(document.title)}
          accessibilityState={{ busy, disabled: busy }}
          testID={`replace-document-${document.id}`}
          disabled={busy}
          onPress={chooseSource}
          style={({ pressed }) => [
            styles.button,
            {
              backgroundColor: colors.primary,
              opacity: busy ? 0.7 : pressed ? 0.85 : 1,
            },
          ]}
        >
          {busy ? (
            <ActivityIndicator size="small" color={colors.primaryForeground} />
          ) : (
            <Feather name="upload" size={15} color={colors.primaryForeground} />
          )}
          <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>
            {busy ? t.work.sending : t.work.replaceAndResubmit}
          </Text>
        </Pressable>
      ) : null}

      {error ? <Text style={[styles.hint, { color: colors.destructive }]}>{error}</Text> : null}
      {source.dialog}
    </View>
  );
}

function MissingNationalIdRow() {
  const colors = useColors();
  const { t } = useLanguage();
  const { uploadVerificationDocument } = useWork();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (source: MediaSource) => {
    setError(null);
    try {
      const file = await pickFile(source);
      if (!file) return;
      const problem = fileProblem(file);
      if (problem) {
        setError(problem);
        return;
      }
      setBusy(true);
      await uploadVerificationDocument(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.work.documentSendFailed);
    } finally {
      setBusy(false);
    }
  };

  const source = useMediaSourceDialog();
  const chooseSource = () => {
    if (busy) return;
    source.choose(t.work.uploadNationalId, (from) => void send(from), t.work.sendClearPhotoOrPdf);
  };

  return (
    <View style={[styles.row, { backgroundColor: colors.card, borderColor: colors.warning }]}>
      <View style={styles.rowHeader}>
        <Feather name="alert-circle" size={18} color={colors.warning} />
        <View style={styles.rowText}>
          <Text style={[styles.title, { color: colors.foreground }]}>{t.work.nationalId}</Text>
          <Text style={[styles.status, { color: colors.warning }]}>{t.work.requiredForApproval}</Text>
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ busy, disabled: busy }}
        disabled={busy}
        onPress={chooseSource}
        style={[styles.button, { backgroundColor: colors.primary, opacity: busy ? 0.7 : 1 }]}
        testID="upload-missing-national-id"
      >
        {busy ? <ActivityIndicator size="small" color={colors.primaryForeground} /> : <Feather name="upload" size={15} color={colors.primaryForeground} />}
        <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>
          {busy ? t.work.sending : t.work.uploadNationalId}
        </Text>
      </Pressable>
      {error ? <Text style={[styles.hint, { color: colors.destructive }]}>{error}</Text> : null}
      {source.dialog}
    </View>
  );
}

/**
 * The technician's submitted documents with their review status. A denied
 * document shows its reviewer note and can be replaced on its own; the others
 * stay as they are. The submitted order is kept so rows never swap places.
 */
export function DocumentReviewList({ documents }: { documents: ReviewDocument[] }) {
  const colors = useColors();
  const { t } = useLanguage();
  const { verificationChecklist } = useWork();
  const needsNationalId = verificationChecklist?.items.some(
    (item) => item.key === 'NATIONAL_ID' && !item.satisfied,
  );
  const hasNationalIdRow = documents.some((document) => document.type === 'NATIONAL_ID');
  if (!documents.length && !needsNationalId) return null;
  return (
    <View style={styles.list}>
      <Text style={[styles.heading, { color: colors.foreground }]}>{t.work.documents}</Text>
      {documents.map((document) => (
        <DocumentRow key={document.id} document={document} />
      ))}
      {needsNationalId && !hasNationalIdRow ? <MissingNationalIdRow /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { width: '100%', gap: 10 },
  heading: { fontFamily: 'Inter_700Bold', fontSize: 14 },
  row: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 10 },
  rowHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowText: { flex: 1, gap: 2 },
  title: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  status: { fontFamily: 'Inter_500Medium', fontSize: 12 },
  note: { borderRadius: 8, padding: 10, gap: 3 },
  noteLabel: {
    fontFamily: 'Inter_700Bold',
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  noteText: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19 },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 10,
    paddingVertical: 11,
  },
  buttonText: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  hint: { fontFamily: 'Inter_500Medium', fontSize: 12, lineHeight: 17 },
});
