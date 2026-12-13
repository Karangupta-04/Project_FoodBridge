import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  Circle,
  Polyline,
  ZoomControl,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import L from 'leaflet';
import {
  Search,
  LocateFixed,
  RefreshCw,
  MapPin,
  X,
  Loader2,
  AlertCircle,
  ExternalLink,
  Navigation,
  Layers,
  Clock,
  Sparkles,
} from 'lucide-react';
import {
  calculateDistanceKm,
  estimateTravelMinutes,
  formatCoordinates,
  getUrgencyMeta,
  isValidCoordinates,
  normalizeCoordinate,
} from '../../utils/formatters';
import {
  fetchNearbyLandmarks,
  reverseGeocode,
  searchLocations,
} from '../../services/geocodingService';
import {
  createCurrentLocationIcon,
  createFoodListingIcon,
  createPickerPinIcon,
  createRouteEndpointIcon,
  createSavedHomeIcon,
} from './mapIcons';
import { useLanguage } from '../../context/LanguageContext';

const DEFAULT_CENTER = [12.9716, 77.5946]; // Bengaluru fallback when no coordinates are set

const CARTO_API_KEY = import.meta.env.VITE_CARTO_API_KEY?.trim() || '';
const CUSTOM_TILE_URL = import.meta.env.VITE_MAP_TILE_URL?.trim() || '';
const CUSTOM_TILE_ATTRIBUTION = import.meta.env.VITE_MAP_ATTRIBUTION?.trim() || '';

const HAS_CARTO_OR_CUSTOM_TILE = Boolean(CARTO_API_KEY || CUSTOM_TILE_URL);

const TILE_PROVIDERS = {
  ...(HAS_CARTO_OR_CUSTOM_TILE
    ? {
        voyager: {
          id: 'voyager',
          label: 'Clean',
          url:
            CUSTOM_TILE_URL ||
            `https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(
              CARTO_API_KEY
            )}`,
          attribution:
            CUSTOM_TILE_ATTRIBUTION ||
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
          subdomains: 'abcd',
        },
      }
    : {}),
  osm: {
    id: 'osm',
    label: 'Streets',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    subdomains: 'abc',
  },
};

function MapLifecycleController({
  flyTarget,
  boundsPoints,
  autoFitBounds,
  onMapReady,
}) {
  const map = useMap();
  const lastFlyKeyRef = useRef('');
  const lastBoundsKeyRef = useRef('');

  useEffect(() => {
    onMapReady?.(map);
  }, [map, onMapReady]);

  // Ensure Leaflet always renders crisp tiles inside tabs, modals, drawers, and responsive layouts
  useEffect(() => {
    const container = map.getContainer();
    const invalidate = () => {
      try {
        map.invalidateSize({ animate: false });
      } catch {
        // Ignore if map is unmounting
      }
    };

    const rafId = requestAnimationFrame(invalidate);
    const timer1 = setTimeout(invalidate, 140);
    const timer2 = setTimeout(invalidate, 380);

    let resizeObserver = null;
    if (typeof ResizeObserver !== 'undefined' && container) {
      resizeObserver = new ResizeObserver(() => {
        invalidate();
      });
      resizeObserver.observe(container);
    }

    let intersectionObserver = null;
    if (typeof IntersectionObserver !== 'undefined' && container) {
      intersectionObserver = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            setTimeout(invalidate, 60);
          }
        },
        { threshold: 0.05 }
      );
      intersectionObserver.observe(container);
    }

    window.addEventListener('resize', invalidate);

    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(timer1);
      clearTimeout(timer2);
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      window.removeEventListener('resize', invalidate);
    };
  }, [map]);

  // Smooth flyTo when user picks a search result, GPS location, or focused item
  useEffect(() => {
    if (!flyTarget || !isValidCoordinates(flyTarget.lat, flyTarget.lng)) return;
    const key = `${flyTarget.lat},${flyTarget.lng},${flyTarget.zoom || 15},${flyTarget.nonce || 0}`;
    if (lastFlyKeyRef.current === key) return;
    lastFlyKeyRef.current = key;

    map.flyTo([Number(flyTarget.lat), Number(flyTarget.lng)], flyTarget.zoom || 15, {
      duration: 0.75,
      easeLinearity: 0.25,
    });
  }, [map, flyTarget]);

  // Auto-fit bounds in browse or route modes when points update
  useEffect(() => {
    if (!autoFitBounds || !boundsPoints || boundsPoints.length === 0) return;

    const valid = boundsPoints.filter(([lat, lng]) => isValidCoordinates(lat, lng));
    if (valid.length === 0) return;

    const key = valid.map(([lat, lng]) => `${lat.toFixed(4)},${lng.toFixed(4)}`).join('|');
    if (lastBoundsKeyRef.current === key) return;
    lastBoundsKeyRef.current = key;

    if (valid.length === 1) {
      map.setView(valid[0], 14, { animate: true });
    } else {
      const bounds = L.latLngBounds(valid);
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15, animate: true });
    }
  }, [map, boundsPoints, autoFitBounds]);

  return null;
}

function PickerClickHandler({ enabled, onPick }) {
  useMapEvents({
    click(e) {
      if (!enabled) return;
      const lat = normalizeCoordinate(e.latlng.lat);
      const lng = normalizeCoordinate(e.latlng.lng);
      if (isValidCoordinates(lat, lng)) {
        onPick?.(lat, lng);
      }
    },
  });
  return null;
}

function buildDirectionsUrl(lat, lng) {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
    `${lat},${lng}`
  )}`;
}

/**
 * FoodBridgeMap — Reusable React Leaflet map component for:
 * - mode="browse": Hyperlocal food discovery with custom urgency markers, popups, search & GPS
 * - mode="picker": Interactive address search + draggable/clickable pin + reverse geocoding + GPS
 * - mode="route": Volunteer/NGO pickup-to-dropoff route preview with distance & travel estimate
 */
export function FoodBridgeMap({
  mode = 'browse', // 'browse' | 'picker' | 'route'
  tileOpacity = 1,
  transparentSurface = false,
  heightClass = 'h-[420px]',
  listings = [],
  latitude = null,
  longitude = null,
  address = '',
  userLocation = null,
  routePair = null,
  highlightedListingId = null,
  focusCoordinates = null,
  enableSearch = false,
  enableCurrentLocation = true,
  enableNearbyPlaces = false,
  showStyleToggle = true,
  searchPlaceholder = 'Search area, street, landmark, or PIN code (e.g., Indiranagar, Sector 62, 560038)...',
  onLocationChange = null,
  onAddressChange = null,
  onCurrentLocation = null,
  onSearchAreaSelect = null,
  onSelectListing = null,
}) {
  const { t } = useLanguage();
  const [tileMode, setTileMode] = useState(
    HAS_CARTO_OR_CUSTOM_TILE ? 'voyager' : 'osm'
  );
  const tileFailureCountRef = useRef(0);

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [showDropdown, setShowDropdown] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  // Reverse geocoding & nearby places state
  const [resolvedInfo, setResolvedInfo] = useState(null);
  const [resolvingAddress, setResolvingAddress] = useState(false);
  const [nearbyPlaces, setNearbyPlaces] = useState([]);

  // Browser geolocation state
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState('');
  const [gpsLocation, setGpsLocation] = useState(null);

  // Map camera flyTo target
  const [flyTarget, setFlyTarget] = useState(null);

  useEffect(() => {
    if (
      focusCoordinates &&
      isValidCoordinates(focusCoordinates.latitude, focusCoordinates.longitude)
    ) {
      setFlyTarget({
        lat: Number(focusCoordinates.latitude),
        lng: Number(focusCoordinates.longitude),
        zoom: focusCoordinates.zoom || 15,
        nonce: focusCoordinates.nonce || Date.now(),
      });
    }
  }, [focusCoordinates]);
  const mapInstanceRef = useRef(null);
  const searchContainerRef = useRef(null);
  const reverseAbortRef = useRef(null);

  // Latest callback refs to avoid stale closures inside async handlers
  const callbacksRef = useRef({
    onLocationChange,
    onAddressChange,
    onCurrentLocation,
    onSearchAreaSelect,
  });
  useEffect(() => {
    callbacksRef.current = {
      onLocationChange,
      onAddressChange,
      onCurrentLocation,
      onSearchAreaSelect,
    };
  }, [onLocationChange, onAddressChange, onCurrentLocation, onSearchAreaSelect]);

  const pickerCoords = useMemo(() => {
    if (isValidCoordinates(latitude, longitude)) {
      return {
        lat: normalizeCoordinate(latitude),
        lng: normalizeCoordinate(longitude),
      };
    }
    return null;
  }, [latitude, longitude]);

  const initialCenter = useMemo(() => {
    if (pickerCoords) return [pickerCoords.lat, pickerCoords.lng];
    if (isValidCoordinates(userLocation?.latitude, userLocation?.longitude)) {
      return [Number(userLocation.latitude), Number(userLocation.longitude)];
    }
    if (routePair?.pickup && isValidCoordinates(routePair.pickup.latitude, routePair.pickup.longitude)) {
      return [Number(routePair.pickup.latitude), Number(routePair.pickup.longitude)];
    }
    const firstValid = listings.find((l) => isValidCoordinates(l.latitude, l.longitude));
    if (firstValid) return [Number(firstValid.latitude), Number(firstValid.longitude)];
    return DEFAULT_CENTER;
    // Intentionally compute initial center once for MapContainer mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Close search dropdown when clicking outside
  useEffect(() => {
    const handleOutside = (e) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Cleanup any pending reverse geocode on unmount
  useEffect(() => {
    return () => {
      reverseAbortRef.current?.abort();
    };
  }, []);

  const biasPoint = useMemo(() => {
    if (gpsLocation) return { lat: gpsLocation.latitude, lng: gpsLocation.longitude };
    if (pickerCoords) return pickerCoords;
    if (isValidCoordinates(userLocation?.latitude, userLocation?.longitude)) {
      return { lat: Number(userLocation.latitude), lng: Number(userLocation.longitude) };
    }
    return { lat: DEFAULT_CENTER[0], lng: DEFAULT_CENTER[1] };
  }, [gpsLocation, pickerCoords, userLocation]);

  // Debounced real location autocomplete search
  useEffect(() => {
    if (!enableSearch) return;
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setSearching(false);
      setSearchError('');
      setActiveIndex(-1);
      return;
    }

    const controller = new AbortController();
    setSearching(true);
    setSearchError('');

    const timer = setTimeout(async () => {
      try {
        const results = await searchLocations(trimmed, {
          biasLat: biasPoint.lat,
          biasLng: biasPoint.lng,
          limit: 6,
          signal: controller.signal,
        });
        setSuggestions(results);
        setShowDropdown(true);
        setActiveIndex(results.length > 0 ? 0 : -1);
      } catch (err) {
        if (err.name === 'AbortError') return;
        setSuggestions([]);
        setSearchError(err.message || 'Could not search locations right now. Please try again.');
        setShowDropdown(true);
      } finally {
        if (!controller.signal.aborted) {
          setSearching(false);
        }
      }
    }, 340);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery, enableSearch, biasPoint.lat, biasPoint.lng]);

  const runReverseLookup = useCallback(
    async (lat, lng, { syncAddress = false } = {}) => {
      reverseAbortRef.current?.abort();
      const controller = new AbortController();
      reverseAbortRef.current = controller;

      setResolvingAddress(true);
      try {
        const [resolved, nearby] = await Promise.all([
          reverseGeocode(lat, lng, { signal: controller.signal }),
          enableNearbyPlaces
            ? fetchNearbyLandmarks(lat, lng, { limit: 4, signal: controller.signal })
            : Promise.resolve([]),
        ]);

        if (controller.signal.aborted) return null;
        if (resolved) {
          setResolvedInfo(resolved);
          if (syncAddress && resolved.fullAddress) {
            callbacksRef.current.onAddressChange?.(resolved.fullAddress, resolved);
          }
        }
        if (enableNearbyPlaces) {
          setNearbyPlaces(nearby || []);
        }
        return resolved;
      } catch (err) {
        if (err.name !== 'AbortError') {
          setResolvedInfo(null);
        }
        return null;
      } finally {
        if (!controller.signal.aborted) {
          setResolvingAddress(false);
        }
      }
    },
    [enableNearbyPlaces]
  );

  const handleManualPick = useCallback(
    async (lat, lng) => {
      if (!isValidCoordinates(lat, lng)) return;
      const nLat = normalizeCoordinate(lat);
      const nLng = normalizeCoordinate(lng);
      setGeoError('');
      callbacksRef.current.onLocationChange?.(nLat, nLng, null);
      const resolved = await runReverseLookup(nLat, nLng, { syncAddress: true });
      if (resolved) {
        callbacksRef.current.onLocationChange?.(nLat, nLng, resolved);
      }
    },
    [runReverseLookup]
  );

  const handleSelectSuggestion = useCallback(
    (item) => {
      if (!item || !isValidCoordinates(item.latitude, item.longitude)) return;
      setShowDropdown(false);
      setSearchError('');
      setSearchQuery(item.fullAddress || item.name);
      setResolvedInfo(item);
      setFlyTarget({
        lat: item.latitude,
        lng: item.longitude,
        zoom: 16,
        nonce: Date.now(),
      });

      if (mode === 'picker') {
        callbacksRef.current.onLocationChange?.(item.latitude, item.longitude, item);
        callbacksRef.current.onAddressChange?.(item.fullAddress || item.name, item);
        if (enableNearbyPlaces) {
          fetchNearbyLandmarks(item.latitude, item.longitude, { limit: 4 }).then(setNearbyPlaces);
        }
      } else {
        callbacksRef.current.onSearchAreaSelect?.(item);
      }
    },
    [mode, enableNearbyPlaces]
  );

  const handleCurrentLocation = useCallback(() => {
    setGeoError('');

    const isLocalhost =
      typeof window !== 'undefined' &&
      ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);
    if (typeof window !== 'undefined' && !window.isSecureContext && !isLocalhost) {
      setGeoError(
        'Current location requires a secure HTTPS connection. Please search or click the map instead.'
      );
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoError('Geolocation is not supported by your browser.');
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const lat = normalizeCoordinate(position.coords.latitude);
        const lng = normalizeCoordinate(position.coords.longitude);
        const accuracy = Number.isFinite(position.coords.accuracy)
          ? Math.round(position.coords.accuracy)
          : null;

        if (!isValidCoordinates(lat, lng)) {
          setGeoError('Received invalid location coordinates from browser.');
          setLocating(false);
          return;
        }

        const gpsPoint = { latitude: lat, longitude: lng, accuracy };
        setGpsLocation(gpsPoint);
        setFlyTarget({ lat, lng, zoom: 16, nonce: Date.now() });

        if (mode === 'picker') {
          callbacksRef.current.onLocationChange?.(lat, lng, null);
        }

        const resolved = await runReverseLookup(lat, lng, {
          syncAddress: mode === 'picker',
        });

        if (mode === 'picker' && resolved) {
          callbacksRef.current.onLocationChange?.(lat, lng, resolved);
        }

        callbacksRef.current.onCurrentLocation?.({
          ...gpsPoint,
          address: resolved?.fullAddress || '',
          locality: resolved?.locality || '',
          city: resolved?.city || '',
          resolved,
        });

        setLocating(false);
      },
      (error) => {
        let message = 'Unable to detect your current location.';
        if (error.code === 1) {
          message =
            'Location permission denied. Allow location access in your browser site settings or search your area above.';
        } else if (error.code === 2) {
          message =
            'Your current location is unavailable right now. Check GPS/Wi-Fi or search your area above.';
        } else if (error.code === 3) {
          message = 'Location request timed out. Please try again or search your area above.';
        }
        setGeoError(message);
        setLocating(false);
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 30000,
      }
    );
  }, [mode, runReverseLookup]);

  const handleSearchKeyDown = (e) => {
    if (!showDropdown || suggestions.length === 0) {
      if (e.key === 'Escape') setShowDropdown(false);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (e.key === 'Enter' && activeIndex >= 0 && suggestions[activeIndex]) {
      e.preventDefault();
      handleSelectSuggestion(suggestions[activeIndex]);
    } else if (e.key === 'Escape') {
      setShowDropdown(false);
    }
  };

  // Determine reference point for distance calculations inside popups
  const distanceReference = useMemo(() => {
    if (gpsLocation) return gpsLocation;
    if (isValidCoordinates(userLocation?.latitude, userLocation?.longitude)) {
      return {
        latitude: Number(userLocation.latitude),
        longitude: Number(userLocation.longitude),
      };
    }
    return null;
  }, [gpsLocation, userLocation]);

  // Determine points for auto-fitting bounds in browse or route mode
  const boundsPoints = useMemo(() => {
    if (mode === 'picker') return null;

    const pts = [];
    if (
      routePair?.pickup &&
      isValidCoordinates(routePair.pickup.latitude, routePair.pickup.longitude)
    ) {
      pts.push([Number(routePair.pickup.latitude), Number(routePair.pickup.longitude)]);
    }
    if (
      routePair?.dropoff &&
      isValidCoordinates(routePair.dropoff.latitude, routePair.dropoff.longitude)
    ) {
      pts.push([Number(routePair.dropoff.latitude), Number(routePair.dropoff.longitude)]);
    }
    listings.forEach((item) => {
      if (isValidCoordinates(item.latitude, item.longitude)) {
        pts.push([Number(item.latitude), Number(item.longitude)]);
      }
    });
    if (
      isValidCoordinates(userLocation?.latitude, userLocation?.longitude) &&
      mode !== 'route'
    ) {
      pts.push([Number(userLocation.latitude), Number(userLocation.longitude)]);
    }
    return pts;
  }, [mode, routePair, listings, userLocation]);

  const routeMetrics = useMemo(() => {
    if (
      mode !== 'route' ||
      !routePair?.pickup ||
      !routePair?.dropoff ||
      !isValidCoordinates(routePair.pickup.latitude, routePair.pickup.longitude) ||
      !isValidCoordinates(routePair.dropoff.latitude, routePair.dropoff.longitude)
    ) {
      return null;
    }
    const km = calculateDistanceKm(
      routePair.pickup.latitude,
      routePair.pickup.longitude,
      routePair.dropoff.latitude,
      routePair.dropoff.longitude
    );
    const mins = estimateTravelMinutes(km);
    return { km, mins };
  }, [mode, routePair]);

  const activeProvider =
    TILE_PROVIDERS[tileMode] || TILE_PROVIDERS.voyager || TILE_PROVIDERS.osm;

  const pickerIcon = useMemo(() => createPickerPinIcon(), []);
  const gpsIcon = useMemo(() => createCurrentLocationIcon(), []);
  const savedHomeIcon = useMemo(
    () => createSavedHomeIcon(userLocation?.label || 'Your Location'),
    [userLocation?.label]
  );

  const handleTileError = useCallback(() => {
    tileFailureCountRef.current += 1;
    if (tileFailureCountRef.current >= 4 && tileMode === 'voyager') {
      setTileMode('osm');
    }
  }, [tileMode]);

  return (
    <div className="space-y-2.5">
      {/* Top Toolbar: Real Location Search + Current Location Button */}
      {(enableSearch || enableCurrentLocation) && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {enableSearch && (
            <div ref={searchContainerRef} className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setShowDropdown(true);
                }}
                onFocus={() => {
                  if (suggestions.length > 0 || searchError || searchQuery.trim().length >= 2) {
                    setShowDropdown(true);
                  }
                }}
                onKeyDown={handleSearchKeyDown}
                placeholder={searchPlaceholder}
                aria-label="Search location"
                aria-autocomplete="list"
                className="input-field pl-10 pr-9 text-xs sm:text-sm"
              />
              {searching ? (
                <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-forest-600" />
              ) : (
                searchQuery && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setSearchQuery('');
                      setSuggestions([]);
                      setSearchError('');
                      setShowDropdown(false);
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-charcoal"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )
              )}

              {/* Autocomplete Suggestions Dropdown */}
              {showDropdown && searchQuery.trim().length >= 2 && (
                <div className="absolute left-0 right-0 top-full z-[1200] mt-1.5 max-h-72 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-[#15201B]">
                  {searchError ? (
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-rose-50 px-3 py-2.5 text-xs text-rose-700">
                      <span className="inline-flex items-center gap-1.5">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        {searchError}
                      </span>
                    </div>
                  ) : searching && suggestions.length === 0 ? (
                    <div className="flex items-center gap-2 px-3 py-3 text-xs text-slate-500">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-forest-600" />
                      Searching addresses &amp; landmarks...
                    </div>
                  ) : suggestions.length === 0 ? (
                    <div className="px-3 py-3 text-xs text-slate-500">
                      No matching places found for "{searchQuery.trim()}". Try a nearby sector,
                      road, city, or 6-digit PIN code.
                    </div>
                  ) : (
                    <ul role="listbox" className="space-y-0.5">
                      {suggestions.map((item, idx) => (
                        <li key={item.id}>
                          <button
                            type="button"
                            role="option"
                            aria-selected={idx === activeIndex}
                            onClick={() => handleSelectSuggestion(item)}
                            className={`flex w-full items-start gap-2.5 rounded-xl px-3 py-2 text-left transition ${
                              idx === activeIndex
                                ? 'bg-forest-50 text-charcoal dark:bg-forest-900/40'
                                : 'hover:bg-slate-50 dark:hover:bg-[#1D2C25]'
                            }`}
                          >
                            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-forest-600" />
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-xs font-bold text-charcoal">
                                {item.name}
                              </div>
                              {item.secondary && (
                                <div className="truncate text-[11px] text-slate-500">
                                  {item.secondary}
                                </div>
                              )}
                            </div>
                            {item.postcode && (
                              <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                {item.postcode}
                              </span>
                            )}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}

          {enableCurrentLocation && (
            <button
              type="button"
              onClick={handleCurrentLocation}
              disabled={locating}
              className="btn-secondary shrink-0 border-forest-200 bg-forest-50/70 px-3.5 py-2.5 text-xs font-bold text-forest-700 hover:border-forest-400 hover:bg-forest-100/70 dark:border-forest-800 dark:bg-forest-950/60 dark:text-forest-300"
            >
              {locating ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {t('map.locating')}
                </>
              ) : gpsLocation ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5" />
                  {t('map.refreshLocation')}
                </>
              ) : (
                <>
                  <LocateFixed className="h-3.5 w-3.5" />
                  {t('map.useCurrentLocation')}
                </>
              )}
            </button>
          )}
        </div>
      )}

      {/* Geolocation Error Banner */}
      {geoError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{geoError}</span>
          </div>
          <button
            type="button"
            onClick={() => setGeoError('')}
            className="shrink-0 text-[11px] font-bold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Map Viewport Container */}
      <div
        className={`relative w-full overflow-hidden rounded-2xl border border-slate-200/90 ${
  transparentSurface ? 'bg-transparent' : 'bg-slate-100'
} shadow-sm dark:border-slate-700 ${heightClass}`}
      >
        <MapContainer
          center={initialCenter}
          zoom={mode === 'picker' ? 14 : 12}
          zoomControl={false}
          scrollWheelZoom={true}
          className="h-full w-full"
        >
          <ZoomControl position="bottomright" />

          <TileLayer
            key={activeProvider.id}
            url={activeProvider.url}
            attribution={activeProvider.attribution}
            subdomains={activeProvider.subdomains}
            maxZoom={19}
            opacity={tileOpacity}
            eventHandlers={{
              tileerror: handleTileError,
            }}
          />

          <MapLifecycleController
            flyTarget={flyTarget}
            boundsPoints={boundsPoints}
            autoFitBounds={mode === 'route' || (mode !== 'picker' && !flyTarget)}
            onMapReady={(m) => {
              mapInstanceRef.current = m;
            }}
          />

          <PickerClickHandler enabled={mode === 'picker'} onPick={handleManualPick} />

          {/* Current Browser GPS Location Marker + Accuracy Circle */}
          {gpsLocation && isValidCoordinates(gpsLocation.latitude, gpsLocation.longitude) && (
            <>
              {gpsLocation.accuracy && gpsLocation.accuracy <= 5000 && (
                <Circle
                  center={[gpsLocation.latitude, gpsLocation.longitude]}
                  radius={gpsLocation.accuracy}
                  pathOptions={{
                    color: '#2563EB',
                    fillColor: '#3B82F6',
                    fillOpacity: 0.14,
                    weight: 1.5,
                    opacity: 0.45,
                  }}
                />
              )}
              <Marker
                position={[gpsLocation.latitude, gpsLocation.longitude]}
                icon={gpsIcon}
                zIndexOffset={900}
              >
                <Popup>
                  <div className="min-w-[180px] space-y-1">
                    <div className="text-xs font-extrabold text-sky-700">
                      {t('map.yourCurrentLocation')}
                    </div>
                    {resolvedInfo?.fullAddress && (
                      <div className="text-[11px] text-slate-600">{resolvedInfo.fullAddress}</div>
                    )}
                    {gpsLocation.accuracy && (
                      <div className="text-[10px] font-medium text-slate-400">
                        {t('map.accuracyMeters', { m: gpsLocation.accuracy })}
                      </div>
                    )}
                  </div>
                </Popup>
              </Marker>
            </>
          )}

          {/* Saved Profile / Organization Marker (browse mode) */}
          {mode === 'browse' &&
            isValidCoordinates(userLocation?.latitude, userLocation?.longitude) && (
              <Marker
                position={[Number(userLocation.latitude), Number(userLocation.longitude)]}
                icon={savedHomeIcon}
                zIndexOffset={700}
              >
                <Popup>
                  <div className="min-w-[170px] space-y-1">
                    <div className="text-xs font-extrabold text-charcoal">
                      {userLocation.label || t('map.savedLocation')}
                    </div>
                    {userLocation.address && (
                      <div className="text-[11px] text-slate-500">{userLocation.address}</div>
                    )}
                  </div>
                </Popup>
              </Marker>
            )}

          {/* Draggable Picker Pin (picker mode) */}
          {mode === 'picker' && pickerCoords && (
            <Marker
              position={[pickerCoords.lat, pickerCoords.lng]}
              icon={pickerIcon}
              draggable={true}
              zIndexOffset={800}
              eventHandlers={{
                dragend(e) {
                  const latlng = e.target.getLatLng();
                  handleManualPick(latlng.lat, latlng.lng);
                },
              }}
            >
              <Popup>
                <div className="min-w-[190px] space-y-1">
                  <div className="text-xs font-extrabold text-forest-700">
                    {t('map.selectedPinLocation')}
                  </div>
                  <div className="text-[11px] text-slate-600">
                    {resolvedInfo?.fullAddress ||
                      address ||
                      formatCoordinates(pickerCoords.lat, pickerCoords.lng)}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {t('map.dragPinHint')}
                  </div>
                </div>
              </Popup>
            </Marker>
          )}

          {/* Volunteer / Delivery Route Layer (route mode) */}
          {mode === 'route' &&
            routePair?.pickup &&
            routePair?.dropoff &&
            isValidCoordinates(routePair.pickup.latitude, routePair.pickup.longitude) &&
            isValidCoordinates(routePair.dropoff.latitude, routePair.dropoff.longitude) && (
              <>
                <Polyline
                  positions={[
                    [Number(routePair.pickup.latitude), Number(routePair.pickup.longitude)],
                    [Number(routePair.dropoff.latitude), Number(routePair.dropoff.longitude)],
                  ]}
                  pathOptions={{
                    color: '#ffffff',
                    weight: 7,
                    opacity: 0.75,
                  }}
                />
                <Polyline
                  positions={[
                    [Number(routePair.pickup.latitude), Number(routePair.pickup.longitude)],
                    [Number(routePair.dropoff.latitude), Number(routePair.dropoff.longitude)],
                  ]}
                  pathOptions={{
                    color: '#176B4D',
                    weight: 4,
                    dashArray: '9 8',
                    opacity: 0.92,
                  }}
                />
                <Marker
                  position={[Number(routePair.pickup.latitude), Number(routePair.pickup.longitude)]}
                  icon={createRouteEndpointIcon({
                    type: 'pickup',
                    label: routePair.pickup.label || 'Pickup',
                  })}
                  zIndexOffset={800}
                >
                  <Popup>
                    <div className="min-w-[190px] space-y-1.5">
                      <div className="text-[10px] font-extrabold uppercase tracking-wider text-forest-700">
                        {t('map.pickupPoint')}
                      </div>
                      <div className="text-xs font-bold text-charcoal">
                        {routePair.pickup.label}
                      </div>
                      {routePair.pickup.address && (
                        <div className="text-[11px] text-slate-600">
                          {routePair.pickup.address}
                        </div>
                      )}
                      <a
                        href={buildDirectionsUrl(
                          routePair.pickup.latitude,
                          routePair.pickup.longitude
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-forest-700 hover:underline"
                      >
                        {t('common.directions')} <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </Popup>
                </Marker>

                <Marker
                  position={[
                    Number(routePair.dropoff.latitude),
                    Number(routePair.dropoff.longitude),
                  ]}
                  icon={createRouteEndpointIcon({
                    type: 'dropoff',
                    label: routePair.dropoff.label || 'Drop-off',
                  })}
                  zIndexOffset={800}
                >
                  <Popup>
                    <div className="min-w-[190px] space-y-1.5">
                      <div className="text-[10px] font-extrabold uppercase tracking-wider text-sky-700">
                        {t('map.dropoffDestination')}
                      </div>
                      <div className="text-xs font-bold text-charcoal">
                        {routePair.dropoff.label}
                      </div>
                      {routePair.dropoff.address && (
                        <div className="text-[11px] text-slate-600">
                          {routePair.dropoff.address}
                        </div>
                      )}
                      <a
                        href={buildDirectionsUrl(
                          routePair.dropoff.latitude,
                          routePair.dropoff.longitude
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-700 hover:underline"
                      >
                        {t('common.directions')} <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </Popup>
                </Marker>
              </>
            )}

          {/* Surplus Food Pickup Markers (browse mode) */}
          {mode === 'browse' &&
            listings.map((item) => {
              if (!isValidCoordinates(item.latitude, item.longitude)) return null;
              const urgency = getUrgencyMeta(item.expires_at, t);
              const isHighlighted = highlightedListingId === item.id;
              const distKm = distanceReference
                ? calculateDistanceKm(
                    distanceReference.latitude,
                    distanceReference.longitude,
                    item.latitude,
                    item.longitude
                  )
                : null;

              const pinIcon = createFoodListingIcon({
                color: urgency.markerColor,
                label: t('common.mealsCount', { count: item.servings_estimate }),
                highlighted: isHighlighted,
              });

              return (
                <Marker
                  key={item.id}
                  position={[Number(item.latitude), Number(item.longitude)]}
                  icon={pinIcon}
                  zIndexOffset={isHighlighted ? 850 : 500}
                >
                  <Popup>
                    <div className="min-w-[220px] max-w-[260px] space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="inline-flex items-center gap-1 text-[11px] font-extrabold"
                          style={{ color: urgency.markerColor }}
                        >
                          <Clock className="h-3 w-3" />
                          {urgency.label} &middot; {urgency.timeLeftText}
                        </span>
                        {distKm !== null && (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-charcoal">
                            {distKm} km
                          </span>
                        )}
                      </div>

                      <div>
                        <div className="text-sm font-extrabold leading-snug text-charcoal">
                          {item.title}
                        </div>
                        <div className="mt-0.5 text-xs font-medium text-slate-600">
                          {item.provider?.organization_name || t('common.foodProvider')} &middot;{' '}
                          <span className="font-bold text-forest-700">
                            {t('common.servingsCount', { count: item.servings_estimate })}
                          </span>
                        </div>
                      </div>

                      <div className="text-[11px] leading-snug text-slate-500">
                        {item.pickup_address}
                      </div>

                      {item.pickup_instructions && (
                        <div className="rounded-lg bg-slate-50 px-2 py-1 text-[10px] italic text-slate-600">
                          {item.pickup_instructions}
                        </div>
                      )}

                      <div className="flex items-center gap-2 pt-1">
                        {onSelectListing && ['available', 'requested'].includes(item.status) && (
                          <button
                            type="button"
                            onClick={() => onSelectListing(item)}
                            className="flex-1 rounded-lg bg-forest-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-forest-700"
                          >
                            {t('map.requestFood')}
                          </button>
                        )}
                        <a
                          href={buildDirectionsUrl(item.latitude, item.longitude)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-charcoal hover:bg-slate-50"
                        >
                          <Navigation className="h-3 w-3 text-forest-600" />
                          {t('common.directions')}
                        </a>
                      </div>
                    </div>
                  </Popup>
                </Marker>
              );
            })}
        </MapContainer>

        {/* Top-Right Map Style Toggle (Clean Voyager vs OSM Streets) */}
        {showStyleToggle && !CUSTOM_TILE_URL && Object.keys(TILE_PROVIDERS).length > 1 && (
          <div className="absolute right-3 top-3 z-[500] inline-flex items-center rounded-xl border border-slate-200/90 bg-white/95 p-0.5 shadow-md backdrop-blur-sm">
            <Layers className="ml-2 mr-1 h-3.5 w-3.5 text-slate-500" />
            {Object.values(TILE_PROVIDERS).map((provider) => (
              <button
                key={provider.id}
                type="button"
                onClick={() => setTileMode(provider.id)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                  tileMode === provider.id
                    ? 'bg-forest-600 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {provider.id === 'voyager' ? t('map.cleanTile') : t('map.streetsTile')}
              </button>
            ))}
          </div>
        )}

        {/* Top-Left Route Metrics Pill (route mode) */}
        {mode === 'route' && routeMetrics && (
          <div className="absolute left-3 top-3 z-[500] inline-flex items-center gap-2 rounded-xl border border-slate-200/90 bg-white/95 px-3 py-1.5 text-xs font-bold text-charcoal shadow-md backdrop-blur-sm">
            <Navigation className="h-3.5 w-3.5 text-forest-600" />
            <span>{routeMetrics.km} {t('common.km')}</span>
            <span className="text-slate-300">&bull;</span>
            <span className="text-forest-700">{t('map.minDrive', { mins: routeMetrics.mins })}</span>
          </div>
        )}
      </div>

      {/* Picker Footer: Selected Address, Coordinates & Nearby Landmarks */}
      {mode === 'picker' && (
        <div className="rounded-xl border border-slate-200/80 bg-canvas px-3.5 py-2.5 text-xs dark:border-slate-700 dark:bg-[#101A16]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-start gap-2">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-forest-600" />
              <div className="min-w-0">
                {resolvingAddress ? (
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-500">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    {t('map.lookingUpAddress')}
                  </span>
                ) : (
                  <span className="font-semibold text-charcoal">
                    {resolvedInfo?.fullAddress ||
                      address ||
                      t('map.clickMapHint')}
                  </span>
                )}
              </div>
            </div>
            <span className="shrink-0 rounded-md bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200 dark:bg-[#15201B] dark:text-slate-300 dark:ring-slate-700">
              {pickerCoords
                ? formatCoordinates(pickerCoords.lat, pickerCoords.lng)
                : t('map.noPinSelected')}
            </span>
          </div>

          {enableNearbyPlaces && nearbyPlaces.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-slate-200/70 pt-2 dark:border-slate-800">
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <Sparkles className="h-3 w-3 text-forest-600" />
                {t('map.nearby')}
              </span>
              {nearbyPlaces.map((place) => (
                <button
                  key={place.id}
                  type="button"
                  onClick={() => handleSelectSuggestion(place)}
                  className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-600 transition hover:border-forest-400 hover:text-forest-700 dark:border-slate-700 dark:bg-[#15201B] dark:text-slate-300"
                >
                  {place.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
