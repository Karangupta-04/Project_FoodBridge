import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  DEMO_PROFILES,
  DEMO_LISTINGS,
  DEMO_REQUESTS,
  DEMO_DELIVERIES,
  DEMO_LOGS,
} from '../data/demoSeed';
import {
  compressImageToDataUrl,
  isValidCoordinates,
  getProfileCapabilities,
  hasCapability,
} from '../utils/formatters';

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

function formatCapabilityError(err) {
  if (isMissingCapabilitiesTableError(err)) {
    return new Error(
      "Database migration required: table 'public.user_capabilities' was not found in the Supabase schema cache. Run supabase/migrations/20261211_dual_role_capabilities.sql in the Supabase SQL Editor (including NOTIFY pgrst, 'reload schema') and try again."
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

function loadDemoDb() {
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.profiles && parsed?.listings) {
        return parsed;
      }
    }
  } catch {
    // Fall back to fresh seed
  }
  const initial = {
    profiles: structuredClone(DEMO_PROFILES),
    listings: structuredClone(DEMO_LISTINGS),
    requests: structuredClone(DEMO_REQUESTS),
    deliveries: structuredClone(DEMO_DELIVERIES),
    logs: structuredClone(DEMO_LOGS),
  };
  saveDemoDb(initial);
  return initial;
}

function saveDemoDb(db) {
  localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(db));
}

function enrichListing(listing, profiles) {
  const provider = profiles.find((p) => p.id === listing.provider_id) || null;
  return { ...listing, provider };
}

function enrichRequest(req, db) {
  const listing = db.listings.find((l) => l.id === req.listing_id) || null;
  const ngo = db.profiles.find((p) => p.id === req.ngo_id) || null;
  const provider = listing
    ? db.profiles.find((p) => p.id === listing.provider_id) || null
    : null;
  const delivery = db.deliveries.find((d) => d.request_id === req.id) || null;
  const volunteer = delivery?.volunteer_id
    ? db.profiles.find((p) => p.id === delivery.volunteer_id) || null
    : null;
  return {
    ...req,
    listing: listing ? { ...listing, provider } : null,
    ngo,
    delivery: delivery ? { ...delivery, volunteer } : null,
  };
}

function enrichDelivery(del, db) {
  const listing = db.listings.find((l) => l.id === del.listing_id) || null;
  const request = db.requests.find((r) => r.id === del.request_id) || null;
  const provider = db.profiles.find((p) => p.id === del.provider_id) || null;
  const ngo = db.profiles.find((p) => p.id === del.ngo_id) || null;
  const volunteer = del.volunteer_id
    ? db.profiles.find((p) => p.id === del.volunteer_id) || null
    : null;
  return { ...del, listing, request, provider, ngo, volunteer };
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
      deliveries: structuredClone(DEMO_DELIVERIES),
      logs: structuredClone(DEMO_LOGS),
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
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return null;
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
      const { error } = await supabase
        .from('profiles')
        .update(cleanUpdates)
        .eq('id', profileId);
      if (error) throw error;
      return fetchSupabaseProfileWithCapabilities(profileId);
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

    const label = targetCapability === 'provider' ? 'Food Provider' : 'Riding Volunteer';

    if (isSupabaseConfigured) {
      try {
        const { error: capError } = await supabase
          .from('user_capabilities')
          .insert({ user_id: actorProfile.id, capability: targetCapability });

        if (capError && capError.code !== '23505') {
          throw formatCapabilityError(capError);
        }

        await supabase.from('activity_logs').insert({
          actor_id: actorProfile.id,
          action: 'capability_activated',
          entity_type: 'profile',
          entity_id: actorProfile.id,
          summary: `${actorProfile.organization_name || actorProfile.full_name} activated ${label} capability.`,
        });

        return await fetchSupabaseProfileWithCapabilities(actorProfile.id);
      } catch (err) {
        throw formatCapabilityError(err);
      }
    }

    const db = loadDemoDb();
    const idx = db.profiles.findIndex((p) => p.id === actorProfile.id);
    if (idx === -1) throw new Error('Profile not found.');
    const nextCaps = Array.from(
      new Set([...getProfileCapabilities(db.profiles[idx]), targetCapability])
    );
    db.profiles[idx] = {
      ...db.profiles[idx],
      capabilities: nextCaps,
    };
    db.logs.unshift({
      id: uid('log'),
      actor_id: actorProfile.id,
      action: 'capability_activated',
      entity_type: 'profile',
      entity_id: actorProfile.id,
      summary: `${actorProfile.organization_name || actorProfile.full_name} activated ${label} capability.`,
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

  async listListings({ includeAll = true } = {}) {
    if (isSupabaseConfigured) {
      let query = supabase
        .from('food_listings')
        .select('*, provider:profiles!provider_id(*)')
        .order('created_at', { ascending: false });
      if (!includeAll) {
        query = query.in('status', ['available', 'requested']);
      }
      const { data, error } = await query;
      if (error) throw error;
      return data || [];
    }

    const db = loadDemoDb();
    let rows = db.listings.map((l) => enrichListing(l, db.profiles));
    if (!includeAll) {
      rows = rows.filter((l) => ['available', 'requested'].includes(l.status));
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

    const cleanPayload = {
      ...payload,
      quantity_value: Number(payload.quantity_value),
      servings_estimate: Number(payload.servings_estimate),
      prepared_at: payload.prepared_at || new Date().toISOString(),
      latitude: Number(payload.latitude),
      longitude: Number(payload.longitude),
    };

    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('food_listings')
        .insert({
          ...cleanPayload,
          provider_id: actorProfile.id,
          status: 'available',
        })
        .select('*, provider:profiles!provider_id(*)')
        .single();
      if (error) throw error;
      await supabase.from('activity_logs').insert({
        actor_id: actorProfile.id,
        action: 'listing_created',
        entity_type: 'food_listing',
        entity_id: data.id,
        summary: `${actorProfile.organization_name || actorProfile.full_name} listed ${cleanPayload.servings_estimate} meals (${cleanPayload.title}).`,
      });
      return data;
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
    db.logs.unshift({
      id: uid('log'),
      actor_id: actorProfile.id,
      action: 'listing_created',
      entity_type: 'food_listing',
      entity_id: newListing.id,
      summary: `${actorProfile.organization_name || actorProfile.full_name} listed ${cleanPayload.servings_estimate} meals (${cleanPayload.title}).`,
      created_at: new Date().toISOString(),
    });
    saveDemoDb(db);
    return enrichListing(newListing, db.profiles);
  },

  async updateListing(listingId, updates, actorProfile) {
    const cleanUpdates = { ...updates };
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
      let query = supabase
        .from('food_listings')
        .update(cleanUpdates)
        .eq('id', listingId);
      if (actorProfile?.id && actorProfile.role !== 'admin') {
        query = query.eq('provider_id', actorProfile.id);
      }
      const { data, error } = await query
        .select('*, provider:profiles!provider_id(*)')
        .single();
      if (error) throw error;
      if (actorProfile?.id) {
        await supabase.from('activity_logs').insert({
          actor_id: actorProfile.id,
          action: 'listing_updated',
          entity_type: 'food_listing',
          entity_id: listingId,
          summary: `${actorProfile.organization_name || actorProfile.full_name} updated listing "${data.title}".`,
        });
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
    if (isSupabaseConfigured) {
      let query = supabase
        .from('food_listings')
        .update({ status })
        .eq('id', listingId);
      if (actorProfile?.id && actorProfile.role !== 'admin') {
        query = query.eq('provider_id', actorProfile.id);
      }
      const { data, error } = await query.select().single();
      if (error) throw error;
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
      let query = supabase.from('food_listings').delete().eq('id', listingId);
      if (actorProfile?.id && actorProfile.role !== 'admin') {
        query = query.eq('provider_id', actorProfile.id);
      }
      const { error } = await query;
      if (error) throw error;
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
          ngo:profiles!ngo_id(*),
          listing:food_listings(*, provider:profiles!provider_id(*)),
          delivery:delivery_tasks(*, volunteer:profiles!volunteer_id(*))
        `)
        .order('created_at', { ascending: false });
      if (error) throw error;
      let rows = (data || []).map((r) => ({
        ...r,
        delivery: Array.isArray(r.delivery) ? r.delivery[0] || null : r.delivery,
      }));
      if (ngoId) rows = rows.filter((r) => r.ngo_id === ngoId);
      if (providerId) rows = rows.filter((r) => r.listing?.provider_id === providerId);
      return rows;
    }

    const db = loadDemoDb();
    let rows = db.requests.map((r) => enrichRequest(r, db));
    if (ngoId) rows = rows.filter((r) => r.ngo_id === ngoId);
    if (providerId) rows = rows.filter((r) => r.listing?.provider_id === providerId);
    return rows.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  },

  async createRequest({ listing, ngoProfile, requested_servings, delivery_preference, ngo_notes }) {
    if (ngoProfile?.verification_status !== 'verified') {
      throw new Error('Your NGO must be verified by an administrator before requesting food.');
    }

    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('food_requests')
        .insert({
          listing_id: listing.id,
          ngo_id: ngoProfile.id,
          requested_servings,
          delivery_preference,
          ngo_notes,
          status: 'pending',
        })
        .select()
        .single();
      if (error) throw error;

      if (listing.status === 'available') {
        await supabase
          .from('food_listings')
          .update({ status: 'requested' })
          .eq('id', listing.id);
      }

      await supabase.from('activity_logs').insert({
        actor_id: ngoProfile.id,
        action: 'request_created',
        entity_type: 'food_request',
        entity_id: data.id,
        summary: `${ngoProfile.organization_name} requested ${requested_servings} servings of "${listing.title}".`,
      });
      return data;
    }

    const db = loadDemoDb();
    const existingPending = db.requests.find(
      (r) => r.listing_id === listing.id && r.ngo_id === ngoProfile.id && r.status === 'pending'
    );
    if (existingPending) {
      throw new Error('You already have a pending request for this listing.');
    }
    const newReq = {
      id: uid('demo-req'),
      listing_id: listing.id,
      ngo_id: ngoProfile.id,
      requested_servings: Number(requested_servings),
      delivery_preference: delivery_preference || 'volunteer',
      status: 'pending',
      ngo_notes: ngo_notes || '',
      provider_response_note: null,
      created_at: new Date().toISOString(),
    };
    db.requests.unshift(newReq);
    const listingIdx = db.listings.findIndex((l) => l.id === listing.id);
    if (listingIdx !== -1 && db.listings[listingIdx].status === 'available') {
      db.listings[listingIdx].status = 'requested';
    }
    db.logs.unshift({
      id: uid('log'),
      actor_id: ngoProfile.id,
      action: 'request_created',
      entity_type: 'food_request',
      entity_id: newReq.id,
      summary: `${ngoProfile.organization_name} requested ${requested_servings} servings of "${listing.title}".`,
      created_at: new Date().toISOString(),
    });
    saveDemoDb(db);
    return enrichRequest(newReq, db);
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
      const { error: reqErr } = await supabase
        .from('food_requests')
        .update({
          status: approved ? 'approved' : 'rejected',
          provider_response_note: responseNote || null,
        })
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
          db.deliveries.unshift({
            id: uid('demo-del'),
            listing_id: request.listing_id,
            request_id: request.id,
            provider_id: providerProfile.id,
            ngo_id: request.ngo_id,
            volunteer_id: null,
            status: 'awaiting_volunteer',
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

  async confirmSelfPickupComplete(request, ngoProfile) {
    if (isSupabaseConfigured) {
      await supabase
        .from('food_requests')
        .update({ status: 'completed' })
        .eq('id', request.id);
      await supabase
        .from('food_listings')
        .update({ status: 'completed' })
        .eq('id', request.listing_id);
      await supabase.from('activity_logs').insert({
        actor_id: ngoProfile.id,
        action: 'self_pickup_completed',
        entity_type: 'food_request',
        entity_id: request.id,
        summary: `${ngoProfile.organization_name} collected ${request.requested_servings} servings directly.`,
      });
      return;
    }

    const db = loadDemoDb();
    const rIdx = db.requests.findIndex((r) => r.id === request.id);
    if (rIdx !== -1) db.requests[rIdx].status = 'completed';
    const lIdx = db.listings.findIndex((l) => l.id === request.listing_id);
    if (lIdx !== -1) db.listings[lIdx].status = 'completed';
    db.logs.unshift({
      id: uid('log'),
      actor_id: ngoProfile.id,
      action: 'self_pickup_completed',
      entity_type: 'food_request',
      entity_id: request.id,
      summary: `${ngoProfile.organization_name} collected ${request.requested_servings} servings directly.`,
      created_at: new Date().toISOString(),
    });
    saveDemoDb(db);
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
          request:food_requests(*),
          provider:profiles!provider_id(*),
          ngo:profiles!ngo_id(*),
          volunteer:profiles!volunteer_id(*)
        `)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data || [];
    }

    const db = loadDemoDb();
    return db.deliveries
      .map((d) => enrichDelivery(d, db))
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  },

  async claimDelivery(taskId, volunteerProfile) {
    if (!hasCapability(volunteerProfile, 'volunteer')) {
      throw new Error('Activate Riding Volunteer mode to accept delivery assignments.');
    }
    if (volunteerProfile?.verification_status !== 'verified') {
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
      if (existing.provider_id === volunteerProfile.id) {
        throw new Error('You cannot accept a delivery assignment for your own food listing.');
      }
      if (existing.volunteer_id || existing.status !== 'awaiting_volunteer') {
        throw new Error('This pickup has already been claimed by another volunteer.');
      }

      const { data, error } = await supabase
        .from('delivery_tasks')
        .update({
          volunteer_id: volunteerProfile.id,
          status: 'claimed',
          claimed_at: now,
        })
        .eq('id', taskId)
        .is('volunteer_id', null)
        .neq('provider_id', volunteerProfile.id)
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
    if (db.deliveries[idx].provider_id === volunteerProfile.id) {
      throw new Error('You cannot accept a delivery assignment for your own food listing.');
    }
    if (db.deliveries[idx].volunteer_id) {
      throw new Error('This pickup has already been claimed by another Riding Savior.');
    }
    db.deliveries[idx] = {
      ...db.deliveries[idx],
      volunteer_id: volunteerProfile.id,
      status: 'claimed',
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
      throw new Error('Activate Riding Volunteer mode to update delivery assignments.');
    }
    if (task.provider_id === volunteerProfile.id) {
      throw new Error('You cannot deliver your own food listing.');
    }
    if (task.volunteer_id && task.volunteer_id !== volunteerProfile.id) {
      throw new Error('Only the assigned volunteer can update this delivery.');
    }
    const now = new Date().toISOString();

    if (isSupabaseConfigured) {
      const taskPatch =
        nextStatus === 'picked_up'
          ? { status: 'picked_up', picked_up_at: now }
          : { status: 'delivered', delivered_at: now, delivery_notes: deliveryNotes };

      const { error } = await supabase
        .from('delivery_tasks')
        .update(taskPatch)
        .eq('id', task.id);
      if (error) throw error;

      const sharedStatus = nextStatus === 'picked_up' ? 'in_transit' : 'completed';
      await supabase
        .from('food_listings')
        .update({ status: sharedStatus })
        .eq('id', task.listing_id);
      await supabase
        .from('food_requests')
        .update({ status: sharedStatus })
        .eq('id', task.request_id);

      await supabase.from('activity_logs').insert({
        actor_id: volunteerProfile.id,
        action: nextStatus === 'picked_up' ? 'delivery_picked_up' : 'delivery_completed',
        entity_type: 'delivery_task',
        entity_id: task.id,
        summary:
          nextStatus === 'picked_up'
            ? `${volunteerProfile.full_name} picked up "${task.listing?.title}" and is en route.`
            : `${volunteerProfile.full_name} delivered ${task.request?.requested_servings || task.listing?.servings_estimate} meals to ${task.ngo?.organization_name}.`,
      });
      return;
    }

    const db = loadDemoDb();
    const idx = db.deliveries.findIndex((d) => d.id === task.id);
    if (idx === -1) throw new Error('Delivery task not found.');

    if (nextStatus === 'picked_up') {
      db.deliveries[idx] = {
        ...db.deliveries[idx],
        status: 'picked_up',
        picked_up_at: now,
      };
    } else {
      db.deliveries[idx] = {
        ...db.deliveries[idx],
        status: 'delivered',
        delivered_at: now,
        delivery_notes: deliveryNotes || 'Delivered safely and handed to NGO coordinator.',
      };
    }

    const sharedStatus = nextStatus === 'picked_up' ? 'in_transit' : 'completed';
    const lIdx = db.listings.findIndex((l) => l.id === task.listing_id);
    if (lIdx !== -1) db.listings[lIdx].status = sharedStatus;
    const rIdx = db.requests.findIndex((r) => r.id === task.request_id);
    if (rIdx !== -1) db.requests[rIdx].status = sharedStatus;

    db.logs.unshift({
      id: uid('log'),
      actor_id: volunteerProfile.id,
      action: nextStatus === 'picked_up' ? 'delivery_picked_up' : 'delivery_completed',
      entity_type: 'delivery_task',
      entity_id: task.id,
      summary:
        nextStatus === 'picked_up'
          ? `${volunteerProfile.full_name} picked up "${task.listing?.title}" and is en route.`
          : `${volunteerProfile.full_name} delivered ${task.request?.requested_servings || task.listing?.servings_estimate || 0} meals to ${task.ngo?.organization_name}.`,
      created_at: now,
    });
    saveDemoDb(db);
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

  async verifyUser(userId, verification_status, adminProfile) {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('profiles')
        .update({ verification_status })
        .eq('id', userId)
        .select()
        .single();
      if (error) throw error;
      await supabase.from('activity_logs').insert({
        actor_id: adminProfile.id,
        action: 'user_verification_updated',
        entity_type: 'profile',
        entity_id: userId,
        summary: `Admin marked ${data.organization_name || data.full_name} as ${verification_status}.`,
      });
      return fetchSupabaseProfileWithCapabilities(userId);
    }

    const db = loadDemoDb();
    const idx = db.profiles.findIndex((p) => p.id === userId);
    if (idx === -1) throw new Error('User not found.');
    db.profiles[idx] = { ...db.profiles[idx], verification_status };
    db.logs.unshift({
      id: uid('log'),
      actor_id: adminProfile.id,
      action: 'user_verification_updated',
      entity_type: 'profile',
      entity_id: userId,
      summary: `Admin marked ${db.profiles[idx].organization_name || db.profiles[idx].full_name} as ${verification_status}.`,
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

  async getPlatformStats() {
    const [listings, users, deliveries] = await Promise.all([
      this.listListings({ includeAll: true }),
      this.listUsers(),
      isSupabaseConfigured ? this.listDeliveries() : Promise.resolve(loadDemoDb().deliveries),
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
    const co2PreventedKg = Math.round(totalMealsRescued * 1.15);

    return {
      totalMealsRescued,
      activeListingsCount,
      verifiedNgos,
      verifiedProviders,
      completedDeliveries: deliveries.filter((d) => d.status === 'delivered').length,
      co2PreventedKg,
    };
  },
};
