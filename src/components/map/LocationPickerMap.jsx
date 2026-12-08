import { useEffect, useRef } from 'react';
import L from 'leaflet';

export function LocationPickerMap({ latitude, longitude, onChange, heightClass = 'h-56' }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialLat = Number(latitude) || 12.9716;
    const initialLng = Number(longitude) || 77.5946;

    const map = L.map(containerRef.current, {
      center: [initialLat, initialLng],
      zoom: 13,
      scrollWheelZoom: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const icon = L.divIcon({
      className: 'custom-picker-pin',
      html: `<div style="width:18px;height:18px;border-radius:9999px;background:#176B4D;border:3px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,0.3);transform:translate(-50%,-50%);"></div>`,
      iconSize: [0, 0],
      iconAnchor: [0, 0],
    });

    const marker = L.marker([initialLat, initialLng], { icon }).addTo(map);

    map.on('click', (e) => {
      const lat = Math.round(e.latlng.lat * 100000) / 100000;
      const lng = Math.round(e.latlng.lng * 100000) / 100000;
      marker.setLatLng([lat, lng]);
      onChange?.(lat, lng);
    });

    mapRef.current = map;
    markerRef.current = marker;

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (markerRef.current && latitude && longitude) {
      markerRef.current.setLatLng([Number(latitude), Number(longitude)]);
    }
  }, [latitude, longitude]);

  return (
    <div>
      <div
        ref={containerRef}
        className={`w-full overflow-hidden rounded-xl border border-slate-200 ${heightClass}`}
      />
      <p className="mt-1.5 text-xs text-slate-500">
        Click anywhere on the map to adjust pickup pin ({Number(latitude).toFixed(4)},{' '}
        {Number(longitude).toFixed(4)}).
      </p>
    </div>
  );
}
