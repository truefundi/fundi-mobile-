import { useEffect, useState } from 'react';
import { cachedRequestMediaUri, isProtectedMediaUri, resolveRequestMediaUri } from '@/lib/requestMedia';

/** `extension` names the cached file on a phone (for example 'mp4', which video players need). */
export function useRequestMediaUri(uri: string, extension?: string): string | null {
  const [resolvedUri, setResolvedUri] = useState<string | null>(() => cachedRequestMediaUri(uri) ?? null);
  // Loaded API attachments are shared and cached for the session, so they are never revoked here.
  const shared = isProtectedMediaUri(uri);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setResolvedUri(cachedRequestMediaUri(uri) ?? null);
    resolveRequestMediaUri(uri, extension)
      .then((resolved) => {
        if (!active) {
          if (!shared && resolved.startsWith('blob:')) URL.revokeObjectURL(resolved);
          return;
        }
        if (!shared && resolved.startsWith('blob:')) objectUrl = resolved;
        setResolvedUri(resolved);
      })
      .catch((error: unknown) => {
        console.error('Unable to load saved request attachment.', error);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [uri, shared, extension]);

  return resolvedUri;
}
