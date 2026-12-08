export const FOOD_CATEGORIES = [
  'Cooked Meals',
  'Bakery & Bread',
  'Produce & Groceries',
  'Packaged / Dry',
];

export const DIETARY_OPTIONS = [
  'Vegetarian',
  'Vegan',
  'Halal',
  'Gluten-Free',
  'Nut-Free',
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
    label: 'Rescue Volunteer',
    shortLabel: 'Volunteer',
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

export function getUrgencyMeta(expiresAt) {
  const now = Date.now();
  const exp = new Date(expiresAt).getTime();
  const diffMs = exp - now;
  const diffMins = Math.round(diffMs / 60000);

  if (diffMs <= 0) {
    return {
      level: 'expired',
      label: 'Expired',
      timeLeftText: 'Pickup window closed',
      badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
      markerColor: '#64748B',
    };
  }

  const hours = Math.floor(diffMins / 60);
  const mins = diffMins % 60;
  const timeLeftText =
    hours > 0 ? `${hours}h ${mins}m left` : `${Math.max(1, mins)}m left`;

  if (diffMins <= 120) {
    return {
      level: 'critical',
      label: 'Critical Urgency',
      timeLeftText,
      badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
      markerColor: '#D97706',
    };
  }

  if (diffMins <= 240) {
    return {
      level: 'urgent',
      label: 'Pickup Soon',
      timeLeftText,
      badgeClass: 'bg-urgency-light text-urgency-dark border-amber-200',
      markerColor: '#EAB308',
    };
  }

  return {
    level: 'standard',
    label: 'Fresh Window',
    timeLeftText,
    badgeClass: 'bg-forest-50 text-forest-700 border-forest-200',
    markerColor: '#176B4D',
  };
}

export function calculateDistanceKm(lat1, lon1, lat2, lon2) {
  if (
    typeof lat1 !== 'number' ||
    typeof lon1 !== 'number' ||
    typeof lat2 !== 'number' ||
    typeof lon2 !== 'number'
  ) {
    return null;
  }
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export function formatRelativeTime(isoString) {
  if (!isoString) return '';
  const diffSec = Math.floor((Date.now() - new Date(isoString).getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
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
