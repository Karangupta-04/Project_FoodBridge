import { isValidCoordinates, normalizeCoordinate } from '../utils/formatters';

const GEOAPIFY_KEY = import.meta.env.VITE_GEOAPIFY_API_KEY?.trim() || '';
const PHOTON_URL = 'https://photon.komoot.io/api/';
const PHOTON_REVERSE_URL = 'https://photon.komoot.io/reverse';
const NOMINATIM_SEARCH_URL = 'https://nominatim.openstreetmap.org/search';
const NOMINATIM_REVERSE_URL = 'https://nominatim.openstreetmap.org/reverse';

// Simple in-memory caches to keep repeated lookups fast and respectful of public rate limits
const searchCache = new Map();
const reverseCache = new Map();

function buildShortAddress(parts) {
  const seen = new Set();
  const clean = [];
  for (const part of parts) {
    const trimmed = typeof part === 'string' ? part.trim() : '';
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    clean.push(trimmed);
  }
  return clean.join(', ');
}

function formatPhotonFeature(feature) {
  const [lng, lat] = feature?.geometry?.coordinates || [];
  if (!isValidCoordinates(lat, lng)) return null;

  const p = feature.properties || {};
  const streetLine = [p.housenumber, p.street].filter(Boolean).join(' ').trim();
  const primaryName =
    p.name ||
    streetLine ||
    p.district ||
    p.locality ||
    p.city ||
    p.county ||
    p.state ||
    'Selected location';

  const secondary = buildShortAddress([
    streetLine && p.name !== streetLine ? streetLine : '',
    p.district && p.district !== primaryName ? p.district : '',
    p.locality && p.locality !== primaryName ? p.locality : '',
    p.city && p.city !== primaryName ? p.city : '',
    p.state && p.state !== primaryName ? p.state : '',
    p.postcode || '',
    p.country || '',
  ]);

  const fullAddress = buildShortAddress([
    p.name,
    streetLine,
    p.district,
    p.locality,
    p.city,
    p.state,
    p.postcode,
  ]);

  return {
    id: `photon-${p.osm_type || 'x'}-${p.osm_id || `${lat}-${lng}`}`,
    name: primaryName,
    secondary,
    fullAddress: fullAddress || primaryName,
    locality: p.district || p.locality || p.city || '',
    city: p.city || p.county || '',
    state: p.state || '',
    postcode: p.postcode || '',
    category: p.osm_value || p.type || '',
    latitude: normalizeCoordinate(lat),
    longitude: normalizeCoordinate(lng),
    source: 'photon',
  };
}

function formatNominatimItem(item) {
  const lat = Number(item?.lat);
  const lng = Number(item?.lon);
  if (!isValidCoordinates(lat, lng)) return null;

  const addr = item.address || {};
  const locality =
    addr.neighbourhood ||
    addr.suburb ||
    addr.residential ||
    addr.city_district ||
    addr.quarter ||
    addr.village ||
    addr.town ||
    '';
  const city = addr.city || addr.town || addr.state_district || addr.county || '';
  const road = [addr.house_number, addr.road].filter(Boolean).join(' ').trim();
  const primaryName =
    item.name ||
    addr.amenity ||
    addr.building ||
    road ||
    locality ||
    city ||
    item.display_name?.split(',')[0] ||
    'Selected location';

  const secondary = buildShortAddress([
    road && road !== primaryName ? road : '',
    locality && locality !== primaryName ? locality : '',
    city && city !== primaryName ? city : '',
    addr.state || '',
    addr.postcode || '',
    addr.country || '',
  ]);

  const fullAddress = buildShortAddress([
    item.name && item.name !== road ? item.name : '',
    road,
    locality,
    city,
    addr.state,
    addr.postcode,
  ]);

  return {
    id: `nom-${item.place_id || `${lat}-${lng}`}`,
    name: primaryName,
    secondary,
    fullAddress: fullAddress || item.display_name || primaryName,
    locality,
    city,
    state: addr.state || '',
    postcode: addr.postcode || '',
    category: item.type || item.class || '',
    latitude: normalizeCoordinate(lat),
    longitude: normalizeCoordinate(lng),
    source: 'nominatim',
  };
}

function formatGeoapifyFeature(feature) {
  const p = feature?.properties || {};
  const lat = p.lat ?? feature?.geometry?.coordinates?.[1];
  const lng = p.lon ?? feature?.geometry?.coordinates?.[0];
  if (!isValidCoordinates(lat, lng)) return null;

  const primaryName =
    p.name || p.address_line1 || p.suburb || p.city || 'Selected location';
  const secondary =
    p.address_line2 ||
    buildShortAddress([p.suburb, p.district, p.city, p.state, p.postcode, p.country]);

  return {
    id: `geo-${p.place_id || `${lat}-${lng}`}`,
    name: primaryName,
    secondary,
    fullAddress: p.formatted || buildShortAddress([primaryName, secondary]),
    locality: p.suburb || p.district || p.neighbourhood || '',
    city: p.city || p.county || '',
    state: p.state || '',
    postcode: p.postcode || '',
    category: p.result_type || '',
    latitude: normalizeCoordinate(lat),
    longitude: normalizeCoordinate(lng),
    source: 'geoapify',
  };
}

function looksLikeIndianPinCode(query) {
  return /^\d{6}$/.test(query.trim());
}

function dedupeSuggestions(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    if (!item) continue;
    const key = `${item.fullAddress.toLowerCase()}@${item.latitude.toFixed(3)},${item.longitude.toFixed(3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/**
 * Search real addresses, landmarks, sectors, colonies, and PIN codes.
 * Uses Geoapify if VITE_GEOAPIFY_API_KEY is configured, otherwise Photon (Komoot)
 * with OpenStreetMap Nominatim fallback (especially for Indian 6-digit PIN codes).
 */
export async function searchLocations(
  query,
  { biasLat = 20.5937, biasLng = 78.9629, limit = 6, countryCode = 'in', signal } = {}
) {
  const trimmed = String(query || '').trim();
  if (trimmed.length < 2) return [];

  const cacheKey = `${trimmed.toLowerCase()}|${Math.round((biasLat || 0) * 10)}|${Math.round((biasLng || 0) * 10)}|${countryCode}`;
  if (searchCache.has(cacheKey)) {
    return searchCache.get(cacheKey);
  }

  let results = [];

  if (GEOAPIFY_KEY) {
    const params = new URLSearchParams({
      text: trimmed,
      limit: String(limit),
      lang: 'en',
      apiKey: GEOAPIFY_KEY,
    });
    if (countryCode) {
      params.set('filter', `countrycode:${countryCode}`);
    }
    if (isValidCoordinates(biasLat, biasLng)) {
      params.set('bias', `proximity:${biasLng},${biasLat}`);
    }

    const res = await fetch(
      `https://api.geoapify.com/v1/geocode/autocomplete?${params.toString()}`,
      { signal }
    );
    if (!res.ok) {
      throw new Error(`Location search failed (HTTP ${res.status}).`);
    }
    const data = await res.json();
    results = dedupeSuggestions((data.features || []).map(formatGeoapifyFeature)).slice(0, limit);
  } else {
    // Use Nominatim directly for 6-digit Indian PIN codes where postal lookup is exact
    const useNominatimFirst = looksLikeIndianPinCode(trimmed);

    if (!useNominatimFirst) {
      const photonParams = new URLSearchParams({
        q: trimmed,
        limit: String(limit + 2),
        lang: 'en',
      });
      if (isValidCoordinates(biasLat, biasLng)) {
        photonParams.set('lat', String(biasLat));
        photonParams.set('lon', String(biasLng));
      }

      try {
        const res = await fetch(`${PHOTON_URL}?${photonParams.toString()}`, { signal });
        if (res.ok) {
          const data = await res.json();
          const formatted = (data.features || []).map(formatPhotonFeature).filter(Boolean);
          // Prioritize India results when countryCode is 'in', without dropping explicit global searches
          const indiaMatches = formatted.filter((f) =>
            f.secondary.toLowerCase().includes('india')
          );
          results = dedupeSuggestions(
            indiaMatches.length > 0 ? [...indiaMatches, ...formatted] : formatted
          ).slice(0, limit);
        }
      } catch (err) {
        if (err.name === 'AbortError') throw err;
        // Fall through to Nominatim fallback
      }
    }

    if (results.length === 0) {
      const nomParams = new URLSearchParams({
        q: trimmed,
        format: 'jsonv2',
        addressdetails: '1',
        limit: String(limit),
        'accept-language': 'en',
      });
      if (countryCode && !trimmed.includes(',')) {
        nomParams.set('countrycodes', countryCode);
      }

      const res = await fetch(`${NOMINATIM_SEARCH_URL}?${nomParams.toString()}`, {
        signal,
      });
      if (!res.ok) {
        throw new Error(`Location search unavailable (HTTP ${res.status}).`);
      }
      const data = await res.json();
      results = dedupeSuggestions((Array.isArray(data) ? data : []).map(formatNominatimItem)).slice(
        0,
        limit
      );
    }
  }

  if (searchCache.size > 80) {
    const oldestKey = searchCache.keys().next().value;
    searchCache.delete(oldestKey);
  }
  searchCache.set(cacheKey, results);
  return results;
}

/**
 * Reverse geocode coordinates into a readable address, locality, and nearby landmarks.
 */
export async function reverseGeocode(lat, lng, { signal } = {}) {
  if (!isValidCoordinates(lat, lng)) {
    throw new Error('Invalid coordinates for address lookup.');
  }
  const nLat = normalizeCoordinate(lat);
  const nLng = normalizeCoordinate(lng);
  const cacheKey = `${nLat.toFixed(4)},${nLng.toFixed(4)}`;

  if (reverseCache.has(cacheKey)) {
    return reverseCache.get(cacheKey);
  }

  let resolved = null;

  if (GEOAPIFY_KEY) {
    const params = new URLSearchParams({
      lat: String(nLat),
      lon: String(nLng),
      lang: 'en',
      apiKey: GEOAPIFY_KEY,
    });
    const res = await fetch(`https://api.geoapify.com/v1/geocode/reverse?${params.toString()}`, {
      signal,
    });
    if (res.ok) {
      const data = await res.json();
      resolved = formatGeoapifyFeature(data.features?.[0]);
    }
  } else {
    try {
      const nomParams = new URLSearchParams({
        lat: String(nLat),
        lon: String(nLng),
        format: 'jsonv2',
        addressdetails: '1',
        zoom: '18',
        'accept-language': 'en',
      });
      const res = await fetch(`${NOMINATIM_REVERSE_URL}?${nomParams.toString()}`, {
        signal,
      });
      if (res.ok) {
        const data = await res.json();
        if (data && !data.error) {
          resolved = formatNominatimItem(data);
        }
      }
    } catch (err) {
      if (err.name === 'AbortError') throw err;
    }

    if (!resolved) {
      const photonParams = new URLSearchParams({
        lat: String(nLat),
        lon: String(nLng),
        lang: 'en',
      });
      const res = await fetch(`${PHOTON_REVERSE_URL}?${photonParams.toString()}`, {
        signal,
      });
      if (res.ok) {
        const data = await res.json();
        resolved = formatPhotonFeature(data.features?.[0]);
      }
    }
  }

  if (resolved) {
    if (reverseCache.size > 80) {
      const oldestKey = reverseCache.keys().next().value;
      reverseCache.delete(oldestKey);
    }
    reverseCache.set(cacheKey, resolved);
  }

  return resolved;
}

/**
 * Fetch nearby streets, areas, and landmarks around coordinates using Photon reverse/limit.
 */
export async function fetchNearbyLandmarks(lat, lng, { limit = 4, signal } = {}) {
  if (!isValidCoordinates(lat, lng)) return [];
  const nLat = normalizeCoordinate(lat);
  const nLng = normalizeCoordinate(lng);

  try {
    const params = new URLSearchParams({
      lat: String(nLat),
      lon: String(nLng),
      limit: String(limit + 3),
      lang: 'en',
    });
    const res = await fetch(`${PHOTON_REVERSE_URL}?${params.toString()}`, { signal });
    if (!res.ok) return [];
    const data = await res.json();
    const formatted = dedupeSuggestions((data.features || []).map(formatPhotonFeature).filter(Boolean));
    return formatted.slice(0, limit);
  } catch {
    return [];
  }
}

export function isUsingCustomGeocoderKey() {
  return Boolean(GEOAPIFY_KEY);
}
