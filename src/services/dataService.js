import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  CO2_FACTOR_PER_MEAL,
  buildCo2ImpactFromCompletedListings,
  estimateCo2PreventedKg,
} from '../config/impact';
import {
  DEMO_PROFILES,
  DEMO_LISTINGS,
  DEMO_REQUESTS,
  DEMO_DELIVERIES,
  DEMO_LOGS,
  DEMO_VERIFICATION_EVENTS,
  DEMO_NOTIFICATIONS,
  DEMO_COMMUNITY_REPORTS,
  DEMO_COMMUNITY_ALLOCATIONS,
} from '../data/demoSeed';
import {
  calculateDistanceKm,
  compressImageToDataUrl,
  isValidCoordinates,
  getProfileCapabilities,
  hasCapability,
  getDeliveryStatus,
  getImageComparisonStatus,
  formatDeliveryCode,
} from '../utils/formatters';
import {
  validateVerificationImage,
  compareDeliveryImagesClient,
} from '../utils/imageSimilarity';

const DEMO_STORAGE_KEY = 'foodbridge_demo_v1';
const DEMO_SESSION_KEY = 'foodbridge_demo_user_id';

function normalizeDemoProfile(profile) {
  if (!profile) return null;
  return {
    ...profile,
    capabilities: getProfileCapabilities(profile),
  };
}

function isMissingCapabilitiesTableError(err) {
  if (!err) return false;
  if (['42P01', 'PGRST205'].includes(err.code)) return true;
  const msg = String(err.message || '').toLowerCase();
  return (
    msg.includes('user_capabilities') &&
    (msg.includes('schema cache') ||
      msg.includes('does not exist') ||
      msg.includes('not found'))
  );
}

function isMissingRpcError(err, fnName = '') {
  if (!err) return false;
  if (['PGRST202', '42883'].includes(err.code)) return true;
  const msg = String(err.message || '').toLowerCase();
  return (
    (fnName ? msg.includes(fnName.toLowerCase()) : true) &&
    (msg.includes('could not find the function') || msg.includes('does not exist'))
  );
}

function formatListingPermissionError(err) {
  if (!err) return new Error('Food listing operation failed.');
  const msg = String(err.message || '').toLowerCase();
  if (err.code === '42501' || msg.includes('permission denied for table food_listings')) {
    if (msg.includes('permission denied for table food_listings')) {
      return new Error(
        'permission denied for table food_listings — Run supabase/migrations/20261211_fix_verification_and_food_listings_permissions.sql in the Supabase SQL Editor to grant table privileges and update RLS policies.'
      );
    }
    if (msg.includes('row-level security')) {
      return new Error(
        'Permission denied by database security policy: only admin-verified Food Providers can create or modify their own food listings.'
      );
    }
  }
  return err instanceof Error ? err : new Error(err.message || 'Food listing operation failed.');
}

async function getAuthenticatedSessionUser() {
  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (session?.user) return session.user;

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError) throw userError;
  if (!user) {
    throw new Error('Your session has expired. Please sign in again.');
  }
  return user;
}

async function enrichSupabaseListingsWithProviders(rows = []) {
  if (!rows.length) return rows;
  const providerIds = Array.from(
    new Set(rows.map((r) => r.provider_id).filter(Boolean))
  );
  if (!providerIds.length) return rows;

  const { data: summaries, error } = await supabase.rpc('get_public_org_summaries', {
    org_ids: providerIds,
  });

  if (error) {
    if (isMissingRpcError(error, 'get_public_org_summaries')) {
      return rows;
    }
    return rows;
  }

  const map = new Map((summaries || []).map((s) => [s.id, s]));
  return rows.map((row) => ({
    ...row,
    provider: map.get(row.provider_id) || row.provider || null,
  }));
}

async function enrichSupabaseParticipantMaps(ids = []) {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  if (!uniqueIds.length) return new Map();

  const { data, error } = await supabase.rpc('get_participant_profiles', {
    target_ids: uniqueIds,
  });
  if (error) {
    return new Map();
  }
  return new Map((data || []).map((p) => [p.id, p]));
}

function formatCapabilityError(err) {
  if (isMissingCapabilitiesTableError(err)) {
    return new Error(
      "Database migration required: table 'public.user_capabilities' was not found in the Supabase schema cache. Run supabase/migrations/20261211_fix_verification_and_food_listings_permissions.sql in the Supabase SQL Editor (including NOTIFY pgrst, 'reload schema') and try again."
    );
  }
  const msg = String(err?.message || '').toLowerCase();
  if (
    err?.code === '42501' ||
    msg.includes('row-level security') ||
    msg.includes('permission denied')
  ) {
    return new Error(
      'Permission denied while activating this capability. Confirm your account is active and user_capabilities RLS policies are applied.'
    );
  }
  if (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed')
  ) {
    return new Error(
      'Network error communicating with Supabase. Please check your connection and try again.'
    );
  }
  return err instanceof Error ? err : new Error('Could not update capabilities.');
}

async function fetchSupabaseProfileWithCapabilities(userId) {
  const { data: profile, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single();
  if (error) throw error;

  const { data: capRows, error: capError } = await supabase
    .from('user_capabilities')
    .select('capability')
    .eq('user_id', userId);

  if (capError) {
    if (isMissingCapabilitiesTableError(capError)) {
      return {
        ...profile,
        capabilities: [profile.role],
        capabilitySchemaMissing: true,
      };
    }
    throw formatCapabilityError(capError);
  }

  const caps = new Set([profile.role]);
  for (const row of capRows || []) {
    if (row.capability) caps.add(row.capability);
  }
  return {
    ...profile,
    capabilities: Array.from(caps),
    capabilitySchemaMissing: false,
  };
}

function uid(prefix = 'id') {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeDemoDelivery(del) {
  if (!del) return del;
  return {
    ...del,
    delivery_code: formatDeliveryCode(del),
    delivery_status: getDeliveryStatus(del),
    image_comparison_status: getImageComparisonStatus(del),
    rider_photo_path: del.rider_photo_path || null,
    ngo_photo_path: del.ngo_photo_path || null,
    rider_verified_at: del.rider_verified_at || null,
    ngo_verified_at: del.ngo_verified_at || null,
    ngo_verified_by: del.ngo_verified_by || null,
    similarity_score: del.similarity_score ?? null,
    comparison_details: del.comparison_details || null,
    comparison_completed_at: del.comparison_completed_at || null,
    admin_reviewed_by: del.admin_reviewed_by || null,
    admin_reviewed_at: del.admin_reviewed_at || null,
    admin_review_notes: del.admin_review_notes || null,
  };
}

function loadDemoDb() {
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.profiles && parsed?.listings) {
        return {
          ...parsed,
          deliveries: (parsed.deliveries || []).map(normalizeDemoDelivery),
          verificationEvents:
            parsed.verificationEvents || structuredClone(DEMO_VERIFICATION_EVENTS),
          notifications: parsed.notifications || structuredClone(DEMO_NOTIFICATIONS),
          communityReports:
            parsed.communityReports || structuredClone(DEMO_COMMUNITY_REPORTS),
          communityAllocations:
            parsed.communityAllocations || structuredClone(DEMO_COMMUNITY_ALLOCATIONS),
          verificationSettings: parsed.verificationSettings || {
            similarity_threshold: 70,
          },
        };
      }
    }
  } catch {
    // Fall back to fresh seed
  }
  const initial = {
    profiles: structuredClone(DEMO_PROFILES),
    listings: structuredClone(DEMO_LISTINGS),
    requests: structuredClone(DEMO_REQUESTS),
    deliveries: structuredClone(DEMO_DELIVERIES).map(normalizeDemoDelivery),
    logs: structuredClone(DEMO_LOGS),
    verificationEvents: structuredClone(DEMO_VERIFICATION_EVENTS),
    notifications: structuredClone(DEMO_NOTIFICATIONS),
    communityReports: structuredClone(DEMO_COMMUNITY_REPORTS),
    communityAllocations: structuredClone(DEMO_COMMUNITY_ALLOCATIONS),
    verificationSettings: { similarity_threshold: 70 },
  };
  saveDemoDb(initial);
  return initial;
}

function saveDemoDb(db) {
  localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(db));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('foodbridge:demo-updated'));
  }
}

function enrichListing(listing, profiles) {
  const provider = profiles.find((p) => p.id === listing.provider_id) || null;
  const allocated = Number(listing.allocated_quantity || 0);
  const servings = Number(listing.servings_estimate || 0);
  return {
    ...listing,
    distribution_type: listing.distribution_type || 'open_to_all',
    allocated_quantity: allocated,
    available_quantity:
      listing.available_quantity ?? Math.max(0, servings - allocated),
    provider,
  };
}

function normalizeSelfPickupRequest(req) {
  if (!req) return req;
  const isSelfPickup = req.delivery_preference === 'self_pickup';
  let pickupStatus = req.pickup_status ?? null;
  if (isSelfPickup && !pickupStatus) {
    if (req.status === 'approved') pickupStatus = 'pending_pickup';
    else if (req.status === 'completed') pickupStatus = 'completed';
    else if (['rejected', 'cancelled'].includes(req.status)) pickupStatus = 'cancelled';
  }
  return {
    ...req,
    request_id: req.id,
    food_listing_id: req.listing_id,
    ngo_user_id: req.ngo_id,
    pickup_status: pickupStatus,
    image_verification_status: req.image_verification_status || 'pending',
    ngo_pickup_image_url: req.ngo_pickup_image_url || null,
    verified_at: req.verified_at || null,
    verification_result: req.verification_result || null,
  };
}

function enrichRequest(req, db) {
  const normalized = normalizeSelfPickupRequest(req);
  const listing = db.listings.find((l) => l.id === normalized.listing_id) || null;
  const ngo = db.profiles.find((p) => p.id === normalized.ngo_id) || null;
  const provider = listing
    ? db.profiles.find((p) => p.id === listing.provider_id) || null
    : null;
  const rawDelivery = db.deliveries.find((d) => d.request_id === normalized.id) || null;
  const delivery = rawDelivery ? normalizeDemoDelivery(rawDelivery) : null;
  const volunteer = delivery?.volunteer_id
    ? db.profiles.find((p) => p.id === delivery.volunteer_id) || null
    : null;
  return {
    ...normalized,
    listing: listing ? { ...listing, provider } : null,
    ngo,
    delivery: delivery ? { ...delivery, volunteer } : null,
  };
}

function enrichDelivery(del, db) {
  const normalized = normalizeDemoDelivery(del);
  const listing = db.listings.find((l) => l.id === normalized.listing_id) || null;
  const request = db.requests.find((r) => r.id === normalized.request_id) || null;
  const provider = db.profiles.find((p) => p.id === normalized.provider_id) || null;
  const ngo = db.profiles.find((p) => p.id === normalized.ngo_id) || null;
  const volunteer = normalized.volunteer_id
    ? db.profiles.find((p) => p.id === normalized.volunteer_id) || null
    : null;
  return { ...normalized, listing, request, provider, ngo, volunteer };
}

export const dataService = {
  isLiveBackend: isSupabaseConfigured,

  // ---------------------------------------------------------------------------
  // DEMO UTILITIES
  // ---------------------------------------------------------------------------
  resetDemoData() {
    const fresh = {
      profiles: structuredClone(DEMO_PROFILES),
      listings: structuredClone(DEMO_LISTINGS),
      requests: structuredClone(DEMO_REQUESTS),
      deliveries: structuredClone(DEMO_DELIVERIES).map(normalizeDemoDelivery),
      logs: structuredClone(DEMO_LOGS),
      verificationEvents: structuredClone(DEMO_VERIFICATION_EVENTS),
      notifications: structuredClone(DEMO_NOTIFICATIONS),
      verificationSettings: { similarity_threshold: 70 },
    };
    saveDemoDb(fresh);
    return fresh;
  },

  getDemoPersonas() {
    const db = loadDemoDb();
    return db.profiles
      .filter((p) =>
        [
          'demo-provider-1',
          'demo-ngo-1',
          'demo-volunteer-1',
          'demo-admin-1',
        ].includes(p.id)
      )
      .map(normalizeDemoProfile);
  },

  // ---------------------------------------------------------------------------
  // AUTHENTICATION & PROFILES
  // ---------------------------------------------------------------------------
  async getCurrentProfile() {
    if (isSupabaseConfigured) {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.user) return null;
      const {
        data: { user },
        error,
      } = await supabase.auth.getUser();
      if (error || !user) return null;
      return fetchSupabaseProfileWithCapabilities(user.id);
    }

    const demoId = localStorage.getItem(DEMO_SESSION_KEY);
    if (!demoId) return null;
    const db = loadDemoDb();
    return normalizeDemoProfile(db.profiles.find((p) => p.id === demoId) || null);
  },

  async signIn({ email, password }, captchaToken) {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
        options: { captchaToken },
      });

      if (error) throw error;
      return fetchSupabaseProfileWithCapabilities(data.user.id);
    }

    const db = loadDemoDb();
    const match = db.profiles.find(
      (p) => p.email.toLowerCase() === email.trim().toLowerCase()
    );

    if (!match) {
      throw new Error(
        'Demo account not found. Use one of the quick demo personas or create a new account.'
      );
    }

    localStorage.setItem(DEMO_SESSION_KEY, match.id);
    return normalizeDemoProfile(match);
  },

  async signInAsDemoPersona(profileId) {
    if (isSupabaseConfigured) {
      throw new Error('Quick demo switcher is disabled when connected to Supabase.');
    }
    const db = loadDemoDb();
    const profile = db.profiles.find((p) => p.id === profileId);
    if (!profile) throw new Error('Demo persona not found.');
    localStorage.setItem(DEMO_SESSION_KEY, profile.id);
    return normalizeDemoProfile(profile);
  },

    async signUp(payload, captchaToken) {
    const {
      email,
      password,
      full_name,
      organization_name,
      registration_number,
      role,
      phone,
      address,
      latitude,
      longitude,
    } = payload;

    const normalizedRegistrationNumber =
      typeof registration_number === 'string' && registration_number.trim()
        ? registration_number.trim()
        : null;

    if (isSupabaseConfigured) {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          captchaToken,
          data: {
            full_name,
            organization_name,
            registration_number: normalizedRegistrationNumber,
            role,
            phone,
            address,
            latitude,
            longitude,
          },
        },
      });
      if (error) throw error;
      if (!data.session) {
        return { needsEmailConfirmation: true, profile: null };
      }
      const profile = await fetchSupabaseProfileWithCapabilities(data.user.id);
      return { needsEmailConfirmation: false, profile };
    }

    const db = loadDemoDb();
    if (db.profiles.some((p) => p.email.toLowerCase() === email.toLowerCase())) {
      throw new Error('An account with this email already exists in Demo Mode.');
    }
    const safeRole = ['provider', 'ngo', 'volunteer'].includes(role) ? role : 'ngo';
    const newProfile = {
      id: uid(`demo-${safeRole}`),
      email,
      full_name,
      organization_name: organization_name || full_name,
      registration_number: normalizedRegistrationNumber,
      role: safeRole,
      capabilities: [safeRole],
      verification_status: safeRole === 'volunteer' ? 'verified' : 'pending',
      phone: phone || '',
      address: address || 'Indiranagar, Bengaluru',
      latitude: Number(latitude) || 12.9716,
      longitude: Number(longitude) || 77.5946,
      capacity_note: '',
      created_at: new Date().toISOString(),
    };
    db.profiles.unshift(newProfile);
    db.logs.unshift({
      id: uid('log'),
      actor_id: newProfile.id,
      action: 'user_registered',
      entity_type: 'profile',
      entity_id: newProfile.id,
      summary: `${newProfile.organization_name} registered as ${safeRole.toUpperCase()} (${newProfile.verification_status}).`,
      created_at: new Date().toISOString(),
    });
    saveDemoDb(db);
    localStorage.setItem(DEMO_SESSION_KEY, newProfile.id);
    return { needsEmailConfirmation: false, profile: normalizeDemoProfile(newProfile) };
  },

  async signOut() {
    if (isSupabaseConfigured) {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      return;
    }
    localStorage.removeItem(DEMO_SESSION_KEY);
  },

  async updateProfile(profileId, updates) {
    const cleanUpdates = { ...updates };
    if ('latitude' in cleanUpdates || 'longitude' in cleanUpdates) {
      if (!isValidCoordinates(cleanUpdates.latitude, cleanUpdates.longitude)) {
        throw new Error('Please choose a valid map location before saving.');
      }
      cleanUpdates.latitude = Number(cleanUpdates.latitude);
      cleanUpdates.longitude = Number(cleanUpdates.longitude);
    }

    if (isSupabaseConfigured) {
      const sessionUser = await getAuthenticatedSessionUser();
      if (sessionUser.id !== profileId) {
        throw new Error('You can only update your own profile.');
      }
      const { error } = await supabase
        .from('profiles')
        .update(cleanUpdates)
        .eq('id', sessionUser.id);
      if (error) throw error;
      return fetchSupabaseProfileWithCapabilities(sessionUser.id);
    }
    const db = loadDemoDb();
    const idx = db.profiles.findIndex((p) => p.id === profileId);
    if (idx === -1) throw new Error('Profile not found.');
    db.profiles[idx] = { ...db.profiles[idx], ...cleanUpdates };
    saveDemoDb(db);
    return normalizeDemoProfile(db.profiles[idx]);
  },

  async activateCapability(actorProfile, targetCapability) {
    if (!actorProfile?.id) {
      throw new Error('You must be signed in to activate a capability.');
    }
    if (!['provider', 'volunteer'].includes(actorProfile.role)) {
      throw new Error('Dual-role switching is only available for Food Providers and Riding Volunteers.');
    }
    if (!['provider', 'volunteer'].includes(targetCapability)) {
      throw new Error('Invalid capability requested.');
    }
    if (actorProfile.verification_status === 'rejected') {
      throw new Error('Rejected accounts cannot activate additional capabilities.');
    }
    if (hasCapability(actorProfile, targetCapability)) {
      return normalizeDemoProfile(actorProfile);
    }

    const label = targetCapability === 'provider' ? 'Food Provider' : 'Riding Savior';

    if (isSupabaseConfigured) {
      try {
        const sessionUser = await getAuthenticatedSessionUser();
        const { error: rpcError } = await supabase.rpc('activate_user_capability', {
          target_capability: targetCapability,
        });

        if (rpcError) {
          if (!isMissingRpcError(rpcError, 'activate_user_capability')) {
            throw formatCapabilityError(rpcError);
          }

          const { error: capError } = await supabase
            .from('user_capabilities')
            .insert({ user_id: sessionUser.id, capability: targetCapability });

          if (capError && capError.code !== '23505') {
            throw formatCapabilityError(capError);
          }

          await supabase.from('activity_logs').insert({
            actor_id: sessionUser.id,
            action: 'capability_activated',
            entity_type: 'profile',
            entity_id: sessionUser.id,
            summary: `${actorProfile.organization_name || actorProfile.full_name} activated ${label} capability.`,
          });
        }

        return await fetchSupabaseProfileWithCapabilities(sessionUser.id);
      } catch (err) {
        throw formatCapabilityError(err);
      }
    }

    const db = loadDemoDb();
    const idx = db.profiles.findIndex((p) => p.id === actorProfile.id);
    if (idx === -1) throw new Error('Profile not found.');
    const existingProfile = db.profiles[idx];
    const nextCaps = Array.from(
      new Set([...getProfileCapabilities(existingProfile), targetCapability])
    );
    const requiresProviderApproval =
      existingProfile.role === 'volunteer' &&
      targetCapability === 'provider' &&
      !hasCapability(existingProfile, 'provider');

    db.profiles[idx] = {
      ...existingProfile,
      capabilities: nextCaps,
      ...(requiresProviderApproval
        ? { verification_status: 'pending', rejection_reason: null }
        : {}),
    };
    db.logs.unshift({
      id: uid('log'),
      actor_id: actorProfile.id,
      action: 'capability_activated',
      entity_type: 'profile',
      entity_id: actorProfile.id,
      summary: `${actorProfile.organization_name || actorProfile.full_name} activated ${label} capability.${
        requiresProviderApproval ? ' Pending admin verification.' : ''
      }`,
      created_at: new Date().toISOString(),
    });
    saveDemoDb(db);
    return normalizeDemoProfile(db.profiles[idx]);
  },

  // ---------------------------------------------------------------------------
  // LISTINGS & STORAGE
  // ---------------------------------------------------------------------------
  async uploadFoodImage(file, userId) {
    if (!file) return null;

    if (isSupabaseConfigured) {
      const ext = file.name.split('.').pop() || 'jpg';
      const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from('food-images')
        .upload(path, file, { cacheControl: '3600', upsert: false });
      if (uploadError) throw uploadError;
      const { data } = supabase.storage.from('food-images').getPublicUrl(path);
      return data.publicUrl;
    }

    return compressImageToDataUrl(file, 720);
  },

  async listListings({ includeAll = true, ngoProfile = null } = {}) {
    if (isSupabaseConfigured) {
      let query = supabase
        .from('food_listings')
        .select('*')
        .order('created_at', { ascending: false });
      if (!includeAll) {
        query = query
          .eq('status', 'available')
          .eq('distribution_type', 'open_to_all');
      }
      const { data, error } = await query;
      if (error) throw formatListingPermissionError(error);
      let enriched = await enrichSupabaseListingsWithProviders(data || []);
      if (!includeAll && ngoProfile?.role === 'ngo') {
        if (!isValidCoordinates(ngoProfile.latitude, ngoProfile.longitude)) {
          return [];
        }
        enriched = enriched.filter((l) => {
          const dist = calculateDistanceKm(
            l.latitude,
            l.longitude,
            ngoProfile.latitude,
            ngoProfile.longitude
          );
          return dist !== null && dist <= 10.0;
        });
      }
      return enriched;
    }

    const db = loadDemoDb();
    let rows = db.listings.map((l) => enrichListing(l, db.profiles));
    if (!includeAll) {
      rows = rows.filter(
        (l) =>
          l.status === 'available' &&
          (l.distribution_type || 'open_to_all') === 'open_to_all'
      );
      if (ngoProfile?.role === 'ngo') {
        if (!isValidCoordinates(ngoProfile.latitude, ngoProfile.longitude)) {
          return [];
        }
        rows = rows.filter((l) => {
          const dist = calculateDistanceKm(
            l.latitude,
            l.longitude,
            ngoProfile.latitude,
            ngoProfile.longitude
          );
          return dist !== null && dist <= 10.0;
        });
      }
    }
    return rows.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  },

  async createListing(payload, actorProfile) {
    if (!hasCapability(actorProfile, 'provider')) {
      throw new Error('Activate Food Provider mode before publishing surplus food listings.');
    }
    if (actorProfile?.verification_status !== 'verified') {
      throw new Error('Only verified accounts can publish surplus food listings.');
    }
    if (!['raw', 'cooked'].includes(payload.food_preparation_type)) {
      throw new Error('Choose whether this batch contains Raw Food or Cooked Food before publishing.');
    }
    const distributionType = payload.distribution_type || 'open_to_all';
    if (!['community_care', 'open_to_all'].includes(distributionType)) {
      throw new Error('Please choose who can access this food batch (Community Care or Open to All).');
    }
    if (!isValidCoordinates(payload.latitude, payload.longitude)) {
      throw new Error('Please select a valid pickup location on the map.');
    }
    if (!(Number(payload.quantity_value) > 0) || !(Number(payload.servings_estimate) > 0)) {
      throw new Error('Quantity and servings estimate must be greater than zero.');
    }
    const expiresMs = new Date(payload.expires_at).getTime();
    if (!payload.expires_at || Number.isNaN(expiresMs)) {
      throw new Error('Please provide a valid expiry / safe pickup deadline.');
    }
    if (payload.prepared_at) {
      const preparedMs = new Date(payload.prepared_at).getTime();
      if (Number.isNaN(preparedMs) || expiresMs <= preparedMs) {
        throw new Error('Expiry time must be later than preparation time.');
      }
    }

    const { communityAllocations = [], ...restPayload } = payload;
    const servingsTotal = Number(restPayload.servings_estimate);

    if (distributionType === 'community_care') {
      if (!Array.isArray(communityAllocations) || communityAllocations.length === 0) {
        throw new Error('Select at least one Community Help report for a Community Care batch.');
      }
      const seenReports = new Set();
      let totalAlloc = 0;
      for (const alloc of communityAllocations) {
        if (!alloc?.community_report_id) {
          throw new Error('Invalid Community Help report selection.');
        }
        if (seenReports.has(alloc.community_report_id)) {
          throw new Error('Duplicate Community Help report selected in the same batch.');
        }
        seenReports.add(alloc.community_report_id);
        const qty = Number(alloc.allocated_quantity);
        if (!(qty > 0)) {
          throw new Error('Allocated servings for each selected report must be greater than zero.');
        }
        totalAlloc += qty;
      }
      if (totalAlloc > servingsTotal) {
        throw new Error(
          `Allocated servings (${totalAlloc}) exceed available batch servings (${servingsTotal}).`
        );
      }
    }

    const cleanPayload = {
      ...restPayload,
      distribution_type: distributionType,
      description: typeof restPayload.description === 'string' ? restPayload.description.trim() : '',
      quantity_value: Number(restPayload.quantity_value),
      servings_estimate: servingsTotal,
      allocated_quantity: 0,
      available_quantity: servingsTotal,
      prepared_at: restPayload.prepared_at || new Date().toISOString(),
      latitude: Number(restPayload.latitude),
      longitude: Number(restPayload.longitude),
    };

    if (isSupabaseConfigured) {
      const sessionUser = await getAuthenticatedSessionUser();
      const { data, error } = await supabase
        .from('food_listings')
        .insert({
          ...cleanPayload,
          provider_id: sessionUser.id,
          status: 'available',
        })
        .select('*')
        .single();
      if (error) throw formatListingPermissionError(error);

      if (distributionType === 'community_care' && communityAllocations.length > 0) {
        const { error: allocErr } = await supabase.rpc('create_community_care_allocations', {
          p_listing_id: data.id,
          p_allocations: communityAllocations.map((a) => ({
            community_report_id: a.community_report_id,
            allocated_quantity: Number(a.allocated_quantity),
          })),
        });
        if (allocErr) throw allocErr;
      }

      await supabase.from('activity_logs').insert({
        actor_id: sessionUser.id,
        action: 'listing_created',
        entity_type: 'food_listing',
        entity_id: data.id,
        summary: `${actorProfile.organization_name || actorProfile.full_name} listed ${cleanPayload.servings_estimate} meals (${cleanPayload.title}) [${distributionType === 'community_care' ? 'Community Care' : 'Open to All'}].`,
      });
      return { ...data, provider: actorProfile };
    }

    const db = loadDemoDb();
    const newListing = {
      id: uid('demo-listing'),
      provider_id: actorProfile.id,
      ...cleanPayload,
      prepared_at: cleanPayload.prepared_at || new Date().toISOString(),
      status: 'available',
      created_at: new Date().toISOString(),
    };
    db.listings.unshift(newListing);

    if (distributionType === 'community_care' && communityAllocations.length > 0) {
      this._applyDemoCommunityAllocations(db, newListing, communityAllocations, actorProfile);
    }

    // Generate distance-based priority notifications for eligible Riding Saviours in Demo Mode
    const riders = (db.profiles || []).filter(
      (p) =>
        p.id !== actorProfile.id &&
        p.verification_status !== 'rejected' &&
        hasCapability(p, 'volunteer') &&
        isValidCoordinates(p.latitude, p.longitude)
    );
    db.notifications = db.notifications || [];
    const nowIso = new Date().toISOString();
    for (const rider of riders) {
      const alreadyNotified = db.notifications.some(
        (n) =>
          n.recipient_id === rider.id &&
          n.listing_id === newListing.id &&
          n.type === 'nearby_surplus_priority'
      );
      if (alreadyNotified) continue;
      const dist = calculateDistanceKm(
        newListing.latitude,
        newListing.longitude,
        rider.latitude,
        rider.longitude
      );
      if (dist === null) continue;
      const newTier = distributionType === 'community_care' ? 0 : 1;
      const activeCountCloser = db.listings.filter((l) => {
        if (l.id === newListing.id) return false;
        if (!['available', 'requested', 'reserved'].includes(l.status)) return false;
        if (new Date(l.expires_at).getTime() <= Date.now()) return false;
        if (l.provider_id === rider.id) return false;
        const lTier = (l.distribution_type || 'open_to_all') === 'community_care' ? 0 : 1;
        if (lTier < newTier) return true;
        if (lTier > newTier) return false;
        const d = calculateDistanceKm(l.latitude, l.longitude, rider.latitude, rider.longitude);
        if (d === null) return false;
        return d < dist || (d === dist && new Date(l.created_at) < new Date(newListing.created_at));
      }).length;
      const priority = activeCountCloser + 1;
      db.notifications.unshift({
        id: uid('notif'),
        recipient_id: rider.id,
        listing_id: newListing.id,
        type: 'nearby_surplus_priority',
        distance_km: dist,
        priority_rank: priority,
        title:
          distributionType === 'community_care'
            ? `Community Help Priority #${priority} (${dist} km)`
            : `Priority #${priority} Pickup (${dist} km)`,
        message: `${actorProfile.organization_name || actorProfile.full_name} posted "${newListing.title}" (${newListing.servings_estimate} servings) at ${newListing.pickup_address} — ${dist} km away.`,
        is_read: false,
        created_at: nowIso,
      });
    }

    db.logs.unshift({
      id: uid('log'),
      actor_id: actorProfile.id,
      action: 'listing_created',
      entity_type: 'food_listing',
      entity_id: newListing.id,
      summary: `${actorProfile.organization_name || actorProfile.full_name} listed ${cleanPayload.servings_estimate} meals (${cleanPayload.title}) [${distributionType === 'community_care' ? 'Community Care' : 'Open to All'}].`,
      created_at: new Date().toISOString(),
    });
    saveDemoDb(db);
    return enrichListing(newListing, db.profiles);
  },

  async updateListing(listingId, updates, actorProfile) {
    if (
      actorProfile?.role !== 'admin' &&
      (!hasCapability(actorProfile, 'provider') ||
        actorProfile?.verification_status !== 'verified')
    ) {
      throw new Error('Only verified Food Providers can edit surplus food listings.');
    }

    const cleanUpdates = { ...updates };
    delete cleanUpdates.provider_id;

    if (
      'food_preparation_type' in cleanUpdates &&
      !['raw', 'cooked'].includes(cleanUpdates.food_preparation_type)
    ) {
      throw new Error('Choose whether this batch contains Raw Food or Cooked Food.');
    }

    if ('latitude' in cleanUpdates || 'longitude' in cleanUpdates) {
      if (!isValidCoordinates(cleanUpdates.latitude, cleanUpdates.longitude)) {
        throw new Error('Please select a valid pickup location on the map.');
      }
      cleanUpdates.latitude = Number(cleanUpdates.latitude);
      cleanUpdates.longitude = Number(cleanUpdates.longitude);
    }
    if ('expires_at' in cleanUpdates && 'prepared_at' in cleanUpdates && cleanUpdates.prepared_at) {
      const prepMs = new Date(cleanUpdates.prepared_at).getTime();
      const expMs = new Date(cleanUpdates.expires_at).getTime();
      if (!Number.isNaN(prepMs) && !Number.isNaN(expMs) && expMs <= prepMs) {
        throw new Error('Expiry time must be later than preparation time.');
      }
    }

    if (isSupabaseConfigured) {
      const sessionUser = await getAuthenticatedSessionUser();
      let query = supabase
        .from('food_listings')
        .update(cleanUpdates)
        .eq('id', listingId);
      if (actorProfile?.role !== 'admin') {
        query = query.eq('provider_id', sessionUser.id);
      }
      const { data, error } = await query.select('*').maybeSingle();
      if (error) throw formatListingPermissionError(error);
      if (!data) {
        throw new Error('You can only modify your own food listings.');
      }
      await supabase.from('activity_logs').insert({
        actor_id: sessionUser.id,
        action: 'listing_updated',
        entity_type: 'food_listing',
        entity_id: listingId,
        summary: `${actorProfile?.organization_name || actorProfile?.full_name || 'Provider'} updated listing "${data.title}".`,
      });
      const enriched = await enrichSupabaseListingsWithProviders([data]);
      return enriched[0];
    }

    const db = loadDemoDb();
    const idx = db.listings.findIndex((l) => l.id === listingId);
    if (idx === -1) throw new Error('Listing not found.');
    if (
      actorProfile?.id &&
      actorProfile.role !== 'admin' &&
      db.listings[idx].provider_id !== actorProfile.id
    ) {
      throw new Error('You can only modify your own food listings.');
    }
    db.listings[idx] = {
      ...db.listings[idx],
      ...cleanUpdates,
      updated_at: new Date().toISOString(),
    };
    if (actorProfile?.id) {
      db.logs.unshift({
        id: uid('log'),
        actor_id: actorProfile.id,
        action: 'listing_updated',
        entity_type: 'food_listing',
        entity_id: listingId,
        summary: `${actorProfile.organization_name || actorProfile.full_name} updated listing "${db.listings[idx].title}".`,
        created_at: new Date().toISOString(),
      });
    }
    saveDemoDb(db);
    return enrichListing(db.listings[idx], db.profiles);
  },

  async updateListingStatus(listingId, status, actorProfile = null) {
    if (
      actorProfile?.role !== 'admin' &&
      actorProfile?.verification_status !== 'verified'
    ) {
      throw new Error('Only verified Food Providers can update listing availability.');
    }

    if (isSupabaseConfigured) {
      const sessionUser = await getAuthenticatedSessionUser();
      let query = supabase
        .from('food_listings')
        .update({ status })
        .eq('id', listingId);
      if (actorProfile?.role !== 'admin') {
        query = query.eq('provider_id', sessionUser.id);
      }
      const { data, error } = await query.select('*').maybeSingle();
      if (error) throw formatListingPermissionError(error);
      if (!data) {
        throw new Error('You can only update your own food listings.');
      }
      return data;
    }

    const db = loadDemoDb();
    const idx = db.listings.findIndex((l) => l.id === listingId);
    if (idx === -1) throw new Error('Listing not found.');
    if (
      actorProfile?.id &&
      actorProfile.role !== 'admin' &&
      db.listings[idx].provider_id !== actorProfile.id
    ) {
      throw new Error('You can only update your own food listings.');
    }
    db.listings[idx] = { ...db.listings[idx], status };
    saveDemoDb(db);
    return db.listings[idx];
  },

  async deleteListing(listingId, actorProfile = null) {
    if (isSupabaseConfigured) {
      const sessionUser = await getAuthenticatedSessionUser();
      let query = supabase.from('food_listings').delete().eq('id', listingId);
      if (actorProfile?.role !== 'admin') {
        query = query.eq('provider_id', sessionUser.id);
      }
      const { data, error } = await query.select('id');
      if (error) throw formatListingPermissionError(error);
      if (!data || data.length === 0) {
        throw new Error('You can only delete your own food listings.');
      }
      return;
    }
    const db = loadDemoDb();
    const existing = db.listings.find((l) => l.id === listingId);
    if (!existing) throw new Error('Listing not found.');
    if (
      actorProfile?.id &&
      actorProfile.role !== 'admin' &&
      existing.provider_id !== actorProfile.id
    ) {
      throw new Error('You can only delete your own food listings.');
    }
    db.listings = db.listings.filter((l) => l.id !== listingId);
    db.requests = db.requests.filter((r) => r.listing_id !== listingId);
    db.deliveries = db.deliveries.filter((d) => d.listing_id !== listingId);
    saveDemoDb(db);
  },

  // ---------------------------------------------------------------------------
  // FOOD REQUESTS (NGO -> PROVIDER)
  // ---------------------------------------------------------------------------
  async listRequests({ ngoId, providerId } = {}) {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('food_requests')
        .select(`
          *,
          listing:food_listings(*),
          delivery:delivery_tasks(*)
        `)
        .order('created_at', { ascending: false });
      if (error) throw error;

      let rows = (data || []).map((r) => ({
        ...r,
        delivery: Array.isArray(r.delivery) ? r.delivery[0] || null : r.delivery,
      }));
      if (ngoId) rows = rows.filter((r) => r.ngo_id === ngoId);
      if (providerId) rows = rows.filter((r) => r.listing?.provider_id === providerId);

      const profileIds = [];
      for (const r of rows) {
        if (r.ngo_id) profileIds.push(r.ngo_id);
        if (r.listing?.provider_id) profileIds.push(r.listing.provider_id);
        if (r.delivery?.volunteer_id) profileIds.push(r.delivery.volunteer_id);
      }
      const pMap = await enrichSupabaseParticipantMaps(profileIds);

      return rows.map((r) => {
        const normalizedDel = r.delivery
          ? {
              ...r.delivery,
              delivery_code: formatDeliveryCode(r.delivery),
              delivery_status: getDeliveryStatus(r.delivery),
              image_comparison_status: getImageComparisonStatus(r.delivery),
              volunteer: r.delivery.volunteer_id
                ? pMap.get(r.delivery.volunteer_id) || null
                : null,
            }
          : null;
        return normalizeSelfPickupRequest({
          ...r,
          ngo: pMap.get(r.ngo_id) || null,
          listing: r.listing
            ? {
                ...r.listing,
                provider: pMap.get(r.listing.provider_id) || null,
              }
            : null,
          delivery: normalizedDel,
        });
      });
    }

    const db = loadDemoDb();
    let rows = db.requests.map((r) => enrichRequest(r, db));
    if (ngoId) rows = rows.filter((r) => r.ngo_id === ngoId);
    if (providerId) rows = rows.filter((r) => r.listing?.provider_id === providerId);
    return rows.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  },

  async createRequest({ listing, ngoProfile, requested_servings, delivery_preference, ngo_notes }) {
    if (ngoProfile?.role !== 'ngo') {
      throw new Error('Only NGO accounts can request surplus food batches.');
    }
    if (ngoProfile?.verification_status !== 'verified') {
      throw new Error('Your NGO must be verified by an administrator before requesting food.');
    }
    if (!isValidCoordinates(ngoProfile.latitude, ngoProfile.longitude)) {
      throw new Error('Please set a valid NGO location in your profile before requesting food.');
    }

    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('request_food_batch', {
        p_listing_id: listing.id,
        p_requested_servings: Number(requested_servings),
        p_delivery_preference: delivery_preference || 'volunteer',
        p_ngo_notes: ngo_notes || null,
      });
      if (error) throw error;
      return data;
    }

    const db = loadDemoDb();
    const listingIdx = db.listings.findIndex((l) => l.id === listing.id);
    if (listingIdx === -1) {
      throw new Error('Surplus food batch not found.');
    }
    const targetListing = db.listings[listingIdx];
    if (targetListing.status !== 'available') {
      throw new Error('This surplus batch has already been requested and is no longer available.');
    }
    if ((targetListing.distribution_type || 'open_to_all') !== 'open_to_all') {
      throw new Error('This batch is reserved for Community Care.');
    }
    if (new Date(targetListing.expires_at).getTime() <= Date.now()) {
      throw new Error('This surplus batch has expired and is no longer available.');
    }
    const dist = calculateDistanceKm(
      targetListing.latitude,
      targetListing.longitude,
      ngoProfile.latitude,
      ngoProfile.longitude
    );
    if (dist === null || dist > 10.0) {
      throw new Error('This surplus batch is outside your 10 km service radius.');
    }

    const hasActiveReq = db.requests.some(
      (r) => r.listing_id === listing.id && ['pending', 'approved', 'in_transit'].includes(r.status)
    );
    if (hasActiveReq) {
      throw new Error('This surplus batch has already been requested and is no longer available.');
    }

    const now = new Date().toISOString();
    const newReq = {
      id: uid('demo-req'),
      listing_id: listing.id,
      ngo_id: ngoProfile.id,
      requested_servings: Number(requested_servings),
      delivery_preference: delivery_preference || 'volunteer',
      status: 'pending',
      ngo_notes: ngo_notes || '',
      provider_response_note: null,
      created_at: now,
    };
    db.requests.unshift(newReq);
    db.listings[listingIdx] = { ...targetListing, status: 'requested', updated_at: now };

    db.notifications = db.notifications || [];
    db.notifications.unshift({
      id: uid('notif'),
      recipient_id: targetListing.provider_id,
      listing_id: targetListing.id,
      distance_km: dist,
      type: 'ngo_request_received',
      title: 'New NGO Food Request',
      message: `${ngoProfile.organization_name || ngoProfile.full_name} (${dist} km away) requested ${requested_servings} servings of "${targetListing.title}". Batch is now locked.`,
      is_read: false,
      created_at: now,
    });

    db.logs.unshift({
      id: uid('log'),
      actor_id: ngoProfile.id,
      action: 'request_created',
      entity_type: 'food_request',
      entity_id: newReq.id,
      summary: `${ngoProfile.organization_name} requested ${requested_servings} servings of "${listing.title}" (${dist} km away). Batch locked.`,
      created_at: now,
    });
    saveDemoDb(db);
    return enrichRequest(newReq, db);
  },

  async cancelRequest(requestId, actorProfile) {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('cancel_food_request', {
        p_request_id: requestId,
      });
      if (error) throw error;
      return data;
    }

    const db = loadDemoDb();
    const idx = db.requests.findIndex((r) => r.id === requestId);
    if (idx === -1) throw new Error('Request not found.');
    const req = db.requests[idx];
    if (req.ngo_id !== actorProfile?.id && actorProfile?.role !== 'admin') {
      throw new Error('Only the requesting NGO can cancel this request.');
    }
    if (req.status !== 'pending') {
      throw new Error('Only pending requests can be cancelled.');
    }
    const now = new Date().toISOString();
    db.requests[idx] = { ...req, status: 'cancelled', updated_at: now };

    const listingIdx = db.listings.findIndex((l) => l.id === req.listing_id);
    if (listingIdx !== -1) {
      const l = db.listings[listingIdx];
      const otherActive = db.requests.some(
        (r) =>
          r.listing_id === l.id &&
          r.id !== req.id &&
          ['pending', 'approved', 'in_transit'].includes(r.status)
      );
      if (
        !otherActive &&
        l.status === 'requested' &&
        new Date(l.expires_at).getTime() > Date.now()
      ) {
        db.listings[listingIdx] = { ...l, status: 'available', updated_at: now };
      }
    }
    saveDemoDb(db);
    return db.requests[idx];
  },

  async getProviderNearbyNgoCounts(listingIds = []) {
    if (!listingIds.length) return new Map();
    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('get_provider_nearby_ngo_counts', {
        p_listing_ids: listingIds,
      });
      if (error) return new Map();
      return new Map((data || []).map((row) => [row.listing_id, row.nearby_ngo_count]));
    }

    const db = loadDemoDb();
    const ngos = (db.profiles || []).filter(
      (p) =>
        p.role === 'ngo' &&
        p.verification_status === 'verified' &&
        isValidCoordinates(p.latitude, p.longitude)
    );
    const map = new Map();
    for (const id of listingIds) {
      const listing = db.listings.find((l) => l.id === id);
      if (!listing || !isValidCoordinates(listing.latitude, listing.longitude)) {
        map.set(id, 0);
        continue;
      }
      const count = ngos.filter((ngo) => {
        const d = calculateDistanceKm(listing.latitude, listing.longitude, ngo.latitude, ngo.longitude);
        return d !== null && d <= 10.0;
      }).length;
      map.set(id, count);
    }
    return map;
  },

  async getRiderPriorityListings(riderProfile) {
    if (!hasCapability(riderProfile, 'volunteer')) return [];
    if (!isValidCoordinates(riderProfile?.latitude, riderProfile?.longitude)) return [];

    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('get_rider_priority_listings');
      if (!error && Array.isArray(data) && data.length > 0) {
        return data;
      }

      // Reliable fallback using community_food_allocations + food_listings
      // so Instant Community Help priorities always show even before RPC reload
      const allocs = await this.listCommunityAllocations();
      const seenListingIds = new Set();
      const items = [];
      for (const a of allocs) {
        if (a.allocation_status !== 'allocated') continue;
        const l = a.listing;
        if (!l || seenListingIds.has(l.id)) continue;
        if (new Date(l.expires_at).getTime() <= Date.now()) continue;
        const dist = calculateDistanceKm(
          l.latitude,
          l.longitude,
          riderProfile.latitude,
          riderProfile.longitude
        );
        if (dist === null) continue;
        seenListingIds.add(l.id);
        items.push({
          ...l,
          distribution_type: 'community_care',
          provider_name: a.provider?.organization_name || a.provider?.full_name || 'Food Provider',
          report_code: a.report?.report_code || null,
          allocation_id: a.id,
          distance_km: dist,
        });
      }
      items.sort((a, b) => {
        if (a.distance_km !== b.distance_km) return a.distance_km - b.distance_km;
        return new Date(a.created_at) - new Date(b.created_at);
      });
      return items.map((item, idx) => ({ ...item, priority_rank: idx + 1 }));
    }

    const db = loadDemoDb();
    const active = db.listings
      .filter((l) => {
        if (new Date(l.expires_at).getTime() <= Date.now()) return false;
        if ((l.distribution_type || 'open_to_all') !== 'community_care') return false;
        return (
          ['available', 'reserved', 'in_transit'].includes(l.status) &&
          (db.communityAllocations || []).some(
            (a) => a.food_listing_id === l.id && a.allocation_status === 'allocated'
          )
        );
      })
      .map((l) => {
        const provider = db.profiles.find((p) => p.id === l.provider_id) || null;
        const alloc = (db.communityAllocations || []).find(
          (a) => a.food_listing_id === l.id && a.allocation_status === 'allocated'
        );
        const report = alloc
          ? (db.communityReports || []).find((r) => r.id === alloc.community_report_id)
          : null;
        const distance_km = calculateDistanceKm(
          l.latitude,
          l.longitude,
          riderProfile.latitude,
          riderProfile.longitude
        );
        return {
          ...l,
          distribution_type: 'community_care',
          provider_name: provider?.organization_name || provider?.full_name || 'Food Provider',
          report_code: report?.report_code || null,
          allocation_id: alloc?.id || null,
          distance_km,
        };
      })
      .filter((l) => l.distance_km !== null)
      .sort((a, b) => {
        if (a.distance_km !== b.distance_km) return a.distance_km - b.distance_km;
        return new Date(a.created_at) - new Date(b.created_at);
      });

    return active.map((item, idx) => ({
      ...item,
      priority_rank: idx + 1,
    }));
  },

  async respondToRequest({ request, decision, providerProfile, responseNote }) {
    if (!hasCapability(providerProfile, 'provider')) {
      throw new Error('Activate Food Provider mode to manage incoming food requests.');
    }
    if (request.listing?.provider_id && request.listing.provider_id !== providerProfile.id) {
      throw new Error('You can only respond to requests for your own food listings.');
    }
    const approved = decision === 'approved';

    if (isSupabaseConfigured) {
      const requestUpdate = {
        status: approved ? 'approved' : 'rejected',
        provider_response_note: responseNote || null,
      };
      if (request.delivery_preference === 'self_pickup') {
        requestUpdate.pickup_status = approved ? 'pending_pickup' : 'cancelled';
      }
      const { error: reqErr } = await supabase
        .from('food_requests')
        .update(requestUpdate)
        .eq('id', request.id);
      if (reqErr) throw reqErr;

      if (approved) {
        await supabase
          .from('food_requests')
          .update({
            status: 'rejected',
            provider_response_note: 'Another NGO request was accepted for this batch.',
          })
          .eq('listing_id', request.listing_id)
          .neq('id', request.id)
          .eq('status', 'pending');

        await supabase
          .from('food_listings')
          .update({ status: 'reserved' })
          .eq('id', request.listing_id);

        if (request.delivery_preference === 'volunteer') {
          await supabase.from('delivery_tasks').insert({
            listing_id: request.listing_id,
            request_id: request.id,
            provider_id: providerProfile.id,
            ngo_id: request.ngo_id,
            status: 'awaiting_volunteer',
            delivery_status: 'Pending',
            image_comparison_status: 'Pending',
          });
        }
      } else {
        const { data: remaining } = await supabase
          .from('food_requests')
          .select('id')
          .eq('listing_id', request.listing_id)
          .eq('status', 'pending');
        if (!remaining || remaining.length === 0) {
          await supabase
            .from('food_listings')
            .update({ status: 'available' })
            .eq('id', request.listing_id);
        }
      }

      await supabase.from('activity_logs').insert({
        actor_id: providerProfile.id,
        action: approved ? 'request_approved' : 'request_rejected',
        entity_type: 'food_request',
        entity_id: request.id,
        summary: `${providerProfile.organization_name} ${approved ? 'approved' : 'declined'} request from ${request.ngo?.organization_name || 'NGO'}.`,
      });
      return;
    }

    const db = loadDemoDb();
    const reqIdx = db.requests.findIndex((r) => r.id === request.id);
    if (reqIdx === -1) throw new Error('Request not found.');
    db.requests[reqIdx] = {
      ...db.requests[reqIdx],
      status: approved ? 'approved' : 'rejected',
      provider_response_note: responseNote || (approved ? 'Approved for pickup.' : 'Declined by provider.'),
      ...(db.requests[reqIdx].delivery_preference === 'self_pickup'
        ? {
            pickup_status: approved ? 'pending_pickup' : 'cancelled',
            image_verification_status:
              db.requests[reqIdx].image_verification_status || 'pending',
          }
        : {}),
    };

    const listingIdx = db.listings.findIndex((l) => l.id === request.listing_id);
    if (approved) {
      db.requests = db.requests.map((r) =>
        r.listing_id === request.listing_id && r.id !== request.id && r.status === 'pending'
          ? {
              ...r,
              status: 'rejected',
              provider_response_note: 'Another NGO request was accepted for this batch.',
            }
          : r
      );
      if (listingIdx !== -1) {
        db.listings[listingIdx].status = 'reserved';
      }
      if (request.delivery_preference === 'volunteer') {
        const already = db.deliveries.some((d) => d.request_id === request.id);
        if (!already) {
          const nextNum = String((db.deliveries?.length || 0) + 1).padStart(3, '0');
          db.deliveries.unshift({
            id: uid('demo-del'),
            delivery_code: `FB-DEL-${nextNum}`,
            listing_id: request.listing_id,
            request_id: request.id,
            provider_id: providerProfile.id,
            ngo_id: request.ngo_id,
            volunteer_id: null,
            status: 'awaiting_volunteer',
            delivery_status: 'Pending',
            image_comparison_status: 'Pending',
            rider_photo_path: null,
            ngo_photo_path: null,
            rider_verified_at: null,
            ngo_verified_at: null,
            ngo_verified_by: null,
            similarity_score: null,
            comparison_details: null,
            comparison_completed_at: null,
            admin_reviewed_by: null,
            admin_reviewed_at: null,
            admin_review_notes: null,
            claimed_at: null,
            picked_up_at: null,
            delivered_at: null,
            delivery_notes: null,
            created_at: new Date().toISOString(),
          });
        }
      }
    } else if (listingIdx !== -1) {
      const anyPending = db.requests.some(
        (r) => r.listing_id === request.listing_id && r.status === 'pending'
      );
      if (!anyPending && db.listings[listingIdx].status === 'requested') {
        db.listings[listingIdx].status = 'available';
      }
    }

    db.logs.unshift({
      id: uid('log'),
      actor_id: providerProfile.id,
      action: approved ? 'request_approved' : 'request_rejected',
      entity_type: 'food_request',
      entity_id: request.id,
      summary: `${providerProfile.organization_name} ${approved ? 'approved' : 'declined'} ${request.requested_servings} servings for ${request.ngo?.organization_name || 'NGO'}.`,
      created_at: new Date().toISOString(),
    });
    saveDemoDb(db);
  },

  async confirmSelfPickupComplete() {
    throw new Error(
      'NGO Self-Pickup requires live camera verification via Verify Food Collection.'
    );
  },

  async uploadSelfPickupVerificationPhoto(requestId, fileOrBlob) {
    validateVerificationImage(fileOrBlob);

    if (isSupabaseConfigured) {
      await getAuthenticatedSessionUser();
      const storagePath = `self-pickup/${requestId}/ngo/collection.jpg`;
      const { error: uploadError } = await supabase.storage
        .from('delivery-verification')
        .upload(storagePath, fileOrBlob, {
          contentType: fileOrBlob.type || 'image/jpeg',
          cacheControl: '3600',
          upsert: true,
        });
      if (uploadError) {
        console.error(
          '[FoodBridge] Self-Pickup storage upload failed:',
          uploadError.message,
          uploadError
        );
        if (
          uploadError.message?.toLowerCase().includes('row-level security') ||
          uploadError.statusCode === '403' ||
          uploadError.status === 403
        ) {
          throw new Error(
            'Upload blocked by Supabase Storage security policy. Ensure you are signed in as the assigned NGO for this approved Self-Pickup and that the latest self-pickup RLS migration has been applied.'
          );
        }
        throw new Error(
          uploadError.message || 'Could not upload verification photo to private storage.'
        );
      }
      return storagePath;
    }

    return compressImageToDataUrl(fileOrBlob, 720);
  },

  async submitSelfPickupVerification({ request, photoFile, ngoProfile }) {
    if (!request?.id) throw new Error('Self-Pickup request record not found.');
    if (request.delivery_preference !== 'self_pickup') {
      throw new Error('This verification flow is only for NGO Self-Pickup requests.');
    }
    if (request.ngo_id !== ngoProfile?.id) {
      throw new Error('Only the assigned NGO can submit Self-Pickup verification evidence.');
    }
    if (request.status !== 'approved' || (request.pickup_status && request.pickup_status !== 'pending_pickup')) {
      throw new Error('Self-Pickup must be approved and pending pickup before verification.');
    }
    if (
      request.pickup_status === 'completed' ||
      ['verified', 'manually_approved'].includes(request.image_verification_status)
    ) {
      throw new Error('Self-Pickup has already been verified and completed.');
    }

    const photoPath = await this.uploadSelfPickupVerificationPhoto(request.id, photoFile);
    const now = new Date().toISOString();

    if (isSupabaseConfigured) {
      const { error: rpcErr } = await supabase.rpc('submit_self_pickup_verification_proof', {
        p_request_id: request.id,
        p_photo_path: photoPath,
      });
      if (rpcErr) {
        console.error(
          '[FoodBridge] submit_self_pickup_verification_proof RPC failed:',
          rpcErr.message,
          rpcErr
        );
        throw rpcErr;
      }

      const { data: fnData, error: fnErr } = await supabase.functions.invoke(
        'verify-self-pickup-image',
        {
          body: { request_id: request.id },
        }
      );
      if (fnErr || fnData?.error) {
        const rawReason = fnErr?.message || fnData?.error || 'Verification service failed.';
        const isUnreachable =
          fnErr?.name === 'FunctionsFetchError' ||
          rawReason.includes('Failed to send a request to the Edge Function');
        const reason = isUnreachable
          ? 'Verification Edge Function (verify-self-pickup-image) is not deployed or unreachable.'
          : rawReason;
        console.error(
          '[FoodBridge] verify-self-pickup-image failed:',
          rawReason,
          fnErr || fnData
        );
        try {
          const { error: failRpcErr } = await supabase.rpc(
            'mark_self_pickup_verification_failed',
            {
              p_request_id: request.id,
              p_reason: reason,
            }
          );
          if (failRpcErr) {
            console.error(
              '[FoodBridge] mark_self_pickup_verification_failed RPC failed:',
              failRpcErr.message,
              failRpcErr
            );
          }
        } catch (markErr) {
          console.error(
            '[FoodBridge] mark_self_pickup_verification_failed unexpected error:',
            markErr
          );
        }
        throw new Error(
          `Photo uploaded, but automatic verification failed (${reason}). Please retake and resubmit.`
        );
      }
      if (!fnData?.request) {
        throw new Error('Verification service did not return an updated request record.');
      }
      return normalizeSelfPickupRequest(fnData.request);
    }

    const db = loadDemoDb();
    const rIdx = db.requests.findIndex((r) => r.id === request.id);
    if (rIdx === -1) throw new Error('Food request not found.');
    const listing = db.listings.find((l) => l.id === request.listing_id) || null;

    db.requests[rIdx] = {
      ...db.requests[rIdx],
      ngo_pickup_image_url: photoPath,
      image_verification_status: 'processing',
      pickup_status: 'pending_pickup',
    };
    saveDemoDb(db);

    const threshold = Number(db.verificationSettings?.similarity_threshold ?? 70);
    const reviewFloor = Math.max(25, threshold - 25);
    let nextStatus = 'verified';
    let verificationResult = {
      request_id: request.id,
      food_listing_id: request.listing_id,
      ngo_user_id: ngoProfile.id,
      mode: 'listing_metadata_and_image_validation',
      reference_image_present: Boolean(listing?.image_url),
    };

    if (listing?.image_url) {
      try {
        const { similarityScore, details } = await compareDeliveryImagesClient(
          listing.image_url,
          photoPath,
          threshold
        );
        if (similarityScore >= threshold) {
          nextStatus = 'verified';
        } else if (similarityScore >= reviewFloor) {
          nextStatus = 'review_required';
        } else {
          nextStatus = 'failed';
        }
        verificationResult = {
          ...verificationResult,
          ...details,
          mode: 'reference_image_comparison',
          reference_image_present: true,
          similarity_score: similarityScore,
          threshold_used: threshold,
          review_floor_used: reviewFloor,
          outcome: nextStatus,
        };
      } catch {
        nextStatus = 'verified';
        verificationResult = {
          ...verificationResult,
          mode: 'listing_metadata_and_image_validation',
          reference_image_present: false,
          outcome: 'verified',
        };
      }
    } else {
      verificationResult = {
        ...verificationResult,
        outcome: 'verified',
      };
    }

    const freshDb = loadDemoDb();
    const freshReqIdx = freshDb.requests.findIndex((r) => r.id === request.id);
    if (freshReqIdx === -1) throw new Error('Food request not found.');

    const isVerified = nextStatus === 'verified';
    freshDb.requests[freshReqIdx] = {
      ...freshDb.requests[freshReqIdx],
      image_verification_status: nextStatus,
      pickup_status: isVerified ? 'completed' : 'pending_pickup',
      status: isVerified ? 'completed' : 'approved',
      verified_at: isVerified ? now : freshDb.requests[freshReqIdx].verified_at || null,
      verification_result: verificationResult,
    };

    const lIdx = freshDb.listings.findIndex((l) => l.id === request.listing_id);
    if (isVerified && lIdx !== -1) {
      freshDb.listings[lIdx].status = 'completed';
    }

    if (isVerified && listing) {
      freshDb.notifications.unshift(
        {
          id: uid('notif'),
          recipient_id: listing.provider_id,
          delivery_id: null,
          type: 'self_pickup_verified',
          title: 'Self-Pickup Completed',
          message: `${ngoProfile.organization_name} verified food collection for "${listing.title}" via live camera.`,
          is_read: false,
          created_at: now,
        },
        {
          id: uid('notif'),
          recipient_id: ngoProfile.id,
          delivery_id: null,
          type: 'self_pickup_verified',
          title: 'Food Collection Verified',
          message: `Your Self-Pickup for "${listing.title}" passed camera verification and is now completed.`,
          is_read: false,
          created_at: now,
        }
      );
    } else if (nextStatus === 'review_required' && listing) {
      freshDb.profiles
        .filter((p) => p.role === 'admin')
        .forEach((adminUser) => {
          freshDb.notifications.unshift({
            id: uid('notif'),
            recipient_id: adminUser.id,
            delivery_id: null,
            type: 'self_pickup_review_required',
            title: 'Self-Pickup Verification Review Required',
            message: `Self-Pickup for "${listing.title}" requires Admin review.`,
            is_read: false,
            created_at: now,
          });
        });
    }

    freshDb.logs.unshift({
      id: uid('log'),
      actor_id: ngoProfile.id,
      action: `self_pickup_verification_${nextStatus}`,
      entity_type: 'food_request',
      entity_id: request.id,
      summary: `${ngoProfile.organization_name} Self-Pickup verification for "${listing?.title || 'Food Batch'}": ${nextStatus}.`,
      created_at: now,
    });

    saveDemoDb(freshDb);
    return enrichRequest(freshDb.requests[freshReqIdx], freshDb);
  },

  async adminReviewSelfPickup({ requestId, decision, notes = '', adminProfile }) {
    if (adminProfile?.role !== 'admin') {
      throw new Error('Only authorized administrators can review Self-Pickup verifications.');
    }
    if (!['manually_approved', 'rejected'].includes(decision)) {
      throw new Error('Invalid Self-Pickup verification review decision.');
    }
    const cleanNotes = typeof notes === 'string' ? notes.trim() : '';
    if (decision === 'rejected' && !cleanNotes) {
      throw new Error('Please provide review notes when rejecting Self-Pickup verification.');
    }

    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('admin_review_self_pickup_verification', {
        p_request_id: requestId,
        p_decision: decision,
        p_notes: cleanNotes || null,
      });
      if (error) {
        console.error(
          '[FoodBridge] admin_review_self_pickup_verification RPC failed:',
          error.message,
          error
        );
        throw error;
      }
      return normalizeSelfPickupRequest(data);
    }

    const db = loadDemoDb();
    const rIdx = db.requests.findIndex((r) => r.id === requestId);
    if (rIdx === -1) throw new Error('Food request not found.');
    const now = new Date().toISOString();
    const isApproved = decision === 'manually_approved';
    const targetReq = db.requests[rIdx];
    const listing = db.listings.find((l) => l.id === targetReq.listing_id);

    db.requests[rIdx] = {
      ...targetReq,
      image_verification_status: decision,
      pickup_status: isApproved ? 'completed' : 'pending_pickup',
      status: isApproved ? 'completed' : 'approved',
      verified_at: isApproved ? now : targetReq.verified_at || null,
      admin_reviewed_by: adminProfile.id,
      admin_reviewed_at: now,
      admin_review_notes: cleanNotes || null,
    };

    if (isApproved && listing) {
      const lIdx = db.listings.findIndex((l) => l.id === listing.id);
      if (lIdx !== -1) db.listings[lIdx].status = 'completed';
    }

    db.notifications.unshift({
      id: uid('notif'),
      recipient_id: targetReq.ngo_id,
      delivery_id: null,
      type: 'self_pickup_admin_review',
      title: isApproved ? 'Self-Pickup Approved by Admin' : 'Self-Pickup Verification Rejected',
      message: isApproved
        ? `Admin approved Self-Pickup verification for "${listing?.title || 'Food Batch'}".`
        : `Admin rejected Self-Pickup photo for "${listing?.title || 'Food Batch'}": ${cleanNotes}. Please retake and resubmit.`,
      is_read: false,
      created_at: now,
    });

    db.logs.unshift({
      id: uid('log'),
      actor_id: adminProfile.id,
      action: `admin_self_pickup_${decision}`,
      entity_type: 'food_request',
      entity_id: requestId,
      summary: `Admin ${decision} Self-Pickup verification for "${listing?.title || 'Food Batch'}".`,
      created_at: now,
    });

    saveDemoDb(db);
    return enrichRequest(db.requests[rIdx], db);
  },

  // ---------------------------------------------------------------------------
  // VOLUNTEER DELIVERIES
  // ---------------------------------------------------------------------------
  async listDeliveries() {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('delivery_tasks')
        .select(`
          *,
          listing:food_listings(*),
          request:food_requests(*)
        `)
        .order('created_at', { ascending: false });
      if (error) throw error;
      const rows = data || [];
      const profileIds = [];
      for (const d of rows) {
        if (d.provider_id) profileIds.push(d.provider_id);
        if (d.ngo_id) profileIds.push(d.ngo_id);
        if (d.volunteer_id) profileIds.push(d.volunteer_id);
      }
      const pMap = await enrichSupabaseParticipantMaps(profileIds);
      return rows.map((d) => ({
        ...d,
        delivery_code: formatDeliveryCode(d),
        delivery_status: getDeliveryStatus(d),
        image_comparison_status: getImageComparisonStatus(d),
        provider: pMap.get(d.provider_id) || null,
        ngo: pMap.get(d.ngo_id) || null,
        volunteer: d.volunteer_id ? pMap.get(d.volunteer_id) || null : null,
      }));
    }

    const db = loadDemoDb();
    return db.deliveries
      .map((d) => enrichDelivery(d, db))
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  },

  async claimDelivery(taskId, volunteerProfile) {
    if (!hasCapability(volunteerProfile, 'volunteer')) {
      throw new Error('Activate Riding Savior mode to accept delivery assignments.');
    }
    const isEligibleVolunteer =
      volunteerProfile?.verification_status === 'verified' ||
      (volunteerProfile?.role === 'volunteer' &&
        volunteerProfile?.verification_status !== 'rejected');
    if (!isEligibleVolunteer) {
      throw new Error('Your account must be verified before accepting delivery assignments.');
    }

    const now = new Date().toISOString();
    if (isSupabaseConfigured) {
      const { data: existing, error: fetchErr } = await supabase
        .from('delivery_tasks')
        .select('id, provider_id, volunteer_id, status')
        .eq('id', taskId)
        .single();
      if (fetchErr || !existing) {
        throw new Error('Delivery task not found.');
      }
      if (existing.volunteer_id || existing.status !== 'awaiting_volunteer') {
        throw new Error('This pickup has already been claimed by another volunteer.');
      }

      const { data, error } = await supabase
        .from('delivery_tasks')
        .update({
          volunteer_id: volunteerProfile.id,
          status: 'claimed',
          delivery_status: 'Pending',
          claimed_at: now,
        })
        .eq('id', taskId)
        .is('volunteer_id', null)
        .select()
        .single();
      if (error) throw error;
      await supabase.from('activity_logs').insert({
        actor_id: volunteerProfile.id,
        action: 'delivery_claimed',
        entity_type: 'delivery_task',
        entity_id: taskId,
        summary: `${volunteerProfile.full_name} claimed a food rescue pickup.`,
      });
      return data;
    }

    const db = loadDemoDb();
    const idx = db.deliveries.findIndex((d) => d.id === taskId);
    if (idx === -1) throw new Error('Delivery task not found.');
    if (db.deliveries[idx].volunteer_id) {
      throw new Error('This pickup has already been claimed by another Riding Savior.');
    }
    db.deliveries[idx] = {
      ...db.deliveries[idx],
      volunteer_id: volunteerProfile.id,
      status: 'claimed',
      delivery_status: 'Pending',
      claimed_at: now,
    };
    db.logs.unshift({
      id: uid('log'),
      actor_id: volunteerProfile.id,
      action: 'delivery_claimed',
      entity_type: 'delivery_task',
      entity_id: taskId,
      summary: `${volunteerProfile.full_name} claimed pickup for ${enrichDelivery(db.deliveries[idx], db).ngo?.organization_name || 'NGO'}.`,
      created_at: now,
    });
    saveDemoDb(db);
    return enrichDelivery(db.deliveries[idx], db);
  },

  async advanceDelivery(task, nextStatus, volunteerProfile, deliveryNotes = '') {
    if (!hasCapability(volunteerProfile, 'volunteer')) {
      throw new Error('Activate Riding Savior mode to update delivery assignments.');
    }
    if (task.volunteer_id && task.volunteer_id !== volunteerProfile.id) {
      throw new Error('Only the assigned Riding Savior can update this delivery.');
    }
    if (nextStatus !== 'picked_up') {
      throw new Error(
        'Submit handover proof photograph via camera verification before marking a delivery as Delivered.'
      );
    }
    const now = new Date().toISOString();

    if (isSupabaseConfigured) {
      const { error } = await supabase
        .from('delivery_tasks')
        .update({
          status: 'picked_up',
          delivery_status: 'Picked Up',
          picked_up_at: now,
        })
        .eq('id', task.id);
      if (error) throw error;

      const { error: listErr } = await supabase
        .from('food_listings')
        .update({ status: 'in_transit' })
        .eq('id', task.listing_id);
      if (listErr) throw formatListingPermissionError(listErr);
      const { error: reqErr } = await supabase
        .from('food_requests')
        .update({ status: 'in_transit' })
        .eq('id', task.request_id);
      if (reqErr) throw reqErr;

      await supabase.from('activity_logs').insert({
        actor_id: volunteerProfile.id,
        action: 'delivery_picked_up',
        entity_type: 'delivery_task',
        entity_id: task.id,
        summary: `${volunteerProfile.full_name} picked up "${task.listing?.title}" and is en route.`,
      });
      return;
    }

    const db = loadDemoDb();
    const idx = db.deliveries.findIndex((d) => d.id === task.id);
    if (idx === -1) throw new Error('Delivery task not found.');

    db.deliveries[idx] = {
      ...db.deliveries[idx],
      status: 'picked_up',
      delivery_status: 'Picked Up',
      picked_up_at: now,
    };

    const lIdx = db.listings.findIndex((l) => l.id === task.listing_id);
    if (lIdx !== -1) db.listings[lIdx].status = 'in_transit';
    const rIdx = db.requests.findIndex((r) => r.id === task.request_id);
    if (rIdx !== -1) db.requests[rIdx].status = 'in_transit';

    db.logs.unshift({
      id: uid('log'),
      actor_id: volunteerProfile.id,
      action: 'delivery_picked_up',
      entity_type: 'delivery_task',
      entity_id: task.id,
      summary: `${volunteerProfile.full_name} picked up "${task.listing?.title}" and is en route.`,
      created_at: now,
    });
    saveDemoDb(db);
  },

  // ---------------------------------------------------------------------------
  // TWO-STAGE CAMERA VERIFICATION & IMAGE COMPARISON
  // ---------------------------------------------------------------------------
  async uploadVerificationPhoto(deliveryId, stage, fileOrBlob) {
    validateVerificationImage(fileOrBlob);

    if (isSupabaseConfigured) {
      await getAuthenticatedSessionUser();
      const fileName = stage === 'rider' ? 'handover.jpg' : 'received.jpg';
      const storagePath = `${deliveryId}/${stage}/${fileName}`;
      const { error: uploadError } = await supabase.storage
        .from('delivery-verification')
        .upload(storagePath, fileOrBlob, {
          contentType: fileOrBlob.type || 'image/jpeg',
          cacheControl: '3600',
          upsert: true,
        });
      if (uploadError) throw uploadError;
      return storagePath;
    }

    return compressImageToDataUrl(fileOrBlob, 720);
  },

  async getVerificationPhotoUrl(photoPath) {
    if (!photoPath) return null;
    if (
      photoPath.startsWith('data:') ||
      photoPath.startsWith('http://') ||
      photoPath.startsWith('https://')
    ) {
      return photoPath;
    }
    if (!isSupabaseConfigured) return photoPath;

    const { data, error } = await supabase.storage
      .from('delivery-verification')
      .createSignedUrl(photoPath, 300);
    if (error) throw error;
    return data?.signedUrl || null;
  },

  async submitRiderHandoverProof({ task, photoFile, deliveryNotes = '', volunteerProfile }) {
    if (!hasCapability(volunteerProfile, 'volunteer')) {
      throw new Error('Activate Riding Savior mode to submit handover proof.');
    }
    if (task.volunteer_id !== volunteerProfile.id) {
      throw new Error('Only the assigned Riding Savior can submit handover proof.');
    }
    if (getDeliveryStatus(task) !== 'Picked Up') {
      throw new Error('Food must be picked up before submitting handover proof.');
    }

    const photoPath = await this.uploadVerificationPhoto(task.id, 'rider', photoFile);
    const now = new Date().toISOString();

    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('submit_rider_handover_proof', {
        p_delivery_id: task.id,
        p_photo_path: photoPath,
        p_delivery_notes: deliveryNotes || null,
      });
      if (error) throw error;
      return {
        ...data,
        delivery_code: formatDeliveryCode(data),
        delivery_status: getDeliveryStatus(data),
        image_comparison_status: getImageComparisonStatus(data),
      };
    }

    const db = loadDemoDb();
    const idx = db.deliveries.findIndex((d) => d.id === task.id);
    if (idx === -1) throw new Error('Delivery task not found.');

    db.deliveries[idx] = {
      ...db.deliveries[idx],
      status: 'delivered',
      delivery_status: 'Delivered',
      image_comparison_status: 'Pending',
      rider_photo_path: photoPath,
      rider_verified_at: now,
      delivered_at: now,
      delivery_notes:
        deliveryNotes?.trim() ||
        db.deliveries[idx].delivery_notes ||
        'Delivered safely; awaiting NGO confirmation photo.',
    };

    const lIdx = db.listings.findIndex((l) => l.id === task.listing_id);
    if (lIdx !== -1) db.listings[lIdx].status = 'completed';
    const rIdx = db.requests.findIndex((r) => r.id === task.request_id);
    if (rIdx !== -1) db.requests[rIdx].status = 'completed';

    const deliveryCode = formatDeliveryCode(db.deliveries[idx]);
    db.verificationEvents.unshift({
      id: uid('ve'),
      delivery_id: task.id,
      actor_id: volunteerProfile.id,
      event_type: 'rider_photo_submitted',
      delivery_status_after: 'Delivered',
      image_comparison_status_after: 'Pending',
      similarity_score: null,
      notes: deliveryNotes?.trim() || null,
      metadata: {
        batch_id: task.listing_id,
        provider_id: task.provider_id,
        ngo_id: task.ngo_id,
        volunteer_id: volunteerProfile.id,
      },
      created_at: now,
    });

    db.notifications.unshift({
      id: uid('notif'),
      recipient_id: task.ngo_id,
      delivery_id: task.id,
      type: 'rider_handover_proof_submitted',
      title: 'Delivery Handover Proof Submitted',
      message: `${volunteerProfile.full_name} submitted handover photo proof for "${
        task.listing?.title || 'Food Batch'
      }" (${deliveryCode}). Please capture and submit your received-food photograph.`,
      is_read: false,
      created_at: now,
    });

    db.logs.unshift({
      id: uid('log'),
      actor_id: volunteerProfile.id,
      action: 'delivery_handover_proof_submitted',
      entity_type: 'delivery_task',
      entity_id: task.id,
      summary: `${volunteerProfile.full_name} submitted handover photo for ${deliveryCode}. Delivery Status: Delivered | Image Comparison: Pending.`,
      created_at: now,
    });
    saveDemoDb(db);
    return enrichDelivery(db.deliveries[idx], db);
  },

  async submitNgoReceivedProof({ task, photoFile, ngoProfile }) {
    if (!task?.id) throw new Error('Delivery record not found.');
    if (task.ngo_id !== ngoProfile?.id) {
      throw new Error('Only the assigned NGO can confirm received food.');
    }
    if (getDeliveryStatus(task) !== 'Delivered' || !task.rider_photo_path) {
      throw new Error('Riding Saviour handover proof must be submitted first.');
    }

    const photoPath = await this.uploadVerificationPhoto(task.id, 'ngo', photoFile);
    const now = new Date().toISOString();

    if (isSupabaseConfigured) {
      const { error: rpcErr } = await supabase.rpc('submit_ngo_received_proof', {
        p_delivery_id: task.id,
        p_photo_path: photoPath,
      });
      if (rpcErr) {
        console.error('[FoodBridge] submit_ngo_received_proof RPC failed:', rpcErr.message, rpcErr);
        throw rpcErr;
      }

      const { data: fnData, error: fnErr } = await supabase.functions.invoke(
        'compare-delivery-images',
        {
          body: { delivery_id: task.id },
        }
      );
      if (fnErr || fnData?.error) {
        const reason = fnErr?.message || fnData?.error || 'Backend comparison failed.';
        console.error('[FoodBridge] compare-delivery-images failed:', reason, fnErr || fnData);
        try {
          const { error: failRpcErr } = await supabase.rpc('mark_delivery_comparison_failed', {
            p_delivery_id: task.id,
            p_reason: reason,
          });
          if (failRpcErr) {
            console.error(
              '[FoodBridge] mark_delivery_comparison_failed RPC failed:',
              failRpcErr.message,
              failRpcErr
            );
          }
        } catch (markErr) {
          console.error('[FoodBridge] mark_delivery_comparison_failed unexpected error:', markErr);
        }
        throw new Error(
          `Photo uploaded, but backend image comparison failed (${reason}). You can retry comparison.`
        );
      }
      return fnData?.delivery || null;
    }

    const db = loadDemoDb();
    const idx = db.deliveries.findIndex((d) => d.id === task.id);
    if (idx === -1) throw new Error('Delivery task not found.');

    db.deliveries[idx] = {
      ...db.deliveries[idx],
      delivery_status: 'Delivered',
      status: 'delivered',
      image_comparison_status: 'Processing',
      ngo_photo_path: photoPath,
      ngo_verified_at: now,
      ngo_verified_by: ngoProfile.id,
    };

    const deliveryCode = formatDeliveryCode(db.deliveries[idx]);
    db.verificationEvents.unshift({
      id: uid('ve'),
      delivery_id: task.id,
      actor_id: ngoProfile.id,
      event_type: 'ngo_photo_submitted',
      delivery_status_after: 'Delivered',
      image_comparison_status_after: 'Processing',
      similarity_score: null,
      notes: null,
      metadata: {
        batch_id: task.listing_id,
        ngo_id: ngoProfile.id,
      },
      created_at: now,
    });

    db.logs.unshift({
      id: uid('log'),
      actor_id: ngoProfile.id,
      action: 'ngo_received_proof_submitted',
      entity_type: 'delivery_task',
      entity_id: task.id,
      summary: `${ngoProfile.organization_name || ngoProfile.full_name} submitted received-food photo for ${deliveryCode}. Image Comparison: Processing.`,
      created_at: now,
    });
    saveDemoDb(db);

    return this.triggerImageComparison(task.id);
  },

  async triggerImageComparison(deliveryId) {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase.functions.invoke('compare-delivery-images', {
        body: { delivery_id: deliveryId },
      });
      if (error || data?.error) {
        const reason = error?.message || data?.error || 'Backend comparison failed.';
        console.error('[FoodBridge] compare-delivery-images failed:', reason, error || data);
        try {
          const { error: failRpcErr } = await supabase.rpc('mark_delivery_comparison_failed', {
            p_delivery_id: deliveryId,
            p_reason: reason,
          });
          if (failRpcErr) {
            console.error(
              '[FoodBridge] mark_delivery_comparison_failed RPC failed:',
              failRpcErr.message,
              failRpcErr
            );
          }
        } catch (markErr) {
          console.error('[FoodBridge] mark_delivery_comparison_failed unexpected error:', markErr);
        }
        throw new Error(reason);
      }
      return data?.delivery || null;
    }

    const db = loadDemoDb();
    const idx = db.deliveries.findIndex((d) => d.id === deliveryId);
    if (idx === -1) throw new Error('Delivery task not found.');

    const del = db.deliveries[idx];
    if (!del.rider_photo_path || !del.ngo_photo_path) {
      throw new Error('Both Riding Saviour and NGO photographs are required.');
    }

    if (
      ['Matched', 'Review Required', 'Manually Approved', 'Rejected'].includes(
        del.image_comparison_status
      )
    ) {
      return enrichDelivery(del, db);
    }

    const threshold = Number(db.verificationSettings?.similarity_threshold ?? 70);
    const reviewFloor = Math.max(25, threshold - 25);
    const { similarityScore, details } = await compareDeliveryImagesClient(
      del.rider_photo_path,
      del.ngo_photo_path,
      threshold
    );
    const now = new Date().toISOString();

    const freshDb = loadDemoDb();
    const freshIdx = freshDb.deliveries.findIndex((d) => d.id === deliveryId);
    if (freshIdx === -1) throw new Error('Delivery task not found.');

    const target = freshDb.deliveries[freshIdx];
    let nextCompStatus = 'Not Matched';
    if (similarityScore >= threshold) {
      nextCompStatus = 'Matched';
    } else if (similarityScore >= reviewFloor) {
      nextCompStatus = 'Review Required';
    }
    const passed = nextCompStatus === 'Matched';
    const nextDelStatus = passed ? 'Verified' : 'Delivered';
    const nextEnumStatus = passed ? 'verified' : 'delivered';
    const deliveryCode = formatDeliveryCode(target);
    const listing = freshDb.listings.find((l) => l.id === target.listing_id);

    freshDb.deliveries[freshIdx] = {
      ...target,
      image_comparison_status: nextCompStatus,
      delivery_status: nextDelStatus,
      status: nextEnumStatus,
      similarity_score: similarityScore,
      comparison_details: {
        ...details,
        review_floor_used: reviewFloor,
        outcome: nextCompStatus,
      },
      comparison_completed_at: now,
    };

    freshDb.verificationEvents.unshift({
      id: uid('ve'),
      delivery_id: deliveryId,
      actor_id: null,
      event_type:
        nextCompStatus === 'Matched'
          ? 'comparison_matched'
          : nextCompStatus === 'Not Matched'
          ? 'comparison_not_matched'
          : 'comparison_review_required',
      delivery_status_after: nextDelStatus,
      image_comparison_status_after: nextCompStatus,
      similarity_score: similarityScore,
      notes: null,
      metadata: {
        ...details,
        review_floor_used: reviewFloor,
        outcome: nextCompStatus,
      },
      created_at: now,
    });

    if (nextCompStatus === 'Matched') {
      const msg = `Delivery ${deliveryCode} (${listing?.title || 'Food Batch'}) passed photo verification (${Math.round(
        similarityScore
      )}% match).`;
      [target.provider_id, target.ngo_id, target.volunteer_id]
        .filter(Boolean)
        .forEach((recipientId) => {
          freshDb.notifications.unshift({
            id: uid('notif'),
            recipient_id: recipientId,
            delivery_id: deliveryId,
            type: 'delivery_verified',
            title: 'Delivery Verified',
            message: msg,
            is_read: false,
            created_at: now,
          });
        });
    } else if (nextCompStatus === 'Not Matched') {
      freshDb.notifications.unshift({
        id: uid('notif'),
        recipient_id: target.ngo_id,
        delivery_id: deliveryId,
        type: 'verification_not_matched',
        title: 'Verification Failed: Photos Did Not Match',
        message: `Delivery ${deliveryCode} (${
          listing?.title || 'Food Batch'
        }) scored ${Math.round(similarityScore)}% similarity and did not match. Please capture a clearer received-food photo to retry.`,
        is_read: false,
        created_at: now,
      });
    } else {
      freshDb.profiles
        .filter((p) => p.role === 'admin')
        .forEach((adminUser) => {
          freshDb.notifications.unshift({
            id: uid('notif'),
            recipient_id: adminUser.id,
            delivery_id: deliveryId,
            type: 'verification_review_required',
            title: 'Manual Verification Review Required',
            message: `Delivery ${deliveryCode} (${
              listing?.title || 'Food Batch'
            }) scored ${Math.round(similarityScore)}% similarity and requires Admin inspection.`,
            is_read: false,
            created_at: now,
          });
        });
    }

    freshDb.logs.unshift({
      id: uid('log'),
      actor_id: null,
      action:
        nextCompStatus === 'Matched'
          ? 'delivery_image_matched'
          : nextCompStatus === 'Not Matched'
          ? 'delivery_image_not_matched'
          : 'delivery_image_review_required',
      entity_type: 'delivery_task',
      entity_id: deliveryId,
      summary: `Comparison for ${deliveryCode} scored ${similarityScore}%. Image Comparison: ${nextCompStatus} | Delivery Status: ${nextDelStatus}.`,
      created_at: now,
    });

    saveDemoDb(freshDb);
    return enrichDelivery(freshDb.deliveries[freshIdx], freshDb);
  },

  async adminReviewDelivery({ deliveryId, decision, notes = '', adminProfile }) {
    if (adminProfile?.role !== 'admin') {
      throw new Error('Only authorized administrators can review delivery verifications.');
    }
    if (!['Manually Approved', 'Rejected'].includes(decision)) {
      throw new Error('Invalid verification review decision.');
    }
    const cleanNotes = typeof notes === 'string' ? notes.trim() : '';
    if (decision === 'Rejected' && !cleanNotes) {
      throw new Error('Please provide review notes when rejecting photo verification.');
    }

    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('admin_review_delivery_verification', {
        p_delivery_id: deliveryId,
        p_decision: decision,
        p_notes: cleanNotes || null,
      });
      if (error) throw error;
      return {
        ...data,
        delivery_code: formatDeliveryCode(data),
        delivery_status: getDeliveryStatus(data),
        image_comparison_status: getImageComparisonStatus(data),
      };
    }

    const db = loadDemoDb();
    const idx = db.deliveries.findIndex((d) => d.id === deliveryId);
    if (idx === -1) throw new Error('Delivery task not found.');
    const target = db.deliveries[idx];
    if (!target.rider_photo_path || !target.ngo_photo_path) {
      throw new Error('Both Riding Saviour and NGO photographs must be submitted first.');
    }

    const now = new Date().toISOString();
    const nextDelStatus = decision === 'Manually Approved' ? 'Verified' : 'Delivered';
    const nextEnumStatus = decision === 'Manually Approved' ? 'verified' : 'delivered';
    const deliveryCode = formatDeliveryCode(target);
    const listing = db.listings.find((l) => l.id === target.listing_id);

    db.deliveries[idx] = {
      ...target,
      image_comparison_status: decision,
      delivery_status: nextDelStatus,
      status: nextEnumStatus,
      admin_reviewed_by: adminProfile.id,
      admin_reviewed_at: now,
      admin_review_notes: cleanNotes || null,
    };

    db.verificationEvents.unshift({
      id: uid('ve'),
      delivery_id: deliveryId,
      actor_id: adminProfile.id,
      event_type:
        decision === 'Manually Approved' ? 'admin_manually_approved' : 'admin_rejected',
      delivery_status_after: nextDelStatus,
      image_comparison_status_after: decision,
      similarity_score: target.similarity_score,
      notes: cleanNotes || null,
      created_at: now,
    });

    const msg = `Admin ${
      decision === 'Manually Approved' ? 'approved' : 'rejected'
    } photo verification for ${deliveryCode} (${listing?.title || 'Food Batch'}).${
      cleanNotes ? ` Notes: ${cleanNotes}` : ''
    }`;

    [target.provider_id, target.ngo_id, target.volunteer_id]
      .filter(Boolean)
      .forEach((recipientId) => {
        db.notifications.unshift({
          id: uid('notif'),
          recipient_id: recipientId,
          delivery_id: deliveryId,
          type:
            decision === 'Manually Approved'
              ? 'delivery_verified'
              : 'verification_rejected',
          title:
            decision === 'Manually Approved'
              ? 'Delivery Manually Verified'
              : 'Photo Verification Rejected',
          message: msg,
          is_read: false,
          created_at: now,
        });
      });

    db.logs.unshift({
      id: uid('log'),
      actor_id: adminProfile.id,
      action:
        decision === 'Manually Approved'
          ? 'admin_delivery_approved'
          : 'admin_delivery_rejected',
      entity_type: 'delivery_task',
      entity_id: deliveryId,
      summary: `Admin marked ${deliveryCode} Image Comparison as ${decision} (Delivery Status: ${nextDelStatus}).`,
      created_at: now,
    });

    saveDemoDb(db);
    return enrichDelivery(db.deliveries[idx], db);
  },

  async listVerificationEvents(deliveryId) {
    if (!deliveryId) return [];
    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('delivery_verification_events')
        .select('*')
        .eq('delivery_id', deliveryId)
        .order('created_at', { ascending: false });
      if (error) return [];
      return data || [];
    }

    const db = loadDemoDb();
    return (db.verificationEvents || [])
      .filter((e) => e.delivery_id === deliveryId)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  },

  async getVerificationSettings() {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('verification_settings')
        .select('*')
        .eq('id', 1)
        .maybeSingle();
      if (!error && data) return data;
      return { id: 1, similarity_threshold: 70 };
    }
    const db = loadDemoDb();
    return db.verificationSettings || { id: 1, similarity_threshold: 70 };
  },

  async updateSimilarityThreshold(threshold, adminProfile) {
    const num = Number(threshold);
    if (!Number.isFinite(num) || num < 10 || num > 99) {
      throw new Error('Similarity threshold must be between 10 and 99.');
    }
    if (adminProfile?.role !== 'admin') {
      throw new Error('Only administrators can update the similarity threshold.');
    }

    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('update_similarity_threshold', {
        p_threshold: num,
      });
      if (error) throw error;
      return data;
    }

    const db = loadDemoDb();
    db.verificationSettings = {
      id: 1,
      similarity_threshold: Math.round(num * 100) / 100,
      updated_by: adminProfile.id,
      updated_at: new Date().toISOString(),
    };
    saveDemoDb(db);
    return db.verificationSettings;
  },

  async listNotifications(userId) {
    if (!userId) return [];
    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('recipient_id', userId)
        .order('created_at', { ascending: false })
        .limit(15);
      if (error) return [];
      return data || [];
    }

    const db = loadDemoDb();
    return (db.notifications || [])
      .filter((n) => n.recipient_id === userId)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .slice(0, 15);
  },

  async markNotificationRead(notificationId) {
    if (!notificationId) return;
    if (isSupabaseConfigured) {
      await supabase.rpc('mark_notification_read', {
        p_notification_id: notificationId,
      });
      return;
    }
    const db = loadDemoDb();
    db.notifications = (db.notifications || []).map((n) =>
      n.id === notificationId ? { ...n, is_read: true } : n
    );
    saveDemoDb(db);
  },

  subscribeToDeliveryUpdates(onUpdate) {
    if (typeof onUpdate !== 'function') return () => {};
    if (isSupabaseConfigured) {
      const channel = supabase
        .channel(`foodbridge-delivery-sync-${Math.random().toString(36).slice(2, 8)}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'food_listings' },
          () => onUpdate()
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'delivery_tasks' },
          () => onUpdate()
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'food_requests' },
          () => onUpdate()
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'notifications' },
          () => onUpdate()
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'community_reports' },
          () => onUpdate()
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'community_food_allocations' },
          () => onUpdate()
        )
        .subscribe();

      return () => {
        supabase.removeChannel(channel);
      };
    }

    const handleCustom = () => onUpdate();
    const handleStorage = (e) => {
      if (e.key === DEMO_STORAGE_KEY) onUpdate();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('foodbridge:demo-updated', handleCustom);
      window.addEventListener('storage', handleStorage);
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('foodbridge:demo-updated', handleCustom);
        window.removeEventListener('storage', handleStorage);
      }
    };
  },

  // ---------------------------------------------------------------------------
  // COMMUNITY HELP & COMMUNITY CARE
  // ---------------------------------------------------------------------------
  _applyDemoCommunityAllocations(db, listing, allocations, actorProfile) {
    const now = new Date().toISOString();
    let totalNew = 0;
    const reports = db.communityReports || [];
    const allocs = db.communityAllocations || [];

    for (const item of allocations) {
      const qty = Number(item.allocated_quantity);
      const reportIdx = reports.findIndex((r) => r.id === item.community_report_id);
      if (reportIdx === -1) throw new Error('Community Help report not found.');
      const report = reports[reportIdx];
      if (report.status !== 'active') {
        throw new Error(`Report ${report.report_code || report.id} already has an offered food batch and is locked.`);
      }
      const dup = allocs.some(
        (a) =>
          a.community_report_id === report.id &&
          a.allocation_status !== 'cancelled'
      );
      if (dup) {
        throw new Error(`Report ${report.report_code || report.id} already has an offered food batch.`);
      }
      totalNew += qty;
      const allocRow = {
        id: uid('demo-alloc'),
        food_listing_id: listing.id,
        community_report_id: report.id,
        provider_id: listing.provider_id,
        ngo_id: null,
        volunteer_id: null,
        allocated_quantity: qty,
        allocation_status: 'allocated',
        delivery_mode: 'volunteer',
        food_request_id: null,
        notes: null,
        created_at: now,
        updated_at: now,
      };
      allocs.unshift(allocRow);

      if (report.status === 'active') {
        reports[reportIdx] = { ...report, status: 'matched', updated_at: now };
      }

      db.notifications = db.notifications || [];
      db.notifications.unshift({
        id: uid('notif'),
        recipient_id: report.reporter_id,
        type: 'community_care_available',
        title: 'Community Care Food Matched',
        message: `${actorProfile.organization_name || actorProfile.full_name} reserved ${qty} servings from "${listing.title}" for report ${report.report_code || report.id}.`,
        is_read: false,
        created_at: now,
      });
    }

    const avail = listing.available_quantity ?? listing.servings_estimate;
    if (totalNew > avail) {
      throw new Error(`Requested allocation (${totalNew} servings) exceeds available batch quantity (${avail} servings).`);
    }

    listing.allocated_quantity = Number(listing.allocated_quantity || 0) + totalNew;
    listing.available_quantity = Math.max(0, Number(listing.servings_estimate) - listing.allocated_quantity);
    if (listing.available_quantity <= 0) {
      listing.status = 'reserved';
    }

    // Notify verified NGOs
    const ngos = (db.profiles || []).filter(
      (p) => p.role === 'ngo' && p.verification_status === 'verified'
    );
    for (const ngo of ngos) {
      db.notifications.unshift({
        id: uid('notif'),
        recipient_id: ngo.id,
        type: 'community_care_ngo_alert',
        title: 'Community Care Batch Available for Coordination',
        message: `Community Care batch "${listing.title}" (${totalNew} servings across ${allocations.length} report(s)) is ready for NGO coordination.`,
        is_read: false,
        created_at: now,
      });
    }

    db.communityReports = reports;
    db.communityAllocations = allocs;
  },

  async uploadCommunityReportPhoto(file, userId) {
    if (!file) throw new Error('A photograph is required for Community Help reports.');
    if (isSupabaseConfigured) {
      const sessionUser = await getAuthenticatedSessionUser();
      const ext = file.name?.split('.').pop()?.toLowerCase() || 'jpg';
      const safeExt = ['jpg', 'jpeg', 'png', 'webp'].includes(ext) ? ext : 'jpg';
      const path = `${sessionUser.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${safeExt}`;
      const { error } = await supabase.storage
        .from('community-reports')
        .upload(path, file, {
          cacheControl: '3600',
          upsert: false,
          contentType: file.type || 'image/jpeg',
        });
      if (error) throw error;
      return path;
    }

    return compressImageToDataUrl(file, 720);
  },

  async getCommunityReportPhotoUrl(photoPath) {
    if (!photoPath) return null;
    if (
      photoPath.startsWith('data:') ||
      photoPath.startsWith('http://') ||
      photoPath.startsWith('https://')
    ) {
      return photoPath;
    }
    if (!isSupabaseConfigured) return photoPath;
    const { data, error } = await supabase.storage
      .from('community-reports')
      .createSignedUrl(photoPath, 3600);
    if (error) return null;
    return data?.signedUrl || null;
  },

  async listCommunityReports({ status } = {}) {
    if (isSupabaseConfigured) {
      let query = supabase
        .from('community_reports')
        .select('*')
        .order('reported_at', { ascending: false });
      if (status && status !== 'all') {
        query = query.eq('status', status);
      }
      const { data, error } = await query;
      if (error) throw error;
      const rows = data || [];
      const ids = [];
      for (const r of rows) {
        if (r.reporter_id) ids.push(r.reporter_id);
        if (r.assigned_ngo_id) ids.push(r.assigned_ngo_id);
        if (r.assigned_volunteer_id) ids.push(r.assigned_volunteer_id);
      }
      const pMap = await enrichSupabaseParticipantMaps(ids);
      return rows.map((r) => ({
        ...r,
        reporter: pMap.get(r.reporter_id) || null,
        assigned_ngo: r.assigned_ngo_id ? pMap.get(r.assigned_ngo_id) || null : null,
        assigned_volunteer: r.assigned_volunteer_id
          ? pMap.get(r.assigned_volunteer_id) || null
          : null,
      }));
    }

    const db = loadDemoDb();
    let rows = (db.communityReports || []).map((r) => ({
      ...r,
      reporter: db.profiles.find((p) => p.id === r.reporter_id) || null,
      assigned_ngo: r.assigned_ngo_id
        ? db.profiles.find((p) => p.id === r.assigned_ngo_id) || null
        : null,
      assigned_volunteer: r.assigned_volunteer_id
        ? db.profiles.find((p) => p.id === r.assigned_volunteer_id) || null
        : null,
    }));
    if (status && status !== 'all') {
      rows = rows.filter((r) => r.status === status);
    }
    return rows.sort((a, b) => new Date(b.reported_at) - new Date(a.reported_at));
  },

  async createCommunityReport(payload, actorProfile) {
    if (!hasCapability(actorProfile, 'volunteer')) {
      throw new Error('Only Riding Saviours can create Community Help reports.');
    }
    if (actorProfile?.verification_status === 'rejected') {
      throw new Error('Rejected accounts cannot submit Community Help reports.');
    }
    if (!payload.photoFile && !payload.photo_path) {
      throw new Error('Please capture or upload a photograph of the person/people requiring assistance.');
    }
    if (!Array.isArray(payload.assistance_types) || payload.assistance_types.length === 0) {
      throw new Error('Select at least one type of assistance required.');
    }
    if (!isValidCoordinates(payload.latitude, payload.longitude)) {
      throw new Error('Valid GPS latitude and longitude are required.');
    }
    if (!payload.address || !String(payload.address).trim()) {
      throw new Error('A readable address is required.');
    }

    const photoPath = payload.photoFile
      ? await this.uploadCommunityReportPhoto(payload.photoFile, actorProfile.id)
      : payload.photo_path;

    const cleanPeopleCount =
      payload.people_count !== undefined &&
      payload.people_count !== null &&
      String(payload.people_count).trim() !== ''
        ? Math.max(1, Number(payload.people_count))
        : null;

    const now = new Date().toISOString();

    if (isSupabaseConfigured) {
      const sessionUser = await getAuthenticatedSessionUser();
      const { data, error } = await supabase
        .from('community_reports')
        .insert({
          reporter_id: sessionUser.id,
          photo_path: photoPath,
          description: payload.description ? String(payload.description).trim() : null,
          people_count: cleanPeopleCount,
          assistance_types: payload.assistance_types,
          latitude: Number(payload.latitude),
          longitude: Number(payload.longitude),
          address: String(payload.address).trim(),
          status: 'active',
          reported_at: now,
        })
        .select('*')
        .single();
      if (error) throw error;
      await supabase.from('activity_logs').insert({
        actor_id: sessionUser.id,
        action: 'community_report_created',
        entity_type: 'community_report',
        entity_id: data.id,
        summary: `${actorProfile.full_name} filed Community Help report ${data.report_code || ''} at ${data.address}.`,
      });
      return { ...data, reporter: actorProfile };
    }

    const db = loadDemoDb();
    const nextNum = String((db.communityReports?.length || 0) + 1).padStart(3, '0');
    const newReport = {
      id: uid('demo-cr'),
      report_code: `CH-${nextNum}`,
      reporter_id: actorProfile.id,
      photo_path: photoPath,
      description: payload.description ? String(payload.description).trim() : null,
      people_count: cleanPeopleCount,
      assistance_types: payload.assistance_types,
      latitude: Number(payload.latitude),
      longitude: Number(payload.longitude),
      address: String(payload.address).trim(),
      status: 'active',
      assigned_ngo_id: null,
      assigned_volunteer_id: null,
      reported_at: now,
      created_at: now,
      updated_at: now,
    };
    db.communityReports = [newReport, ...(db.communityReports || [])];
    db.logs.unshift({
      id: uid('log'),
      actor_id: actorProfile.id,
      action: 'community_report_created',
      entity_type: 'community_report',
      entity_id: newReport.id,
      summary: `${actorProfile.full_name} filed Community Help report ${newReport.report_code} at ${newReport.address}.`,
      created_at: now,
    });
    saveDemoDb(db);
    return { ...newReport, reporter: actorProfile };
  },

  async updateCommunityReportStatus(reportId, status, actorProfile) {
    if (actorProfile?.role !== 'admin') {
      throw new Error('Only Platform Admins can update Community Help report status.');
    }
    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('admin_update_community_report_status', {
        p_report_id: reportId,
        p_status: status,
      });
      if (error) throw error;
      return data;
    }

    const db = loadDemoDb();
    const now = new Date().toISOString();
    const idx = (db.communityReports || []).findIndex((r) => r.id === reportId);
    if (idx === -1) throw new Error('Report not found.');
    db.communityReports[idx] = {
      ...db.communityReports[idx],
      status,
      completed_at: status === 'completed' ? now : db.communityReports[idx].completed_at,
      updated_at: now,
    };
    if (status === 'completed') {
      db.communityAllocations = (db.communityAllocations || []).map((a) =>
        a.community_report_id === reportId && a.allocation_status !== 'cancelled'
          ? { ...a, allocation_status: 'completed', updated_at: now }
          : a
      );
    }
    saveDemoDb(db);
    return db.communityReports[idx];
  },

  async listCommunityAllocations({ listingId, reportId, ngoId, providerId } = {}) {
    if (isSupabaseConfigured) {
      let query = supabase
        .from('community_food_allocations')
        .select(`
          *,
          listing:food_listings(*),
          report:community_reports(*)
        `)
        .order('created_at', { ascending: false });
      if (listingId) query = query.eq('food_listing_id', listingId);
      if (reportId) query = query.eq('community_report_id', reportId);
      if (ngoId) query = query.eq('ngo_id', ngoId);
      if (providerId) query = query.eq('provider_id', providerId);
      const { data, error } = await query;
      if (error) throw error;
      const rows = data || [];
      const ids = [];
      for (const a of rows) {
        if (a.provider_id) ids.push(a.provider_id);
        if (a.ngo_id) ids.push(a.ngo_id);
        if (a.volunteer_id) ids.push(a.volunteer_id);
        if (a.report?.reporter_id) ids.push(a.report.reporter_id);
      }
      const pMap = await enrichSupabaseParticipantMaps(ids);
      return rows.map((a) => ({
        ...a,
        provider: pMap.get(a.provider_id) || null,
        ngo: a.ngo_id ? pMap.get(a.ngo_id) || null : null,
        volunteer: a.volunteer_id ? pMap.get(a.volunteer_id) || null : null,
        report: a.report
          ? { ...a.report, reporter: pMap.get(a.report.reporter_id) || null }
          : null,
      }));
    }

    const db = loadDemoDb();
    let rows = (db.communityAllocations || []).map((a) => {
      const listing = db.listings.find((l) => l.id === a.food_listing_id) || null;
      const report = (db.communityReports || []).find((r) => r.id === a.community_report_id) || null;
      return {
        ...a,
        listing: listing ? enrichListing(listing, db.profiles) : null,
        report: report
          ? {
              ...report,
              reporter: db.profiles.find((p) => p.id === report.reporter_id) || null,
            }
          : null,
        provider: db.profiles.find((p) => p.id === a.provider_id) || null,
        ngo: a.ngo_id ? db.profiles.find((p) => p.id === a.ngo_id) || null : null,
        volunteer: a.volunteer_id
          ? db.profiles.find((p) => p.id === a.volunteer_id) || null
          : null,
      };
    });
    if (listingId) rows = rows.filter((a) => a.food_listing_id === listingId);
    if (reportId) rows = rows.filter((a) => a.community_report_id === reportId);
    if (ngoId) rows = rows.filter((a) => a.ngo_id === ngoId);
    if (providerId) rows = rows.filter((a) => a.provider_id === providerId);
    return rows.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  },

  async coordinateCommunityCare({ allocationId, deliveryMode = 'volunteer', notes = '', ngoProfile }) {
    if (ngoProfile?.role !== 'ngo' || ngoProfile?.verification_status !== 'verified') {
      throw new Error('Only verified NGOs can coordinate Community Care assistance.');
    }
    if (!['volunteer', 'self_pickup'].includes(deliveryMode)) {
      throw new Error('Choose Riding Saviour delivery or NGO self-pickup.');
    }

    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('ngo_coordinate_community_care', {
        p_allocation_id: allocationId,
        p_delivery_mode: deliveryMode,
        p_notes: notes || null,
      });
      if (error) throw error;
      return data;
    }

    const db = loadDemoDb();
    const now = new Date().toISOString();
    const idx = (db.communityAllocations || []).findIndex((a) => a.id === allocationId);
    if (idx === -1) throw new Error('Allocation not found.');
    const alloc = db.communityAllocations[idx];
    if (alloc.allocation_status !== 'allocated' || alloc.ngo_id) {
      throw new Error('This allocation has already been coordinated.');
    }
    const reportIdx = (db.communityReports || []).findIndex(
      (r) => r.id === alloc.community_report_id
    );
    const report = reportIdx !== -1 ? db.communityReports[reportIdx] : null;

    const reqId = uid('demo-req');
    const newReq = {
      id: reqId,
      listing_id: alloc.food_listing_id,
      ngo_id: ngoProfile.id,
      requested_servings: alloc.allocated_quantity,
      delivery_preference: deliveryMode,
      status: 'approved',
      ngo_notes: notes || `Community Care coordination for ${report?.report_code || 'report'}`,
      provider_response_note: 'Auto-approved via Community Care allocation',
      pickup_status: deliveryMode === 'self_pickup' ? 'pending_pickup' : null,
      image_verification_status: 'pending',
      community_allocation_id: alloc.id,
      created_at: now,
    };
    db.requests.unshift(newReq);

    if (deliveryMode === 'volunteer') {
      const nextNum = String((db.deliveries?.length || 0) + 1).padStart(3, '0');
      db.deliveries.unshift(
        normalizeDemoDelivery({
          id: uid('demo-del'),
          delivery_code: `FB-DEL-${nextNum}`,
          listing_id: alloc.food_listing_id,
          request_id: reqId,
          provider_id: alloc.provider_id,
          ngo_id: ngoProfile.id,
          volunteer_id: null,
          status: 'awaiting_volunteer',
          delivery_status: 'Pending',
          image_comparison_status: 'Pending',
          delivery_notes: `Community Care delivery for ${report?.report_code || 'Report'} (${report?.address || ''})`,
          created_at: now,
        })
      );
    }

    db.communityAllocations[idx] = {
      ...alloc,
      ngo_id: ngoProfile.id,
      delivery_mode: deliveryMode,
      food_request_id: reqId,
      allocation_status: 'ngo_accepted',
      notes: notes || alloc.notes,
      updated_at: now,
    };

    if (reportIdx !== -1) {
      db.communityReports[reportIdx] = {
        ...report,
        assigned_ngo_id: ngoProfile.id,
        status: 'in_progress',
        updated_at: now,
      };
    }

    db.notifications = db.notifications || [];
    db.notifications.unshift({
      id: uid('notif'),
      recipient_id: alloc.provider_id,
      type: 'community_care_ngo_accepted',
      title: 'NGO Accepted Community Care Coordination',
      message: `${ngoProfile.organization_name || ngoProfile.full_name} accepted coordination (${deliveryMode}) for ${report?.report_code || 'report'}.`,
      is_read: false,
      created_at: now,
    });

    db.logs.unshift({
      id: uid('log'),
      actor_id: ngoProfile.id,
      action: 'community_care_ngo_accepted',
      entity_type: 'community_food_allocation',
      entity_id: alloc.id,
      summary: `${ngoProfile.organization_name || ngoProfile.full_name} accepted Community Care allocation for ${report?.report_code || 'report'}.`,
      created_at: now,
    });

    saveDemoDb(db);
    return db.communityAllocations[idx];
  },

  async claimCommunityCareAllocation(allocationId, volunteerProfile) {
    if (!hasCapability(volunteerProfile, 'volunteer')) {
      throw new Error('Only Riding Saviours can claim Community Care deliveries.');
    }
    if (volunteerProfile?.verification_status === 'rejected') {
      throw new Error('Rejected accounts cannot claim deliveries.');
    }

    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('claim_community_care_allocation', {
        p_allocation_id: allocationId,
      });
      if (error) throw error;
      return data;
    }

    const db = loadDemoDb();
    const now = new Date().toISOString();
    const idx = (db.communityAllocations || []).findIndex((a) => a.id === allocationId);
    if (idx === -1) throw new Error('Community Care allocation not found.');
    const alloc = db.communityAllocations[idx];
    if (alloc.allocation_status !== 'allocated' || alloc.volunteer_id) {
      throw new Error('This Community Care delivery has already been claimed.');
    }

    db.communityAllocations[idx] = {
      ...alloc,
      volunteer_id: volunteerProfile.id,
      allocation_status: 'rider_assigned',
      updated_at: now,
    };

    const reportIdx = (db.communityReports || []).findIndex(
      (r) => r.id === alloc.community_report_id
    );
    const report = reportIdx !== -1 ? db.communityReports[reportIdx] : null;
    if (reportIdx !== -1) {
      db.communityReports[reportIdx] = {
        ...report,
        assigned_volunteer_id: volunteerProfile.id,
        status: 'in_progress',
        updated_at: now,
      };
    }

    db.notifications = db.notifications || [];
    db.notifications.unshift({
      id: uid('notif'),
      recipient_id: alloc.provider_id,
      type: 'community_care_rider_assigned',
      title: 'Riding Saviour Claimed Community Care Pickup',
      message: `${volunteerProfile.full_name} claimed pickup for report ${report?.report_code || ''}.`,
      is_read: false,
      created_at: now,
    });

    db.logs.unshift({
      id: uid('log'),
      actor_id: volunteerProfile.id,
      action: 'community_care_rider_claimed',
      entity_type: 'community_food_allocation',
      entity_id: alloc.id,
      summary: `${volunteerProfile.full_name} claimed Community Care delivery for ${report?.report_code || 'report'}.`,
      created_at: now,
    });

    saveDemoDb(db);
    return db.communityAllocations[idx];
  },

  async pickupCommunityCareAllocation(allocationId, volunteerProfile) {
    if (!hasCapability(volunteerProfile, 'volunteer')) {
      throw new Error('Only Riding Saviours can update Community Care pickup status.');
    }

    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('pickup_community_care_allocation', {
        p_allocation_id: allocationId,
      });
      if (error) throw error;
      return data;
    }

    const db = loadDemoDb();
    const now = new Date().toISOString();
    const idx = (db.communityAllocations || []).findIndex((a) => a.id === allocationId);
    if (idx === -1) throw new Error('Community Care allocation not found.');
    const alloc = db.communityAllocations[idx];
    if (alloc.volunteer_id !== volunteerProfile.id) {
      throw new Error('Only the assigned Riding Saviour can mark this batch picked up.');
    }
    if (alloc.allocation_status !== 'rider_assigned') {
      throw new Error('Allocation must be claimed before marking picked up.');
    }

    db.communityAllocations[idx] = {
      ...alloc,
      allocation_status: 'picked_up',
      picked_up_at: now,
      updated_at: now,
    };

    const listingIdx = db.listings.findIndex((l) => l.id === alloc.food_listing_id);
    if (listingIdx !== -1 && ['available', 'reserved'].includes(db.listings[listingIdx].status)) {
      db.listings[listingIdx].status = 'in_transit';
    }

    saveDemoDb(db);
    return db.communityAllocations[idx];
  },

  async verifyCommunityCareDelivery({ allocationId, photoFile, notes = '', volunteerProfile }) {
    if (!hasCapability(volunteerProfile, 'volunteer')) {
      throw new Error('Only Riding Saviours can verify Community Care delivery.');
    }
    if (!photoFile) {
      throw new Error('A live delivery verification photograph is required.');
    }

    const photoPath = await this.uploadCommunityReportPhoto(photoFile, volunteerProfile.id);

    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('verify_community_care_delivery', {
        p_allocation_id: allocationId,
        p_photo_path: photoPath,
        p_notes: notes || null,
      });
      if (error) throw error;
      return data;
    }

    const db = loadDemoDb();
    const now = new Date().toISOString();
    const idx = (db.communityAllocations || []).findIndex((a) => a.id === allocationId);
    if (idx === -1) throw new Error('Community Care allocation not found.');
    const alloc = db.communityAllocations[idx];
    if (alloc.volunteer_id !== volunteerProfile.id) {
      throw new Error('Only the assigned Riding Saviour can verify this delivery.');
    }
    if (alloc.allocation_status !== 'picked_up') {
      throw new Error('Batch must be marked picked up before verifying delivery.');
    }

    db.communityAllocations[idx] = {
      ...alloc,
      allocation_status: 'completed',
      delivery_verification_photo_path: photoPath,
      delivered_at: now,
      verified_at: now,
      notes: notes || alloc.notes,
      updated_at: now,
    };

    const reportIdx = (db.communityReports || []).findIndex(
      (r) => r.id === alloc.community_report_id
    );
    const report = reportIdx !== -1 ? db.communityReports[reportIdx] : null;
    if (reportIdx !== -1) {
      db.communityReports[reportIdx] = {
        ...report,
        status: 'completed',
        completed_at: now,
        updated_at: now,
      };
    }

    const pendingCount = (db.communityAllocations || []).filter(
      (a) =>
        a.food_listing_id === alloc.food_listing_id &&
        !['completed', 'cancelled'].includes(a.allocation_status)
    ).length;
    const listingIdx = db.listings.findIndex((l) => l.id === alloc.food_listing_id);
    if (
      listingIdx !== -1 &&
      pendingCount === 0 &&
      Number(db.listings[listingIdx].available_quantity ?? 0) <= 0
    ) {
      db.listings[listingIdx].status = 'completed';
    }

    db.notifications = db.notifications || [];
    db.notifications.unshift({
      id: uid('notif'),
      recipient_id: alloc.provider_id,
      type: 'community_care_delivered',
      title: 'Community Care Delivery Verified',
      message: `Food for report ${report?.report_code || ''} was delivered and verified with live photo.`,
      is_read: false,
      created_at: now,
    });

    db.logs.unshift({
      id: uid('log'),
      actor_id: volunteerProfile.id,
      action: 'community_care_delivery_verified',
      entity_type: 'community_food_allocation',
      entity_id: alloc.id,
      summary: `${volunteerProfile.full_name} delivered & verified Community Care food for ${report?.report_code || 'report'}.`,
      created_at: now,
    });

    saveDemoDb(db);
    return db.communityAllocations[idx];
  },

  // ---------------------------------------------------------------------------
  // ADMIN & ANALYTICS
  // ---------------------------------------------------------------------------
  async listUsers() {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      const users = data || [];
      const { data: capRows, error: capError } = await supabase
        .from('user_capabilities')
        .select('user_id, capability');
      if (capError && !isMissingCapabilitiesTableError(capError)) {
        throw formatCapabilityError(capError);
      }
      const capMap = new Map();
      for (const row of capRows || []) {
        if (!capMap.has(row.user_id)) capMap.set(row.user_id, new Set());
        capMap.get(row.user_id).add(row.capability);
      }
      return users.map((u) => {
        const set = new Set([u.role, ...(capMap.get(u.id) || [])]);
        return { ...u, capabilities: Array.from(set) };
      });
    }
    const db = loadDemoDb();
    return [...db.profiles]
      .map(normalizeDemoProfile)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  },

  async verifyUser(userId, verification_status, adminProfile, rejectionReason = '') {
    if (!['verified', 'rejected', 'pending'].includes(verification_status)) {
      throw new Error('Invalid verification status.');
    }
    const cleanReason = typeof rejectionReason === 'string' ? rejectionReason.trim() : '';
    if (verification_status === 'rejected' && !cleanReason) {
      throw new Error('Please provide a rejection reason when declining an account.');
    }

    if (isSupabaseConfigured) {
      const sessionUser = await getAuthenticatedSessionUser();
      const { error: rpcError } = await supabase.rpc('admin_verify_user', {
        target_user_id: userId,
        new_status: verification_status,
        reason: verification_status === 'rejected' ? cleanReason : null,
      });

      if (rpcError) {
        if (!isMissingRpcError(rpcError, 'admin_verify_user')) {
          throw rpcError;
        }
        // Fallback when SQL migration RPC has not been applied yet (still enforced by PostgreSQL is_admin() RLS)
        const patch = {
          verification_status,
          ...(verification_status === 'rejected'
            ? { rejection_reason: cleanReason }
            : { rejection_reason: null }),
        };
        const { data, error } = await supabase
          .from('profiles')
          .update(patch)
          .eq('id', userId)
          .select()
          .single();
        if (error) throw error;
        await supabase.from('activity_logs').insert({
          actor_id: sessionUser.id,
          action: 'user_verification_updated',
          entity_type: 'profile',
          entity_id: userId,
          summary:
            verification_status === 'rejected'
              ? `Admin marked ${data.organization_name || data.full_name} as rejected. Reason: ${cleanReason}`
              : `Admin marked ${data.organization_name || data.full_name} as ${verification_status}.`,
        });
      }

      return fetchSupabaseProfileWithCapabilities(userId);
    }

    if (adminProfile?.role !== 'admin') {
      throw new Error('Only authorized administrators can verify or reject accounts.');
    }
    if (userId === adminProfile.id) {
      throw new Error('Administrators cannot modify their own verification status.');
    }

    const db = loadDemoDb();
    const idx = db.profiles.findIndex((p) => p.id === userId);
    if (idx === -1) throw new Error('User not found.');
    db.profiles[idx] = {
      ...db.profiles[idx],
      verification_status,
      rejection_reason: verification_status === 'rejected' ? cleanReason : null,
    };
    db.logs.unshift({
      id: uid('log'),
      actor_id: adminProfile.id,
      action: 'user_verification_updated',
      entity_type: 'profile',
      entity_id: userId,
      summary:
        verification_status === 'rejected'
          ? `Admin marked ${db.profiles[idx].organization_name || db.profiles[idx].full_name} as rejected. Reason: ${cleanReason}`
          : `Admin marked ${db.profiles[idx].organization_name || db.profiles[idx].full_name} as ${verification_status}.`,
      created_at: new Date().toISOString(),
    });
    saveDemoDb(db);
    return normalizeDemoProfile(db.profiles[idx]);
  },

  async listActivityLogs() {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('activity_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(25);
      if (error) throw error;
      return data || [];
    }
    const db = loadDemoDb();
    return [...db.logs]
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .slice(0, 25);
  },

  async getCo2FactorPerMeal() {
    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase
          .from('platform_settings')
          .select('numeric_value')
          .eq('key', 'co2_factor_per_meal')
          .maybeSingle();
        if (
          !error &&
          data &&
          data.numeric_value !== null &&
          data.numeric_value !== undefined
        ) {
          const parsed = Number(data.numeric_value);
          if (Number.isFinite(parsed) && parsed >= 0) {
            return parsed;
          }
        }
      } catch {
        // Fall back safely to CO2_FACTOR_PER_MEAL on temporary DB/network errors
      }
    }
    return CO2_FACTOR_PER_MEAL;
  },

  async getPlatformStats() {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('get_platform_stats');
      if (!error && data) {
        const rawRpcFactor = data.co2FactorPerMeal;
        const parsedRpcFactor = Number(rawRpcFactor);
        const hasRpcFactor =
          rawRpcFactor !== null &&
          rawRpcFactor !== undefined &&
          Number.isFinite(parsedRpcFactor) &&
          parsedRpcFactor >= 0;
        const co2FactorPerMeal = hasRpcFactor
          ? parsedRpcFactor
          : await this.getCo2FactorPerMeal();

        return {
          totalMealsRescued: Number(data.totalMealsRescued) || 0,
          activeListingsCount: Number(data.activeListingsCount) || 0,
          verifiedNgos: Number(data.verifiedNgos) || 0,
          verifiedProviders: Number(data.verifiedProviders) || 0,
          completedDeliveries: Number(data.completedDeliveries) || 0,
          co2PreventedKg: Number(data.co2PreventedKg) || 0,
          co2FactorPerMeal,
        };
      }
    }

    const [listings, users, deliveries, co2FactorPerMeal] = await Promise.all([
      this.listListings({ includeAll: true }),
      isSupabaseConfigured ? Promise.resolve([]) : this.listUsers(),
      isSupabaseConfigured ? Promise.resolve([]) : Promise.resolve(loadDemoDb().deliveries),
      this.getCo2FactorPerMeal(),
    ]);

    const completedMeals = listings
      .filter((l) => l.status === 'completed')
      .reduce((acc, l) => acc + (Number(l.servings_estimate) || 0), 0);

    // Baseline historical impact in Demo Mode + live completed rescues
    const baselineMeals = isSupabaseConfigured ? 0 : 1240;
    const totalMealsRescued = baselineMeals + completedMeals;
    const activeListingsCount = listings.filter((l) =>
      ['available', 'requested'].includes(l.status)
    ).length;
    const verifiedNgos = users.filter(
      (u) => u.role === 'ngo' && u.verification_status === 'verified'
    ).length;
    const verifiedProviders = users.filter(
      (u) => hasCapability(u, 'provider') && u.verification_status === 'verified'
    ).length;
    const co2PreventedKg = estimateCo2PreventedKg(totalMealsRescued, co2FactorPerMeal);

    return {
      totalMealsRescued,
      activeListingsCount,
      verifiedNgos,
      verifiedProviders,
      completedDeliveries: deliveries.filter((d) =>
        ['Delivered', 'Verified'].includes(getDeliveryStatus(d))
      ).length,
      co2PreventedKg,
      co2FactorPerMeal,
    };
  },

  /**
   * Public-safe monthly CO₂ progress and 6-month trend.
   * Uses completed food listings only (already visible to anon via RLS) and
   * the same emission factor as getPlatformStats / getCo2FactorPerMeal.
   */
  async getPublicCo2Impact() {
    const co2FactorPerMeal = await this.getCo2FactorPerMeal();

    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('food_listings')
        .select('servings_estimate, status, updated_at, created_at')
        .eq('status', 'completed');
      if (!error) {
        return buildCo2ImpactFromCompletedListings(data || [], co2FactorPerMeal);
      }
      return buildCo2ImpactFromCompletedListings([], co2FactorPerMeal);
    }

    const db = loadDemoDb();
    return buildCo2ImpactFromCompletedListings(db.listings, co2FactorPerMeal);
  },
};
