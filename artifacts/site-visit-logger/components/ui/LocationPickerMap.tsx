import React, { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import WebView from 'react-native-webview';

export type MapCoordinates = {
  latitude: number;
  longitude: number;
};

type Props = {
  value: MapCoordinates | null;
  /** Optional center to zoom the map to (e.g. current GPS location) when no pin is placed yet. */
  center?: MapCoordinates | null;
  onChange: (coordinates: MapCoordinates) => void;
};

// Default to Kigali, Rwanda (zoom 13) instead of world view [0, 0].
const KIGALI_LAT = -1.9441;
const KIGALI_LNG = 30.0619;
const KIGALI_ZOOM = 13;

const MAP_HTML = `<!doctype html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
  <style>
    html, body, #map { width: 100%; height: 100%; margin: 0; }
    .leaflet-control-attribution { font-size: 9px !important; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script>
    const map = L.map('map').setView([${KIGALI_LAT}, ${KIGALI_LNG}], ${KIGALI_ZOOM});
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);
    let marker = null;
    let userDot = null;
    function choose(latitude, longitude, move) {
      if (marker) marker.setLatLng([latitude, longitude]);
      else marker = L.marker([latitude, longitude]).addTo(map);
      if (move) map.setView([latitude, longitude], 16);
      window.ReactNativeWebView.postMessage(JSON.stringify({ latitude, longitude }));
    }
    map.on('click', event => choose(event.latlng.lat, event.latlng.lng, false));
    window.setSelectedLocation = (latitude, longitude) => choose(latitude, longitude, true);
    window.centerMap = (latitude, longitude, zoom) => {
      if (userDot) userDot.setLatLng([latitude, longitude]);
      else {
        userDot = L.circleMarker([latitude, longitude], {
          radius: 7,
          color: '#ffffff',
          weight: 2,
          fillColor: '#f97316',
          fillOpacity: 1
        }).addTo(map);
      }
      if (!marker) map.setView([latitude, longitude], zoom || 15);
    };
    window.clearSelectedLocation = () => {
      if (marker) map.removeLayer(marker);
      marker = null;
    };
    window.addEventListener('load', () => setTimeout(() => map.invalidateSize(), 100));
  </script>
</body>
</html>`;

export function LocationPickerMap({ value, center, onChange }: Props) {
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
        source={{ html: MAP_HTML }}
        javaScriptEnabled
        domStorageEnabled
        onLoadEnd={() => setIsLoaded(true)}
        onMessage={(event) => {
          try {
            const value = JSON.parse(event.nativeEvent.data) as MapCoordinates;
            if (
              Number.isFinite(value.latitude) &&
              Number.isFinite(value.longitude) &&
              value.latitude >= -90 &&
              value.latitude <= 90 &&
              value.longitude >= -180 &&
              value.longitude <= 180
            ) {
              onChange(value);
            }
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
