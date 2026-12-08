import React, { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import WebView from 'react-native-webview';
import {
  isValidCoordinates,
  MAP_BASE_URL,
  MAP_HTML,
  type LocationPickerMapProps,
  type MapCoordinates,
} from '@/components/ui/locationPickerMapHtml';

export type { MapCoordinates };

// Native map. The browser build uses LocationPickerMap.web.tsx, because
// react-native-webview has no web implementation.
export function LocationPickerMap({ value, center, onChange }: LocationPickerMapProps) {
  const webView = useRef<WebView<object>>(null);
  const [isLoaded, setIsLoaded] = React.useState(false);
  const lastApplied = useRef<MapCoordinates | null>(null);
  const lastCentered = useRef<MapCoordinates | null>(null);

  useEffect(() => {
    if (!isLoaded || !center) return;
    if (
      lastCentered.current?.latitude === center.latitude &&
      lastCentered.current?.longitude === center.longitude
    ) {
      return;
    }
    lastCentered.current = center;
    webView.current?.injectJavaScript(
      `window.centerMap?.(${center.latitude}, ${center.longitude}, 15); true;`,
    );
  }, [isLoaded, center]);

  useEffect(() => {
    if (!isLoaded) return;
    if (!value) {
      lastApplied.current = null;
      webView.current?.injectJavaScript(
        'window.clearSelectedLocation?.(); true;',
      );
      return;
    }
    if (
      lastApplied.current?.latitude === value.latitude &&
      lastApplied.current.longitude === value.longitude
    ) {
      return;
    }
    lastApplied.current = value;
    webView.current?.injectJavaScript(
      `window.setSelectedLocation?.(${value.latitude}, ${value.longitude}); true;`,
    );
  }, [isLoaded, value]);

  return (
    <View style={styles.container}>
      <WebView<object>
        ref={webView}
        originWhitelist={['*']}
        source={{ html: MAP_HTML, baseUrl: MAP_BASE_URL }}
        javaScriptEnabled
        domStorageEnabled
        onLoadEnd={() => setIsLoaded(true)}
        onMessage={(event) => {
          try {
            const coordinates: unknown = JSON.parse(event.nativeEvent.data);
            if (isValidCoordinates(coordinates)) onChange(coordinates);
          } catch (error) {
            console.error('Could not read the selected map location.', error);
          }
        }}
        style={styles.map}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { height: 230, overflow: 'hidden', borderRadius: 16 },
  map: { flex: 1 },
});
