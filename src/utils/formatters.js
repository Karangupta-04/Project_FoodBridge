export const FOOD_CATEGORIES = [
  'Cooked Meals',
  'Bakery & Bread',
  'Produce & Groceries',
  'Packaged / Dry',
];

export const COMMUNITY_ASSISTANCE_TYPES = [
  'Food',
  'Water',
  'Clothes',
  'Essentials',
  'General Assistance',
];

export const DISTRIBUTION_TYPES = {
  COMMUNITY_CARE: 'community_care',
  OPEN_TO_ALL: 'open_to_all',
};

export const DIETARY_OPTIONS = [
  'Vegetarian',
  'Vegan',
  'Halal',
  'Gluten-Free',
  'Nut-Free',
  'Contain Eggs',
  'Dairy Free',
];

export const ROLE_META = {
  provider: {
    label: 'Food Provider',
    shortLabel: 'Provider',
    description: 'Restaurants, hostels, caterers & supermarkets sharing surplus food',
    dashboardPath: '/dashboard/provider',
  },
  ngo: {
    label: 'NGO / Shelter',
    shortLabel: 'NGO',
    description: 'Verified shelters, community kitchens & NGOs requesting food',
    dashboardPath: '/dashboard/ngo',
  },
  volunteer: {
    label: 'Riding Savior',
    shortLabel: 'Riding Savior',
    description: 'Community drivers & riders delivering food from providers to NGOs',
    dashboardPath: '/dashboard/volunteer',
  },
  admin: {
    label: 'Platform Admin',
    shortLabel: 'Admin',
    description: 'Verify organizations, monitor food safety & oversee operations',
    dashboardPath: '/dashboard/admin',
  },
};

export const CAPABILITY_META = {
  provider: {
    label: 'Food Provider',
    shortLabel: 'Provider',
    dashboardPath: '/dashboard/provider',
  },
  volunteer: {
    label: 'Riding Savior',
    shortLabel: 'Riding Savior',
    dashboardPath: '/dashboard/volunteer',
  },
};

export function getProfileCapabilities(profile) {
  if (!profile?.role) return [];
  const caps = new Set([profile.role]);
  if (Array.isArray(profile.capabilities)) {
    for (const cap of profile.capabilities) {
      if (cap) caps.add(cap);
    }
  }
  return Array.from(caps);
}

export function hasCapability(profile, capability) {
  if (!profile || !capability) return false;
  return getProfileCapabilities(profile).includes(capability);
}

export function isDualRoleUser(profile) {
  return hasCapability(profile, 'provider') && hasCapability(profile, 'volunteer');
}

export function getSecondaryCapabilityTarget(profile) {
  if (!profile || !['provider', 'volunteer'].includes(profile.role)) return null;
  if (profile.role === 'provider' && !hasCapability(profile, 'volunteer')) {
    return 'volunteer';
  }
  if (profile.role === 'volunteer' && !hasCapability(profile, 'provider')) {
    return 'provider';
  }
  return null;
}

export function getUrgencyMeta(expiresAt, t = null) {
  const now = Date.now();
  const exp = new Date(expiresAt).getTime();
  const diffMs = exp - now;
  const diffMins = Math.round(diffMs / 60000);

  if (diffMs <= 0) {
    return {
      level: 'expired',
      label: t ? t('urgency.expired') : 'Expired',
      timeLeftText: t ? t('common.pickupWindowClosed') : 'Pickup window closed',
      badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
      markerColor: '#64748B',
    };
  }

  const hours = Math.floor(diffMins / 60);
  const mins = diffMins % 60;
  const mSafe = Math.max(1, mins);
  const timeLeftText =
    hours > 0
      ? t
        ? t('common.hoursMinsLeft', { h: hours, m: mins })
        : `${hours}h ${mins}m left`
      : t
      ? t('common.minsLeft', { m: mSafe })
      : `${mSafe}m left`;

  if (diffMins <= 120) {
    return {
      level: 'critical',
      label: t ? t('urgency.critical') : 'Critical Urgency',
      timeLeftText,
      badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
      markerColor: '#D97706',
    };
  }

  if (diffMins <= 240) {
    return {
      level: 'urgent',
      label: t ? t('urgency.urgent') : 'Pickup Soon',
      timeLeftText,
      badgeClass: 'bg-urgency-light text-urgency-dark border-amber-200',
      markerColor: '#EAB308',
    };
  }

  return {
    level: 'standard',
    label: t ? t('urgency.standard') : 'Fresh Window',
    timeLeftText,
    badgeClass: 'bg-forest-50 text-forest-700 border-forest-200',
    markerColor: '#176B4D',
  };
}

export function isValidCoordinates(lat, lng) {
  const numLat = Number(lat);
  const numLng = Number(lng);
  return (
    lat !== null &&
    lat !== '' &&
    lng !== null &&
    lng !== '' &&
    Number.isFinite(numLat) &&
    Number.isFinite(numLng) &&
    numLat >= -90 &&
    numLat <= 90 &&
    numLng >= -180 &&
    numLng <= 180
  );
}

export function normalizeCoordinate(value, decimals = 5) {
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  return Number(num.toFixed(decimals));
}

export function formatCoordinates(lat, lng, decimals = 4) {
  if (!isValidCoordinates(lat, lng)) return 'Coordinates not set';
  return `${Number(lat).toFixed(decimals)}, ${Number(lng).toFixed(decimals)}`;
}

export function estimateTravelMinutes(distanceKm, speedKmh = 22) {
  if (typeof distanceKm !== 'number' || !Number.isFinite(distanceKm) || distanceKm < 0) {
    return null;
  }
  return Math.max(3, Math.round((distanceKm / speedKmh) * 60));
}

export function calculateDistanceKm(lat1, lon1, lat2, lon2) {
  if (!isValidCoordinates(lat1, lon1) || !isValidCoordinates(lat2, lon2)) {
    return null;
  }
  const nLat1 = Number(lat1);
  const nLon1 = Number(lon1);
  const nLat2 = Number(lat2);
  const nLon2 = Number(lon2);
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(nLat2 - nLat1);
  const dLon = toRad(nLon2 - nLon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(nLat1)) *
      Math.cos(toRad(nLat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export function formatRelativeTime(isoString, t = null) {
  if (!isoString) return '';
  const diffSec = Math.floor((Date.now() - new Date(isoString).getTime()) / 1000);
  if (diffSec < 60) return t ? t('common.justNow') : 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return t ? t('common.minsAgo', { n: diffMin }) : `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return t ? t('common.hoursAgo', { n: diffHr }) : `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return t ? t('common.daysAgo', { n: diffDays }) : `${diffDays}d ago`;
}

export function formatDateTime(isoString) {
  if (!isoString) return '—';
  return new Date(isoString).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export const DELIVERY_STATUS_VALUES = [
  'Pending',
  'Picked Up',
  'Delivered',
  'Verified',
  'Cancelled',
];

export const IMAGE_COMPARISON_STATUS_VALUES = [
  'Pending',
  'Processing',
  'Matched',
  'Review Required',
  'Manually Approved',
  'Rejected',
];

export function getDeliveryStatus(task) {
  if (!task) return 'Pending';
  if (DELIVERY_STATUS_VALUES.includes(task.delivery_status)) {
    return task.delivery_status;
  }
  switch (task.status) {
    case 'picked_up':
      return 'Picked Up';
    case 'delivered':
      return 'Delivered';
    case 'verified':
      return 'Verified';
    case 'cancelled':
      return 'Cancelled';
    case 'awaiting_volunteer':
    case 'claimed':
    default:
      return 'Pending';
  }
}

export function getImageComparisonStatus(task) {
  if (!task) return 'Pending';
  if (IMAGE_COMPARISON_STATUS_VALUES.includes(task.image_comparison_status)) {
    return task.image_comparison_status;
  }
  return 'Pending';
}

export function formatDeliveryCode(task) {
  if (!task) return 'FB-DEL';
  if (task.delivery_code) return task.delivery_code;
  const rawId = String(task.id || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return rawId ? `FB-DEL-${rawId.slice(-4)}` : 'FB-DEL';
}

export function compressImageToDataUrl(file, maxWidth = 800) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
