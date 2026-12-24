import React, { useCallback, useState } from 'react';
import { ActionDialog, type DialogRequest } from '@/components/ui/ActionDialog';
import { useLanguage } from '@/context/LanguageContext';
import type { MediaSource } from '@/lib/media-source';

/**
 * "Take a photo / Choose from gallery / Choose from files", the same on every
 * screen that adds a picture. Render `dialog` once; call `choose` from a button.
 */
export function useMediaSourceDialog() {
  const { t } = useLanguage();
  const [request, setRequest] = useState<DialogRequest | null>(null);

  const choose = useCallback(
    (title: string, onSource: (source: MediaSource) => void, message?: string) => {
      setRequest({
        title,
        message,
        actions: [
          { label: t.common.takePhoto, id: 'source-camera', afterClose: true, onPress: () => onSource('camera') },
          { label: t.common.chooseFromGallery, id: 'source-gallery', afterClose: true, onPress: () => onSource('library') },
          { label: t.common.chooseFromFiles, id: 'source-files', afterClose: true, onPress: () => onSource('files') },
          { label: t.common.cancel, style: 'cancel' },
        ],
      });
    },
    [t],
  );

  const dialog = <ActionDialog request={request} onClose={() => setRequest(null)} />;
  return { choose, dialog };
}
