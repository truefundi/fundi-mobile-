export type MapCoordinates = {
  latitude: number;
  longitude: number;
};

export type LocationPickerMapProps = {
  value: MapCoordinates | null;
  /** Optional centre to zoom the map to (e.g. the current GPS location) while no pin is placed yet. */
  center?: MapCoordinates | null;
  onChange: (coordinates: MapCoordinates) => void;
};

/**
 * Origin the native WebView reports for the map page. OpenStreetMap's tile
 * servers refuse requests that carry no Referer, which is what a WebView sends
 * for an inline HTML page unless it is given a base URL.
 */
export const MAP_BASE_URL = 'https://tapfundi.com';

export function isValidCoordinates(value: unknown): value is MapCoordinates {
  if (!value || typeof value !== 'object') return false;
  const { latitude, longitude } = value as Partial<MapCoordinates>;
  return (
    typeof latitude === 'number' &&
    typeof longitude === 'number' &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}

// The map opens on Kigali, Rwanda, rather than a view of the whole world.
const KIGALI_LAT = -1.9441;
const KIGALI_LNG = 30.0619;
const KIGALI_ZOOM = 13;

/** Leaflet page shared by the native WebView and the web iframe. */
export const MAP_HTML = `<!doctype html>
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
    function send(latitude, longitude) {
      const message = JSON.stringify({ latitude, longitude });
      if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(message);
      else if (window.parent !== window) window.parent.postMessage({ source: 'fundi-location-map', message }, '*');
    }
    function choose(latitude, longitude, move) {
      if (marker) marker.setLatLng([latitude, longitude]);
      else marker = L.marker([latitude, longitude]).addTo(map);
      if (move) map.setView([latitude, longitude], 16);
      send(latitude, longitude);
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
