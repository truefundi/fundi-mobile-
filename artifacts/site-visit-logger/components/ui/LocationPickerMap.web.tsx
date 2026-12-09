import React, { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLanguage } from '@/context/LanguageContext';
import {
  isValidCoordinates,
  MAP_HTML,
  type LocationPickerMapProps,
  type MapCoordinates,
} from '@/components/ui/locationPickerMapHtml';

export type { MapCoordinates };

type MapWindow = Window & {
  setSelectedLocation?: (latitude: number, longitude: number) => void;
  centerMap?: (latitude: number, longitude: number, zoom?: number) => void;
  clearSelectedLocation?: () => void;
};

// Browser map: the same Leaflet page as the native WebView, in an iframe.
export function LocationPickerMap({ value, center, onChange }: LocationPickerMapProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const { t } = useLanguage();
  const [isLoaded, setIsLoaded] = React.useState(false);
  const lastApplied = useRef<MapCoordinates | null>(null);
  const lastCentered = useRef<MapCoordinates | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const data = event.data as { source?: string; message?: string } | null;
      if (data?.source !== 'fundi-location-map' || typeof data.message !== 'string') return;
      try {
        const coordinates: unknown = JSON.parse(data.message);
        if (isValidCoordinates(coordinates)) onChangeRef.current(coordinates);
      } catch (error) {
        console.error('Could not read the selected map location.', error);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    if (!isLoaded || !center) return;
    if (
      lastCentered.current?.latitude === center.latitude &&
      lastCentered.current.longitude === center.longitude
    ) {
      return;
    }
    lastCentered.current = center;
    (frame.current?.contentWindow as MapWindow | null | undefined)?.centerMap?.(center.latitude, center.longitude, 15);
  }, [isLoaded, center]);

  useEffect(() => {
    if (!isLoaded) return;
    const map = frame.current?.contentWindow as MapWindow | null | undefined;
    if (!value) {
      lastApplied.current = null;
      map?.clearSelectedLocation?.();
      return;
    }
    if (
      lastApplied.current?.latitude === value.latitude &&
      lastApplied.current.longitude === value.longitude
    ) {
      return;
    }
    lastApplied.current = value;
    map?.setSelectedLocation?.(value.latitude, value.longitude);
  }, [isLoaded, value]);

  return (
    <View style={styles.container}>
      <iframe
        ref={frame}
        title={t.common.chooseLocationOnMap}
        srcDoc={MAP_HTML}
        onLoad={() => setIsLoaded(true)}
        style={{ border: 0, width: '100%', height: '100%' }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { height: 230, overflow: 'hidden', borderRadius: 16 },
});
