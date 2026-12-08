import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { getUrgencyMeta } from '../../utils/formatters';

function createPinIcon(color, labelText = '') {
  return L.divIcon({
    className: 'custom-foodbridge-pin',
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
        <div style="
          background:${color};
          color:#fff;
          font-weight:700;
          font-size:11px;
          padding:4px 8px;
          border-radius:9999px;
          border:2px solid #ffffff;
          box-shadow:0 4px 12px rgba(0,0,0,0.22);
          white-space:nowrap;
        ">${labelText}</div>
        <div style="
          width:0;height:0;
          border-left:6px solid transparent;
          border-right:6px solid transparent;
          border-top:7px solid ${color};
          margin-top:-1px;
        "></div>
      </div>
    `,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

function escapeHtml(text = '') {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function FoodMap({
  listings = [],
  userLocation = null,
  routePair = null,
  heightClass = 'h-[420px]',
  onSelectListing = null,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerGroupRef = useRef(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [12.966, 77.621],
      zoom: 12,
      scrollWheelZoom: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const bounds = [];

    // Optional user/NGO home marker
    if (userLocation?.latitude && userLocation?.longitude) {
      const pos = [userLocation.latitude, userLocation.longitude];
      bounds.push(pos);
      L.marker(pos, {
        icon: createPinIcon('#202A26', userLocation.label || 'Your Location'),
      })
        .bindPopup(
          `<div class="text-xs font-semibold text-charcoal">${escapeHtml(
            userLocation.label || 'Your Location'
          )}</div>`
        )
        .addTo(group);
    }

    // Optional Volunteer route polyline (Pickup Provider -> Drop-off NGO)
    if (
      routePair?.pickup?.latitude &&
      routePair?.pickup?.longitude &&
      routePair?.dropoff?.latitude &&
      routePair?.dropoff?.longitude
    ) {
      const start = [routePair.pickup.latitude, routePair.pickup.longitude];
      const end = [routePair.dropoff.latitude, routePair.dropoff.longitude];
      bounds.push(start, end);

      L.marker(start, {
        icon: createPinIcon('#176B4D', `Pickup: ${routePair.pickup.label}`),
      }).addTo(group);

      L.marker(end, {
        icon: createPinIcon('#0284C7', `Drop-off: ${routePair.dropoff.label}`),
      }).addTo(group);

      L.polyline([start, end], {
        color: '#176B4D',
        weight: 4,
        dashArray: '8 8',
        opacity: 0.85,
      }).addTo(group);
    }

    // Food listing pins
    listings.forEach((item) => {
      if (typeof item.latitude !== 'number' || typeof item.longitude !== 'number') return;
      const pos = [item.latitude, item.longitude];
      bounds.push(pos);

      const urgency = getUrgencyMeta(item.expires_at);
      const pin = L.marker(pos, {
        icon: createPinIcon(urgency.markerColor, `${item.servings_estimate} meals`),
      });

      const popupEl = document.createElement('div');
      popupEl.className = 'min-w-[210px] max-w-[250px]';
      popupEl.innerHTML = `
        <div style="font-size:11px;font-weight:700;color:${urgency.markerColor};margin-bottom:4px;">
          ${escapeHtml(urgency.label)} • ${escapeHtml(urgency.timeLeftText)}
        </div>
        <div style="font-size:13px;font-weight:700;color:#202A26;line-height:1.3;">
          ${escapeHtml(item.title)}
        </div>
        <div style="font-size:12px;color:#475569;margin-top:4px;">
          ${escapeHtml(item.provider?.organization_name || 'Food Provider')} • ${item.servings_estimate} servings
        </div>
        <div style="font-size:11px;color:#64748B;margin-top:2px;">
          ${escapeHtml(item.pickup_address)}
        </div>
      `;

      if (onSelectListing && ['available', 'requested'].includes(item.status)) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = 'Request Surplus Food';
        btn.style.cssText =
          'margin-top:10px;width:100%;background:#176B4D;color:#fff;font-size:12px;font-weight:600;padding:7px 10px;border-radius:10px;border:none;cursor:pointer;';
        btn.onclick = () => onSelectListing(item);
        popupEl.appendChild(btn);
      }

      pin.bindPopup(popupEl);
      pin.addTo(group);
    });

    if (bounds.length === 1) {
      map.setView(bounds[0], 13);
    } else if (bounds.length > 1) {
      map.fitBounds(bounds, { padding: [45, 45], maxZoom: 14 });
    }
  }, [listings, userLocation, routePair, onSelectListing]);

  return (
    <div
      ref={containerRef}
      className={`w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 ${heightClass}`}
    />
  );
}
