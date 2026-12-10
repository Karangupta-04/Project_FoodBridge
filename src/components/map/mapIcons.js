import L from 'leaflet';

function escapeHtml(text = '') {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function createFoodListingIcon({
  color = '#176B4D',
  label = 'Food',
  highlighted = false,
}) {
  const safeLabel = escapeHtml(label);
  const ring = highlighted
    ? 'box-shadow:0 0 0 5px rgba(23,107,77,0.25), 0 8px 20px rgba(15,23,42,0.28);transform:scale(1.06);'
    : 'box-shadow:0 4px 14px rgba(15,23,42,0.22);';

  return L.divIcon({
    className: 'fb-div-icon',
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
        <div style="
          display:inline-flex;
          align-items:center;
          gap:5px;
          background:${color};
          color:#ffffff;
          font-family:'Plus Jakarta Sans',Inter,system-ui,sans-serif;
          font-weight:700;
          font-size:11px;
          line-height:1;
          padding:6px 10px;
          border-radius:9999px;
          border:2.5px solid #ffffff;
          white-space:nowrap;
          transition:transform 0.15s ease;
          ${ring}
        ">
          <span style="width:6px;height:6px;border-radius:9999px;background:#ffffff;opacity:0.9;"></span>
          <span>${safeLabel}</span>
        </div>
        <div style="
          width:0;height:0;
          border-left:6px solid transparent;
          border-right:6px solid transparent;
          border-top:7px solid ${color};
          margin-top:-1px;
          filter:drop-shadow(0 2px 2px rgba(0,0,0,0.16));
        "></div>
      </div>
    `,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    popupAnchor: [0, -34],
  });
}

export function createPickerPinIcon() {
  return L.divIcon({
    className: 'fb-div-icon',
    html: `
      <div style="position:relative;display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
        <div style="
          width:34px;
          height:34px;
          border-radius:50% 50% 50% 0;
          background:linear-gradient(135deg,#176B4D,#0E412F);
          transform:rotate(-45deg);
          border:3px solid #ffffff;
          box-shadow:0 6px 18px rgba(15,23,42,0.32);
          display:flex;
          align-items:center;
          justify-content:center;
        ">
          <div style="
            width:10px;
            height:10px;
            border-radius:9999px;
            background:#ffffff;
            transform:rotate(45deg);
          "></div>
        </div>
        <div style="
          width:14px;
          height:5px;
          border-radius:9999px;
          background:rgba(15,23,42,0.22);
          margin-top:3px;
        "></div>
      </div>
    `,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    popupAnchor: [0, -38],
  });
}

export function createCurrentLocationIcon() {
  return L.divIcon({
    className: 'fb-div-icon',
    html: `
      <div class="fb-gps-dot-wrapper" style="transform:translate(-50%,-50%);">
        <span class="fb-gps-pulse"></span>
        <span class="fb-gps-core"></span>
      </div>
    `,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    popupAnchor: [0, -14],
  });
}

export function createRouteEndpointIcon({ type = 'pickup', label = '' }) {
  const isPickup = type === 'pickup';
  const bg = isPickup ? '#176B4D' : '#0284C7';
  const badge = isPickup ? 'P' : 'D';
  const prefix = isPickup ? 'Pickup' : 'Drop-off';
  const safeText = escapeHtml(label || prefix);

  return L.divIcon({
    className: 'fb-div-icon',
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
        <div style="
          display:inline-flex;
          align-items:center;
          gap:6px;
          background:#ffffff;
          color:#0F172A;
          font-family:'Plus Jakarta Sans',Inter,system-ui,sans-serif;
          font-weight:700;
          font-size:11px;
          padding:4px 9px 4px 5px;
          border-radius:9999px;
          border:2px solid ${bg};
          box-shadow:0 6px 16px rgba(15,23,42,0.2);
          white-space:nowrap;
        ">
          <span style="
            display:inline-flex;
            align-items:center;
            justify-content:center;
            width:18px;
            height:18px;
            border-radius:9999px;
            background:${bg};
            color:#ffffff;
            font-size:10px;
            font-weight:800;
          ">${badge}</span>
          <span>${safeText}</span>
        </div>
        <div style="
          width:0;height:0;
          border-left:6px solid transparent;
          border-right:6px solid transparent;
          border-top:7px solid ${bg};
          margin-top:-1px;
        "></div>
      </div>
    `,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    popupAnchor: [0, -34],
  });
}

export function createSavedHomeIcon(label = 'Saved Location') {
  const safeLabel = escapeHtml(label);
  return L.divIcon({
    className: 'fb-div-icon',
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
        <div style="
          display:inline-flex;
          align-items:center;
          gap:5px;
          background:#1E293B;
          color:#ffffff;
          font-family:'Plus Jakarta Sans',Inter,system-ui,sans-serif;
          font-weight:700;
          font-size:11px;
          padding:5px 9px;
          border-radius:9999px;
          border:2px solid #ffffff;
          box-shadow:0 4px 12px rgba(15,23,42,0.25);
          white-space:nowrap;
        ">
          <span style="width:6px;height:6px;border-radius:9999px;background:#38BDF8;"></span>
          <span>${safeLabel}</span>
        </div>
        <div style="
          width:0;height:0;
          border-left:5px solid transparent;
          border-right:5px solid transparent;
          border-top:6px solid #1E293B;
          margin-top:-1px;
        "></div>
      </div>
    `,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    popupAnchor: [0, -32],
  });
}
