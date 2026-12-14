import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  JOURNEY_LEVELS,
  RANKING_CAPS,
  computeJourneyProgress,
  evaluateMilestoneBadges,
  getTenureDays,
  isVerifiedDelivery,
  isVerifiedSelfPickup,
} from '../config/journey';
import {
  DEMO_CERTIFICATES,
  DEMO_MENTORSHIP_TIPS,
  DEMO_PROFILES,
  DEMO_RANKING_ADJUSTMENTS,
  DEMO_RANKING_FLAGS,
  DEMO_SPONSORSHIP_OFFERS,
  DEMO_THANK_YOU_NOTES,
} from '../data/demoSeed';

const DEMO_STORAGE_KEY = 'foodbridge_demo_v1';

function safeDisplayName(profile) {
  if (!profile) return 'Community Partner';
  const org = (profile.organization_name || '').trim();
  return org || profile.full_name || 'Community Partner';
}

function getUtcMonthBounds(now = new Date()) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0, 0));
  return {
    startMs: start.getTime(),
    endMs: end.getTime(),
    periodKey: `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`,
  };
}

function isInUtcMonth(iso, bounds) {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return false;
  return t >= bounds.startMs && t < bounds.endMs;
}

function utcDayKey(iso) {
  if (!iso) return 'unknown';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'unknown';
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
    d.getUTCDate()
  ).padStart(2, '0')}`;
}

function readDemoState() {
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        ...parsed,
        profiles: parsed.profiles || structuredClone(DEMO_PROFILES),
        listings: parsed.listings || [],
        requests: parsed.requests || [],
        deliveries: parsed.deliveries || [],
        logs: parsed.logs || [],
        notifications: parsed.notifications || [],
        rankingFlags: parsed.rankingFlags || structuredClone(DEMO_RANKING_FLAGS),
        rankingAdjustments: parsed.rankingAdjustments || structuredClone(DEMO_RANKING_ADJUSTMENTS),
        certificates: parsed.certificates || structuredClone(DEMO_CERTIFICATES),
        sponsorshipOffers: parsed.sponsorshipOffers || structuredClone(DEMO_SPONSORSHIP_OFFERS),
        thankYouNotes: parsed.thankYouNotes || structuredClone(DEMO_THANK_YOU_NOTES),
        mentorshipTips: parsed.mentorshipTips || structuredClone(DEMO_MENTORSHIP_TIPS),
      };
    }
  } catch {
    // ignore
  }
  return {
    profiles: structuredClone(DEMO_PROFILES),
    listings: [],
    requests: [],
    deliveries: [],
    logs: [],
    notifications: [],
    rankingFlags: structuredClone(DEMO_RANKING_FLAGS),
    rankingAdjustments: structuredClone(DEMO_RANKING_ADJUSTMENTS),
    certificates: structuredClone(DEMO_CERTIFICATES),
    sponsorshipOffers: structuredClone(DEMO_SPONSORSHIP_OFFERS),
    thankYouNotes: structuredClone(DEMO_THANK_YOU_NOTES),
    mentorshipTips: structuredClone(DEMO_MENTORSHIP_TIPS),
  };
}

function writeDemoState(db) {
  localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(db));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('foodbridge:demo-updated'));
  }
}

function isVerifiedListing(listing, deliveries, requests) {
  if (!listing || listing.status !== 'completed') return false;
  const hasVerifiedDel = (deliveries || []).some(
    (d) => d.listing_id === listing.id && isVerifiedDelivery(d)
  );
  if (hasVerifiedDel) return true;
  return (requests || []).some(
    (r) => r.listing_id === listing.id && isVerifiedSelfPickup(r)
  );
}

function isEligibleRidingSaviorProfile(profile) {
  if (!profile || profile.verification_status !== 'verified') return false;
  if (profile.role === 'volunteer') return true;
  return Array.isArray(profile.capabilities) && profile.capabilities.includes('volunteer');
}

function isEligibleProviderProfile(profile) {
  if (!profile || profile.verification_status !== 'verified') return false;
  if (profile.role === 'provider') return true;
  return Array.isArray(profile.capabilities) && profile.capabilities.includes('provider');
}

function computeDemoEarnedDates({ role, createdAt, entries = [] }) {
  const dates = {};
  if (!createdAt) return dates;
  const startMs = new Date(createdAt).getTime();
  if (Number.isNaN(startMs)) return dates;

  const sorted = [...entries]
    .filter((e) => e.timestamp && !Number.isNaN(new Date(e.timestamp).getTime()))
    .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  const category = role === 'volunteer' ? 'volunteer' : role === 'ngo' ? 'ngo' : 'provider';
  const nowMs = Date.now();

  for (const lvl of JOURNEY_LEVELS) {
    const reqContribution = lvl.thresholds[category];
    const tenureUnlockMs = startMs + lvl.tenureDays * 86400000;
    if (nowMs < tenureUnlockMs) continue;

    let running = 0;
    let contributionUnlockMs = null;
    for (const item of sorted) {
      running += Number(item.amount) || 0;
      if (running >= reqContribution) {
        contributionUnlockMs = new Date(item.timestamp).getTime();
        break;
      }
    }
    if (contributionUnlockMs !== null) {
      dates[lvl.key] = new Date(Math.max(contributionUnlockMs, tenureUnlockMs)).toISOString();
    }
  }
  return dates;
}

function getVerifiedListingCompletionIso(listing, deliveries, requests) {
  if (!listing || listing.status !== 'completed') return null;

  const linkedVerifiedDel = (deliveries || []).filter(
    (d) => d.listing_id === listing.id && isVerifiedDelivery(d)
  );
  if (linkedVerifiedDel.length > 0) {
    const timestamps = linkedVerifiedDel
      .map((d) => d.ngo_verified_at || d.comparison_completed_at || d.admin_reviewed_at)
      .filter(Boolean)
      .sort();
    return listing.completed_at || timestamps[timestamps.length - 1] || null;
  }

  const linkedVerifiedPickup = (requests || []).filter(
    (r) => r.listing_id === listing.id && isVerifiedSelfPickup(r)
  );
  if (linkedVerifiedPickup.length > 0) {
    const timestamps = linkedVerifiedPickup
      .map((r) => r.verified_at || r.admin_reviewed_at)
      .filter(Boolean)
      .sort();
    return listing.completed_at || timestamps[timestamps.length - 1] || null;
  }

  return null;
}

function computeDemoScores(db, { category, period }) {
  const bounds = getUtcMonthBounds();
  const flags = db.rankingFlags || [];
  const adjustments = db.rankingAdjustments || [];
  const profilesById = new Map((db.profiles || []).map((p) => [p.id, p]));
  const scores = new Map();

  if (category === 'provider') {
    const seenListings = new Set();
    const dailyMap = new Map(); // `${providerId}::${day}` => { providerId, dayStr, sum }

    for (const listing of db.listings || []) {
      if (seenListings.has(listing.id)) continue;
      if (!isVerifiedListing(listing, db.deliveries, db.requests)) continue;
      const verifiedIso = getVerifiedListingCompletionIso(listing, db.deliveries, db.requests);
      seenListings.add(listing.id);

      if (period === 'this_month' && !isInUtcMonth(verifiedIso, bounds)) continue;

      const flag = flags.find(
        (f) => f.entity_type === 'food_listing' && f.entity_id === listing.id && f.flag_type === 'over_listing_cap'
      );
      const rawServings = Number(listing.servings_estimate) || 0;
      let credited = Math.min(rawServings, RANKING_CAPS.maxServingsPerListing);
      if (flag?.status === 'excluded') {
        credited = 0;
      } else if (flag?.status === 'approved_full_credit') {
        credited = rawServings;
      }

      const dayStr = utcDayKey(verifiedIso);
      if (dayStr === 'unknown') {
        // Unknown completion date: apply per-listing cap, but never group into a single UTC day cap.
        scores.set(listing.provider_id, (scores.get(listing.provider_id) || 0) + credited);
      } else {
        const dayKey = `${listing.provider_id}::${dayStr}`;
        const prev = dailyMap.get(dayKey) || { providerId: listing.provider_id, dayStr, sum: 0 };
        prev.sum += credited;
        dailyMap.set(dayKey, prev);
      }
    }

    for (const entry of dailyMap.values()) {
      let cappedDay = entry.sum;
      if (entry.sum > RANKING_CAPS.maxServingsPerProviderPerDay) {
        const dailyFlag = flags.find(
          (f) =>
            f.user_id === entry.providerId &&
            f.flag_type === 'over_daily_cap' &&
            f.flag_date === entry.dayStr
        );
        cappedDay = RANKING_CAPS.maxServingsPerProviderPerDay;
        if (dailyFlag?.status === 'excluded') {
          cappedDay = 0;
        } else if (dailyFlag?.status === 'approved_full_credit') {
          cappedDay = entry.sum;
        }
      }
      scores.set(entry.providerId, (scores.get(entry.providerId) || 0) + cappedDay);
    }
  } else {
    const seenDeliveries = new Set();
    for (const del of db.deliveries || []) {
      if (seenDeliveries.has(del.id)) continue;
      if (!del.volunteer_id || !isVerifiedDelivery(del)) continue;
      seenDeliveries.add(del.id);

      const excluded = flags.some(
        (f) => f.entity_type === 'delivery_task' && f.entity_id === del.id && f.status === 'excluded'
      );
      if (excluded) continue;

      const verifiedIso =
        del.ngo_verified_at || del.comparison_completed_at || del.admin_reviewed_at;
      if (period === 'this_month' && !isInUtcMonth(verifiedIso, bounds)) continue;

      scores.set(del.volunteer_id, (scores.get(del.volunteer_id) || 0) + 1);
    }
  }

  for (const adj of adjustments) {
    if (adj.category !== category) continue;
    if (period === 'this_month' && !isInUtcMonth(adj.created_at, bounds)) continue;
    if (scores.has(adj.user_id) || Number(adj.delta_value) > 0) {
      scores.set(adj.user_id, Math.max(0, (scores.get(adj.user_id) || 0) + (Number(adj.delta_value) || 0)));
    }
  }

  const rows = [];
  for (const [userId, total] of scores.entries()) {
    const prof = profilesById.get(userId);
    if (!prof || prof.verification_status !== 'verified' || total <= 0) continue;
    const tenureDays = getTenureDays(prof.created_at);
    const progress = computeJourneyProgress({
      role: category,
      contributionTotal: total,
      tenureDays,
    });
    rows.push({
      userId,
      display_name: safeDisplayName(prof),
      leaderboard_visible: prof.leaderboard_visible !== false,
      contribution_total: total,
      tenure_days: tenureDays,
      badge_level: progress.currentLevel?.key || 'none',
    });
  }

  rows.sort(
    (a, b) =>
      b.contribution_total - a.contribution_total ||
      b.tenure_days - a.tenure_days ||
      a.display_name.localeCompare(b.display_name)
  );

  return rows;
}

export const journeyService = {
  async getLeaderboard({ category = 'provider', period = 'all_time', limit = 50, currentUserId = null } = {}) {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('get_public_leaderboard', {
        p_category: category,
        p_period: period,
        p_limit: limit,
      });
      if (error) throw error;
      return (data || []).map((row) => ({
        rank: Number(row.rank),
        display_name: row.display_name,
        is_current_user: Boolean(row.is_current_user),
        contribution_total: Number(row.contribution_total) || 0,
        tenure_days: Number(row.tenure_days) || 0,
        badge_level: row.badge_level || 'none',
      }));
    }

    const db = readDemoState();
    const allRows = computeDemoScores(db, { category, period });
    const publicRows = allRows.filter((r) => r.leaderboard_visible);
    return publicRows.slice(0, limit).map((row, idx) => ({
      rank: idx + 1,
      display_name: row.display_name,
      is_current_user: Boolean(currentUserId && row.userId === currentUserId),
      contribution_total: row.contribution_total,
      tenure_days: row.tenure_days,
      badge_level: row.badge_level,
    }));
  },

  async getMyJourneySummary(profile) {
    if (!profile) return null;

    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('get_my_journey_summary');
      if (error) throw error;
      const tenureDays = Number(data?.tenureDays) || getTenureDays(profile.created_at);
      const ngoVerifiedDeliveries = Number(data?.ngoVerifiedDeliveries) || 0;
      return {
        ...data,
        tenureDays,
        providerProgress: computeJourneyProgress({
          role: 'provider',
          contributionTotal: Number(data?.providerServingsAllTime) || 0,
          tenureDays,
        }),
        volunteerProgress: computeJourneyProgress({
          role: 'volunteer',
          contributionTotal: Number(data?.volunteerDeliveriesAllTime) || 0,
          tenureDays,
        }),
        ngoProgress: computeJourneyProgress({
          role: 'ngo',
          contributionTotal: ngoVerifiedDeliveries,
          tenureDays,
        }),
        earnedDates: data?.earnedDates || { provider: {}, volunteer: {}, ngo: {} },
        milestones: evaluateMilestoneBadges({
          role: profile.role,
          contributionTotal:
            profile.role === 'volunteer'
              ? Number(data?.volunteerDeliveriesAllTime) || 0
              : Number(data?.providerServingsAllTime) || 0,
          ngoVerifiedDeliveries,
          tenureDays,
          isVerifiedAccount: profile.verification_status === 'verified',
        }),
      };
    }

    const db = readDemoState();
    const tenureDays = getTenureDays(profile.created_at);
    const providerAllRows = computeDemoScores(db, { category: 'provider', period: 'all_time' });
    const providerMonthRows = computeDemoScores(db, { category: 'provider', period: 'this_month' });
    const volunteerAllRows = computeDemoScores(db, { category: 'volunteer', period: 'all_time' });
    const volunteerMonthRows = computeDemoScores(db, { category: 'volunteer', period: 'this_month' });

    const providerVisibleOrSelf = providerAllRows.filter(
      (r) => r.leaderboard_visible || r.userId === profile.id
    );
    const volunteerVisibleOrSelf = volunteerAllRows.filter(
      (r) => r.leaderboard_visible || r.userId === profile.id
    );

    const pAllIdx = providerVisibleOrSelf.findIndex((r) => r.userId === profile.id);
    const vAllIdx = volunteerVisibleOrSelf.findIndex((r) => r.userId === profile.id);

    const providerAll =
      providerAllRows.find((r) => r.userId === profile.id)?.contribution_total || 0;
    const providerMonth =
      providerMonthRows.find((r) => r.userId === profile.id)?.contribution_total || 0;
    const volunteerAll =
      volunteerAllRows.find((r) => r.userId === profile.id)?.contribution_total || 0;
    const volunteerMonth =
      volunteerMonthRows.find((r) => r.userId === profile.id)?.contribution_total || 0;

    const ngoVerifiedDeliveriesList = (db.deliveries || []).filter(
      (d) => d.ngo_id === profile.id && isVerifiedDelivery(d)
    );
    const ngoVerifiedPickupsList = (db.requests || []).filter(
      (r) => r.ngo_id === profile.id && isVerifiedSelfPickup(r)
    );
    const ngoVerifiedDeliveries =
      ngoVerifiedDeliveriesList.length + ngoVerifiedPickupsList.length;

    const freshProf = (db.profiles || []).find((p) => p.id === profile.id) || profile;

    const providerEntries = (db.listings || [])
      .filter((l) => l.provider_id === profile.id && isVerifiedListing(l, db.deliveries, db.requests))
      .map((l) => ({
        amount: Math.min(Number(l.servings_estimate) || 0, RANKING_CAPS.maxServingsPerListing),
        timestamp: getVerifiedListingCompletionIso(l, db.deliveries, db.requests),
      }));

    const volunteerEntries = (db.deliveries || [])
      .filter((d) => d.volunteer_id === profile.id && isVerifiedDelivery(d))
      .map((d) => ({
        amount: 1,
        timestamp: d.ngo_verified_at || d.comparison_completed_at || d.admin_reviewed_at || null,
      }));

    const ngoEntries = [
      ...ngoVerifiedDeliveriesList.map((d) => ({
        amount: 1,
        timestamp: d.ngo_verified_at || d.comparison_completed_at || d.admin_reviewed_at || null,
      })),
      ...ngoVerifiedPickupsList.map((r) => ({
        amount: 1,
        timestamp: r.verified_at || r.admin_reviewed_at || null,
      })),
    ];

    return {
      tenureDays,
      createdAt: freshProf.created_at,
      leaderboardVisible: freshProf.leaderboard_visible !== false,
      providerServingsAllTime: providerAll,
      providerServingsThisMonth: providerMonth,
      volunteerDeliveriesAllTime: volunteerAll,
      volunteerDeliveriesThisMonth: volunteerMonth,
      ngoVerifiedDeliveries,
      providerRank: pAllIdx >= 0 ? pAllIdx + 1 : null,
      providerTotal: providerVisibleOrSelf.length,
      volunteerRank: vAllIdx >= 0 ? vAllIdx + 1 : null,
      volunteerTotal: volunteerVisibleOrSelf.length,
      providerProgress: computeJourneyProgress({
        role: 'provider',
        contributionTotal: providerAll,
        tenureDays,
      }),
      volunteerProgress: computeJourneyProgress({
        role: 'volunteer',
        contributionTotal: volunteerAll,
        tenureDays,
      }),
      ngoProgress: computeJourneyProgress({
        role: 'ngo',
        contributionTotal: ngoVerifiedDeliveries,
        tenureDays,
      }),
      earnedDates: {
        provider: computeDemoEarnedDates({
          role: 'provider',
          createdAt: freshProf.created_at,
          entries: providerEntries,
        }),
        volunteer: computeDemoEarnedDates({
          role: 'volunteer',
          createdAt: freshProf.created_at,
          entries: volunteerEntries,
        }),
        ngo: computeDemoEarnedDates({
          role: 'ngo',
          createdAt: freshProf.created_at,
          entries: ngoEntries,
        }),
      },
      milestones: evaluateMilestoneBadges({
        role: profile.role,
        contributionTotal: profile.role === 'volunteer' ? volunteerAll : providerAll,
        ngoVerifiedDeliveries,
        tenureDays,
        isVerifiedAccount: profile.verification_status === 'verified',
      }),
    };
  },

  async setLeaderboardVisibility(userId, visible) {
    if (isSupabaseConfigured) {
      const { error } = await supabase
        .from('profiles')
        .update({ leaderboard_visible: Boolean(visible) })
        .eq('id', userId);
      if (error) throw error;
      return Boolean(visible);
    }

    const db = readDemoState();
    const idx = (db.profiles || []).findIndex((p) => p.id === userId);
    if (idx !== -1) {
      db.profiles[idx].leaderboard_visible = Boolean(visible);
      writeDemoState(db);
    }
    return Boolean(visible);
  },

  async getCommunityImpact() {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('get_public_community_impact');
      if (error) throw error;
      return data;
    }

    const db = readDemoState();
    const bounds = getUtcMonthBounds();
    const seenListings = new Set();
    let allTimeServings = 0;
    let monthlyServings = 0;
    const participatingProviders = new Set();

    for (const listing of db.listings || []) {
      if (seenListings.has(listing.id)) continue;
      if (!isVerifiedListing(listing, db.deliveries, db.requests)) continue;
      const verifiedIso = getVerifiedListingCompletionIso(listing, db.deliveries, db.requests);
      seenListings.add(listing.id);
      const servings = Number(listing.servings_estimate) || 0;
      allTimeServings += servings;
      if (isInUtcMonth(verifiedIso, bounds)) {
        monthlyServings += servings;
      }
      participatingProviders.add(listing.provider_id);
    }

    const seenDeliveries = new Set();
    let allTimeDeliveries = 0;
    let monthlyDeliveries = 0;
    const supportedNgos = new Set();

    for (const del of db.deliveries || []) {
      if (seenDeliveries.has(del.id) || !isVerifiedDelivery(del)) continue;
      seenDeliveries.add(del.id);
      allTimeDeliveries += 1;
      const verifiedIso =
        del.ngo_verified_at || del.comparison_completed_at || del.admin_reviewed_at;
      if (isInUtcMonth(verifiedIso, bounds)) {
        monthlyDeliveries += 1;
      }
      if (del.ngo_id) supportedNgos.add(del.ngo_id);
    }

    return {
      allTimeServings,
      monthlyServings,
      allTimeDeliveries,
      monthlyDeliveries,
      participatingProviders: participatingProviders.size,
      supportedNgos: supportedNgos.size,
      participatingOrgs: (db.profiles || []).filter((p) => p.verification_status === 'verified').length,
      reportingPeriodUtc: bounds.periodKey,
    };
  },

  async getPersonalTimeline(profile) {
    if (!profile) return [];
    const events = [];

    if (isSupabaseConfigured) {
      let certsData = [];
      const certsWithRecipient = await supabase
        .from('appreciation_certificates')
        .select('id, certificate_code, title, issued_at, status')
        .or(`recipient_id.eq.${profile.id},volunteer_id.eq.${profile.id}`)
        .order('issued_at', { ascending: false })
        .limit(10);
      if (certsWithRecipient.error) {
        const legacyCerts = await supabase
          .from('appreciation_certificates')
          .select('id, certificate_code, title, issued_at, status')
          .eq('volunteer_id', profile.id)
          .order('issued_at', { ascending: false })
          .limit(10);
        certsData = legacyCerts.data || [];
      } else {
        certsData = certsWithRecipient.data || [];
      }

      const notesRes = await supabase
        .from('thank_you_notes')
        .select('id, message, created_at, sender_role')
        .eq('recipient_id', profile.id)
        .eq('moderation_status', 'approved')
        .order('created_at', { ascending: false })
        .limit(10);

      for (const c of certsData) {
        if (c.status === 'active') {
          events.push({
            id: `cert-${c.id}`,
            type: 'certificate',
            title: c.title,
            subtitle: c.certificate_code,
            timestamp: c.issued_at,
          });
        }
      }
      for (const n of notesRes.data || []) {
        events.push({
          id: `note-${n.id}`,
          type: 'thank_you',
          title: n.message,
          subtitle: n.sender_role,
          timestamp: n.created_at,
        });
      }
      return events.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    }

    const db = readDemoState();
    const getVerifiedDeliveryIso = (d) =>
      d.ngo_verified_at || d.comparison_completed_at || d.admin_reviewed_at || null;
    const verifiedDeliveries = (db.deliveries || [])
      .filter((d) => d.volunteer_id === profile.id && isVerifiedDelivery(d))
      .sort((a, b) => {
        const ta = getVerifiedDeliveryIso(a);
        const tb = getVerifiedDeliveryIso(b);
        if (!ta && !tb) return 0;
        if (!ta) return 1;
        if (!tb) return -1;
        return new Date(ta).getTime() - new Date(tb).getTime();
      });

    if (verifiedDeliveries.length > 0) {
      const first = verifiedDeliveries[0];
      events.push({
        id: `first-del-${first.id}`,
        type: 'first_contribution',
        title: first.delivery_code || 'First Verified Delivery',
        subtitle: 'First verified food rescue delivery',
        timestamp: getVerifiedDeliveryIso(first),
      });
    }

    if (verifiedDeliveries.length >= 5) {
      const fifth = verifiedDeliveries[4];
      events.push({
        id: 'milestone-5-del',
        type: 'milestone',
        title: '5 Verified Deliveries Completed',
        subtitle: 'Consistent Riding Savior milestone',
        timestamp: getVerifiedDeliveryIso(fifth),
      });
    }

    for (const c of db.certificates || []) {
      const recId = c.recipient_id || c.volunteer_id;
      if (recId === profile.id && c.status === 'active') {
        events.push({
          id: `cert-${c.id}`,
          type: 'certificate',
          title: c.title,
          subtitle: c.certificate_code,
          timestamp: c.issued_at,
        });
      }
    }

    for (const n of db.thankYouNotes || []) {
      if (n.recipient_id === profile.id && n.moderation_status === 'approved') {
        events.push({
          id: `note-${n.id}`,
          type: 'thank_you',
          title: n.message,
          subtitle: n.sender_role,
          timestamp: n.created_at,
        });
      }
    }

    return events.sort((a, b) => {
      const tb = b.timestamp ? new Date(b.timestamp).getTime() : 0;
      const ta = a.timestamp ? new Date(a.timestamp).getTime() : 0;
      return tb - ta;
    });
  },

  async listEligibleRidersForNgo(ngoId) {
    if (isSupabaseConfigured) {
      const { data: tasks, error } = await supabase
        .from('delivery_tasks')
        .select('id, delivery_code, volunteer_id, ngo_verified_at, comparison_completed_at, admin_reviewed_at, delivery_status, image_comparison_status')
        .eq('ngo_id', ngoId)
        .eq('delivery_status', 'Verified')
        .in('image_comparison_status', ['Matched', 'Manually Approved'])
        .not('volunteer_id', 'is', null)
        .order('ngo_verified_at', { ascending: false });
      if (error) throw error;

      const riderIds = [...new Set((tasks || []).map((t) => t.volunteer_id).filter(Boolean))];
      let profilesById = new Map();
      if (riderIds.length > 0) {
        const { data: profs } = await supabase.rpc('get_public_org_summaries', { org_ids: riderIds });
        profilesById = new Map((profs || []).map((p) => [p.id, p]));
      }
      return (tasks || []).map((t) => ({
        deliveryId: t.id,
        deliveryCode: t.delivery_code,
        volunteerId: t.volunteer_id,
        riderName: safeDisplayName(profilesById.get(t.volunteer_id)),
        verifiedAt: t.ngo_verified_at || t.comparison_completed_at || t.admin_reviewed_at || null,
      }));
    }

    const db = readDemoState();
    const profilesById = new Map((db.profiles || []).map((p) => [p.id, p]));
    return (db.deliveries || [])
      .filter((d) => d.ngo_id === ngoId && d.volunteer_id && isVerifiedDelivery(d))
      .map((d) => ({
        deliveryId: d.id,
        deliveryCode: d.delivery_code,
        volunteerId: d.volunteer_id,
        riderName: safeDisplayName(profilesById.get(d.volunteer_id)),
        verifiedAt: d.ngo_verified_at || d.comparison_completed_at || d.admin_reviewed_at || null,
      }));
  },

  async listEligibleProvidersForNgo(ngoId) {
    if (isSupabaseConfigured) {
      const [tasksRes, pickupsRes] = await Promise.all([
        supabase
          .from('delivery_tasks')
          .select('id, delivery_code, listing_id, provider_id, ngo_verified_at, comparison_completed_at, admin_reviewed_at, delivery_status, image_comparison_status')
          .eq('ngo_id', ngoId)
          .eq('delivery_status', 'Verified')
          .in('image_comparison_status', ['Matched', 'Manually Approved'])
          .order('ngo_verified_at', { ascending: false }),
        supabase
          .from('food_requests')
          .select('id, listing_id, verified_at, admin_reviewed_at, delivery_preference, pickup_status, image_verification_status')
          .eq('ngo_id', ngoId)
          .eq('delivery_preference', 'self_pickup')
          .eq('pickup_status', 'completed')
          .in('image_verification_status', ['verified', 'manually_approved'])
          .order('verified_at', { ascending: false }),
      ]);

      // Isolate self-pickup query errors (e.g. if self-pickup migration isn't applied)
      // so verified delivery_tasks providers are never discarded.
      if (tasksRes.error && pickupsRes.error) {
        throw tasksRes.error;
      }

      const tasks = tasksRes.error ? [] : tasksRes.data || [];
      const pickups = pickupsRes.error ? [] : pickupsRes.data || [];

      const listingIds = [
        ...new Set([
          ...tasks.filter((t) => !t.provider_id && t.listing_id).map((t) => t.listing_id),
          ...pickups.map((p) => p.listing_id).filter(Boolean),
        ]),
      ];
      let listingsById = new Map();
      if (listingIds.length > 0) {
        const { data: listingRows } = await supabase
          .from('food_listings')
          .select('id, provider_id, title')
          .in('id', listingIds);
        listingsById = new Map((listingRows || []).map((l) => [l.id, l]));
      }

      const resolvedTasks = tasks
        .map((t) => {
          const listing = t.listing_id ? listingsById.get(t.listing_id) : null;
          const providerId = t.provider_id || listing?.provider_id || null;
          return { ...t, resolvedProviderId: providerId };
        })
        .filter((t) => t.resolvedProviderId && t.resolvedProviderId !== ngoId);

      const resolvedPickups = pickups
        .map((p) => {
          const listing = p.listing_id ? listingsById.get(p.listing_id) : null;
          return {
            ...p,
            resolvedProviderId: listing?.provider_id || null,
            listingTitle: listing?.title || null,
          };
        })
        .filter((p) => p.resolvedProviderId && p.resolvedProviderId !== ngoId);

      const providerIds = [
        ...new Set([
          ...resolvedTasks.map((t) => t.resolvedProviderId),
          ...resolvedPickups.map((p) => p.resolvedProviderId),
        ]),
      ];
      let profilesById = new Map();
      if (providerIds.length > 0) {
        const { data: profs } = await supabase.rpc('get_public_org_summaries', { org_ids: providerIds });
        profilesById = new Map((profs || []).map((p) => [p.id, p]));
      }

      const items = [
        ...resolvedTasks.map((t) => ({
          activityKey: `delivery:${t.id}`,
          activityType: 'delivery',
          deliveryId: t.id,
          requestId: null,
          activityCode: t.delivery_code || t.id,
          providerId: t.resolvedProviderId,
          providerName: safeDisplayName(profilesById.get(t.resolvedProviderId)),
          verifiedAt: t.ngo_verified_at || t.comparison_completed_at || t.admin_reviewed_at || null,
        })),
        ...resolvedPickups.map((p) => ({
          activityKey: `self_pickup:${p.id}`,
          activityType: 'self_pickup',
          deliveryId: null,
          requestId: p.id,
          activityCode: p.listingTitle || `Self-Pickup ${String(p.id).slice(0, 8)}`,
          providerId: p.resolvedProviderId,
          providerName: safeDisplayName(profilesById.get(p.resolvedProviderId)),
          verifiedAt: p.verified_at || p.admin_reviewed_at || null,
        })),
      ];

      return items.sort(
        (a, b) => new Date(b.verifiedAt || 0).getTime() - new Date(a.verifiedAt || 0).getTime()
      );
    }

    const db = readDemoState();
    const profilesById = new Map((db.profiles || []).map((p) => [p.id, p]));
    const listingsById = new Map((db.listings || []).map((l) => [l.id, l]));

    const fromDeliveries = (db.deliveries || [])
      .filter((d) => d.ngo_id === ngoId && d.provider_id && isVerifiedDelivery(d))
      .map((d) => ({
        activityKey: `delivery:${d.id}`,
        activityType: 'delivery',
        deliveryId: d.id,
        requestId: null,
        activityCode: d.delivery_code || d.id,
        providerId: d.provider_id,
        providerName: safeDisplayName(profilesById.get(d.provider_id)),
        verifiedAt: d.ngo_verified_at || d.comparison_completed_at || d.admin_reviewed_at || null,
      }));

    const fromSelfPickups = (db.requests || [])
      .filter((r) => r.ngo_id === ngoId && isVerifiedSelfPickup(r))
      .map((r) => {
        const listing = listingsById.get(r.listing_id);
        if (!listing?.provider_id) return null;
        return {
          activityKey: `self_pickup:${r.id}`,
          activityType: 'self_pickup',
          deliveryId: null,
          requestId: r.id,
          activityCode: listing.title || `Self-Pickup ${r.id}`,
          providerId: listing.provider_id,
          providerName: safeDisplayName(profilesById.get(listing.provider_id)),
          verifiedAt: r.verified_at || r.admin_reviewed_at || null,
        };
      })
      .filter(Boolean);

    return [...fromDeliveries, ...fromSelfPickups].sort(
      (a, b) => new Date(b.verifiedAt || 0).getTime() - new Date(a.verifiedAt || 0).getTime()
    );
  },

  async listEligibleRidersForProvider(providerId) {
    if (isSupabaseConfigured) {
      const { data: tasks, error } = await supabase
        .from('delivery_tasks')
        .select('id, delivery_code, volunteer_id, delivery_status, image_comparison_status')
        .eq('provider_id', providerId)
        .eq('delivery_status', 'Verified')
        .in('image_comparison_status', ['Matched', 'Manually Approved'])
        .not('volunteer_id', 'is', null);
      if (error) throw error;

      const riderIds = [...new Set((tasks || []).map((t) => t.volunteer_id).filter(Boolean))];
      let profilesById = new Map();
      if (riderIds.length > 0) {
        const { data: profs } = await supabase.rpc('get_public_org_summaries', { org_ids: riderIds });
        profilesById = new Map((profs || []).map((p) => [p.id, p]));
      }
      return riderIds.map((id) => ({
        volunteerId: id,
        riderName: safeDisplayName(profilesById.get(id)),
      }));
    }

    const db = readDemoState();
    const profilesById = new Map((db.profiles || []).map((p) => [p.id, p]));
    const riderIds = [
      ...new Set(
        (db.deliveries || [])
          .filter((d) => d.provider_id === providerId && d.volunteer_id && isVerifiedDelivery(d))
          .map((d) => d.volunteer_id)
      ),
    ];
    return riderIds.map((id) => ({
      volunteerId: id,
      riderName: safeDisplayName(profilesById.get(id)),
    }));
  },

  async listMyCertificates(userId) {
    if (isSupabaseConfigured) {
      let rows = [];
      const res = await supabase
        .from('appreciation_certificates')
        .select('*')
        .or(`recipient_id.eq.${userId},volunteer_id.eq.${userId},ngo_id.eq.${userId}`)
        .order('issued_at', { ascending: false });
      if (res.error) {
        const legacyRes = await supabase
          .from('appreciation_certificates')
          .select('*')
          .or(`volunteer_id.eq.${userId},ngo_id.eq.${userId}`)
          .order('issued_at', { ascending: false });
        if (legacyRes.error) throw legacyRes.error;
        rows = legacyRes.data || [];
      } else {
        rows = res.data || [];
      }
      const orgIds = [
        ...new Set(
          rows.flatMap((c) => [c.ngo_id, c.recipient_id || c.volunteer_id]).filter(Boolean)
        ),
      ];
      let profMap = new Map();
      if (orgIds.length > 0) {
        const { data: profs } = await supabase.rpc('get_public_org_summaries', { org_ids: orgIds });
        profMap = new Map((profs || []).map((p) => [p.id, p]));
      }
      return rows.map((c) => {
        const recId = c.recipient_id || c.volunteer_id;
        return {
          ...c,
          recipientRole: c.recipient_role || 'volunteer',
          issuingNgoName: safeDisplayName(profMap.get(c.ngo_id)),
          recipientName: safeDisplayName(profMap.get(recId)),
        };
      });
    }

    const db = readDemoState();
    const profMap = new Map((db.profiles || []).map((p) => [p.id, p]));
    return (db.certificates || [])
      .filter((c) => (c.recipient_id || c.volunteer_id) === userId || c.ngo_id === userId)
      .sort((a, b) => new Date(b.issued_at) - new Date(a.issued_at))
      .map((c) => {
        const recId = c.recipient_id || c.volunteer_id;
        return {
          ...c,
          recipientRole: c.recipient_role || 'volunteer',
          issuingNgoName: safeDisplayName(profMap.get(c.ngo_id)),
          recipientName: safeDisplayName(profMap.get(recId)),
        };
      });
  },

  async issueCertificate({
    ngoProfile,
    recipientRole = 'volunteer',
    recipientId = null,
    volunteerId = null,
    deliveryId = null,
    requestId = null,
    title,
    message,
  }) {
    if (!ngoProfile || ngoProfile.role !== 'ngo' || ngoProfile.verification_status !== 'verified') {
      throw new Error('Only verified NGOs can issue appreciation certificates.');
    }

    const resolvedRole = recipientRole === 'provider' ? 'provider' : 'volunteer';
    const resolvedRecipientId = recipientId || volunteerId;
    if (!resolvedRecipientId) {
      throw new Error('Please select an eligible recipient.');
    }

    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('issue_appreciation_certificate', {
        p_volunteer_id: resolvedRecipientId,
        p_delivery_id: deliveryId || null,
        p_title: title,
        p_message: message || null,
        p_recipient_role: resolvedRole,
        p_request_id: requestId || null,
      });

      if (error) {
        const msg = String(error.message || '');
        const isMissing6Param =
          error.code === 'PGRST202' ||
          msg.includes('Could not find the function public.issue_appreciation_certificate');

        if (isMissing6Param && resolvedRole === 'volunteer' && deliveryId && !requestId) {
          const legacyRes = await supabase.rpc('issue_appreciation_certificate', {
            p_volunteer_id: resolvedRecipientId,
            p_delivery_id: deliveryId,
            p_title: title,
            p_message: message || null,
          });
          if (!legacyRes.error) return legacyRes.data;
        }
        throw error;
      }
      return data;
    }

    const db = readDemoState();
    const recipientProf = (db.profiles || []).find((p) => p.id === resolvedRecipientId);

    if (resolvedRole === 'provider') {
      if (!isEligibleProviderProfile(recipientProf)) {
        throw new Error('Certificates can only be issued to verified Food Providers.');
      }
      let validActivity = false;
      if (deliveryId) {
        validActivity = (db.deliveries || []).some(
          (d) =>
            d.id === deliveryId &&
            d.ngo_id === ngoProfile.id &&
            d.provider_id === resolvedRecipientId &&
            isVerifiedDelivery(d)
        );
      } else if (requestId) {
        const req = (db.requests || []).find(
          (r) => r.id === requestId && r.ngo_id === ngoProfile.id && isVerifiedSelfPickup(r)
        );
        if (req) {
          const listing = (db.listings || []).find((l) => l.id === req.listing_id);
          validActivity = listing?.provider_id === resolvedRecipientId;
        }
      }
      if (!validActivity) {
        throw new Error('Certificates can only be issued for verified food rescues connected to your NGO.');
      }
      const existing = (db.certificates || []).find(
        (c) =>
          c.ngo_id === ngoProfile.id &&
          (c.recipient_role || 'volunteer') === 'provider' &&
          ((deliveryId && c.delivery_id === deliveryId) || (requestId && c.request_id === requestId))
      );
      if (existing) {
        throw new Error('A Food Provider certificate has already been issued for this verified rescue.');
      }
    } else {
      if (!isEligibleRidingSaviorProfile(recipientProf)) {
        throw new Error('Certificates can only be issued to verified Riding Saviors.');
      }
      const task = (db.deliveries || []).find(
        (d) =>
          d.id === deliveryId &&
          d.ngo_id === ngoProfile.id &&
          d.volunteer_id === resolvedRecipientId &&
          isVerifiedDelivery(d)
      );
      if (!task) {
        throw new Error('Certificates can only be issued for verified deliveries to your NGO.');
      }
      const existing = (db.certificates || []).find(
        (c) =>
          c.ngo_id === ngoProfile.id &&
          (c.recipient_role || 'volunteer') === 'volunteer' &&
          c.delivery_id === deliveryId
      );
      if (existing) {
        throw new Error('A Riding Savior certificate has already been issued for this verified delivery.');
      }
    }

    const nextNum = 1001 + (db.certificates || []).length;
    const cert = {
      id: `demo-cert-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      certificate_code: `FB-CERT-${new Date().getUTCFullYear()}-${String(nextNum).padStart(5, '0')}`,
      ngo_id: ngoProfile.id,
      recipient_id: resolvedRecipientId,
      recipient_role: resolvedRole,
      volunteer_id: resolvedRole === 'volunteer' ? resolvedRecipientId : null,
      delivery_id: deliveryId || null,
      request_id: requestId || null,
      title: (title || 'Certificate of Appreciation').trim().slice(0, 140),
      message: (message || '').trim().slice(0, 280) || null,
      issued_at: new Date().toISOString(),
      status: 'active',
      revoked_by: null,
      revoked_at: null,
      revoke_reason: null,
    };
    db.certificates = [cert, ...(db.certificates || [])];
    writeDemoState(db);
    return cert;
  },

  async verifyCertificate(code) {
    const cleanCode = (code || '').trim().toUpperCase();
    if (!cleanCode) return null;

    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('verify_public_certificate', { p_code: cleanCode });
      if (error) throw error;
      return data || null;
    }

    const db = readDemoState();
    const cert = (db.certificates || []).find(
      (c) => (c.certificate_code || '').toUpperCase() === cleanCode
    );
    if (!cert) return null;

    const ngo = (db.profiles || []).find((p) => p.id === cert.ngo_id);
    const recId = cert.recipient_id || cert.volunteer_id;
    const recRole = cert.recipient_role || 'volunteer';
    const rec = (db.profiles || []).find((p) => p.id === recId);

    return {
      found: true,
      certificateCode: cert.certificate_code,
      status: cert.status,
      title: cert.title,
      message: cert.message,
      issuedAt: cert.issued_at,
      issuingNgoName: safeDisplayName(ngo),
      recipientRole: recRole,
      recipientDisplayName:
        rec && rec.leaderboard_visible === false
          ? recRole === 'provider'
            ? 'Verified Food Provider'
            : 'Verified Riding Savior'
          : safeDisplayName(rec),
      revokeReason: cert.status === 'revoked' ? cert.revoke_reason : null,
    };
  },

  async listSponsorshipOffers(userId) {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('sponsorship_offers')
        .select('*')
        .or(`provider_id.eq.${userId},volunteer_id.eq.${userId}`)
        .order('created_at', { ascending: false });
      if (error) throw error;
      const orgIds = [...new Set((data || []).flatMap((o) => [o.provider_id, o.volunteer_id]).filter(Boolean))];
      let profMap = new Map();
      if (orgIds.length > 0) {
        const { data: profs } = await supabase.rpc('get_public_org_summaries', { org_ids: orgIds });
        profMap = new Map((profs || []).map((p) => [p.id, p]));
      }
      return (data || []).map((o) => ({
        ...o,
        providerName: safeDisplayName(profMap.get(o.provider_id)),
        volunteerName: safeDisplayName(profMap.get(o.volunteer_id)),
      }));
    }

    const db = readDemoState();
    const profMap = new Map((db.profiles || []).map((p) => [p.id, p]));
    return (db.sponsorshipOffers || [])
      .filter((o) => o.provider_id === userId || o.volunteer_id === userId)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .map((o) => ({
        ...o,
        providerName: safeDisplayName(profMap.get(o.provider_id)),
        volunteerName: safeDisplayName(profMap.get(o.volunteer_id)),
      }));
  },

  async createSponsorshipOffer({ providerProfile, volunteerId, offerType, title, description, terms }) {
    if (!providerProfile || providerProfile.verification_status !== 'verified') {
      throw new Error('Only verified Food Providers can create appreciation offers.');
    }

    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('sponsorship_offers')
        .insert({
          provider_id: providerProfile.id,
          volunteer_id: volunteerId,
          offer_type: offerType,
          title: title.trim(),
          description: description.trim(),
          terms: terms?.trim() || null,
          status: 'offered',
        })
        .select()
        .single();
      if (error) throw error;
      return data;
    }

    const db = readDemoState();
    if (!volunteerId || volunteerId === providerProfile.id) {
      throw new Error('Select a valid Riding Savior recipient.');
    }
    const recipientProf = (db.profiles || []).find((p) => p.id === volunteerId);
    if (!isEligibleRidingSaviorProfile(recipientProf)) {
      throw new Error('Sponsorship offers can only be sent to verified Riding Saviors.');
    }
    const now = new Date().toISOString();
    const offer = {
      id: `demo-offer-${Date.now()}`,
      provider_id: providerProfile.id,
      volunteer_id: volunteerId,
      offer_type: offerType,
      title: title.trim(),
      description: description.trim(),
      terms: terms?.trim() || null,
      status: 'offered',
      moderation_note: null,
      created_at: now,
      updated_at: now,
    };
    db.sponsorshipOffers = [offer, ...(db.sponsorshipOffers || [])];
    writeDemoState(db);
    return offer;
  },

  async updateSponsorshipOfferStatus(offerId, nextStatus, actorId = null) {
    if (!['accepted', 'declined', 'fulfilled'].includes(nextStatus)) {
      throw new Error('Invalid offer status transition.');
    }
    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('respond_sponsorship_offer', {
        p_offer_id: offerId,
        p_next_status: nextStatus,
      });
      if (error) throw error;
      return data;
    }

    if (!actorId) {
      throw new Error('Authentication required.');
    }

    const db = readDemoState();
    const idx = (db.sponsorshipOffers || []).findIndex((o) => o.id === offerId);
    if (idx === -1) throw new Error('Offer not found.');
    const current = db.sponsorshipOffers[idx];
    if (nextStatus === 'accepted' || nextStatus === 'declined') {
      if (current.volunteer_id !== actorId || current.status !== 'offered') {
        throw new Error('Only the target Riding Savior may accept or decline an offered sponsorship.');
      }
    } else if (nextStatus === 'fulfilled') {
      if (current.provider_id !== actorId || current.status !== 'accepted') {
        throw new Error('Only the issuing Food Provider may mark an accepted sponsorship as fulfilled.');
      }
    }
    db.sponsorshipOffers[idx] = {
      ...current,
      status: nextStatus,
      updated_at: new Date().toISOString(),
    };
    writeDemoState(db);
    return db.sponsorshipOffers[idx];
  },

  async listThankYouNotes(userId) {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('thank_you_notes')
        .select('*')
        .or(`sender_id.eq.${userId},recipient_id.eq.${userId}`)
        .order('created_at', { ascending: false });
      if (error) throw error;
      const orgIds = [...new Set((data || []).flatMap((n) => [n.sender_id, n.recipient_id]).filter(Boolean))];
      let profMap = new Map();
      if (orgIds.length > 0) {
        const { data: profs } = await supabase.rpc('get_public_org_summaries', { org_ids: orgIds });
        profMap = new Map((profs || []).map((p) => [p.id, p]));
      }
      return (data || []).map((n) => {
        const rec = profMap.get(n.recipient_id);
        return {
          ...n,
          senderName: safeDisplayName(profMap.get(n.sender_id)),
          recipientName: safeDisplayName(rec),
          recipientRole: rec?.role || null,
        };
      });
    }

    const db = readDemoState();
    const profMap = new Map((db.profiles || []).map((p) => [p.id, p]));
    return (db.thankYouNotes || [])
      .filter((n) => n.sender_id === userId || (n.recipient_id === userId && n.moderation_status === 'approved'))
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .map((n) => {
        const rec = profMap.get(n.recipient_id);
        return {
          ...n,
          senderName: safeDisplayName(profMap.get(n.sender_id)),
          recipientName: safeDisplayName(rec),
          recipientRole: rec?.role || null,
        };
      });
  },

  async sendThankYouNote({ senderProfile, senderRole, recipientId, deliveryId = null, message, isPublic = true }) {
    const clean = (message || '').trim();
    if (!clean || clean.length > 280) {
      throw new Error('Thank-you message must be between 1 and 280 characters.');
    }
    if (
      !senderProfile ||
      senderProfile.role !== 'ngo' ||
      senderProfile.verification_status !== 'verified' ||
      senderRole !== 'ngo'
    ) {
      throw new Error('Only verified NGOs can send thank-you notes.');
    }
    if (!recipientId || recipientId === senderProfile.id) {
      throw new Error('Please select an eligible Riding Savior or Food Provider.');
    }

    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('thank_you_notes')
        .insert({
          sender_id: senderProfile.id,
          sender_role: 'ngo',
          recipient_id: recipientId,
          delivery_id: deliveryId,
          message: clean,
          is_public: Boolean(isPublic),
          moderation_status: 'pending',
        })
        .select()
        .single();
      if (error) throw error;
      return data;
    }

    const db = readDemoState();
    const recipientProf = (db.profiles || []).find((p) => p.id === recipientId);
    if (
      !recipientProf ||
      recipientProf.verification_status !== 'verified' ||
      (!isEligibleRidingSaviorProfile(recipientProf) && !isEligibleProviderProfile(recipientProf))
    ) {
      throw new Error('Thank-you notes can only be sent to verified Riding Saviors or Food Providers.');
    }

    const listingsById = new Map((db.listings || []).map((l) => [l.id, l]));
    const hasVerifiedDeliveryLink = (db.deliveries || []).some(
      (d) =>
        d.ngo_id === senderProfile.id &&
        isVerifiedDelivery(d) &&
        (d.volunteer_id === recipientId || d.provider_id === recipientId)
    );
    const hasVerifiedPickupLink = (db.requests || []).some((r) => {
      if (r.ngo_id !== senderProfile.id || !isVerifiedSelfPickup(r)) return false;
      const listing = listingsById.get(r.listing_id);
      return listing?.provider_id === recipientId;
    });
    if (!hasVerifiedDeliveryLink && !hasVerifiedPickupLink) {
      throw new Error(
        'Thank-you notes can only be sent to Riding Saviors or Food Providers from your verified food rescues.'
      );
    }

    const note = {
      id: `demo-note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sender_id: senderProfile.id,
      sender_role: 'ngo',
      recipient_id: recipientId,
      delivery_id: deliveryId,
      message: clean,
      is_public: Boolean(isPublic),
      moderation_status: 'pending',
      created_at: new Date().toISOString(),
    };
    db.thankYouNotes = [note, ...(db.thankYouNotes || [])];
    writeDemoState(db);
    return note;
  },

  async getPublicAppreciationWall(limit = 12) {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('get_public_appreciation_wall', { p_limit: limit });
      if (error) throw error;
      return data || [];
    }

    const db = readDemoState();
    const profMap = new Map((db.profiles || []).map((p) => [p.id, p]));
    return (db.thankYouNotes || [])
      .filter((n) => n.sender_role === 'ngo' && n.is_public && n.moderation_status === 'approved')
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .slice(0, limit)
      .map((n) => {
        const rec = profMap.get(n.recipient_id);
        const privateLabel =
          rec?.role === 'provider' ? 'Verified Food Provider' : 'Verified Riding Savior';
        return {
          id: n.id,
          sender_name: safeDisplayName(profMap.get(n.sender_id)),
          recipient_name:
            rec && rec.leaderboard_visible === false ? privateLabel : safeDisplayName(rec),
          message: n.message,
          created_at: n.created_at,
        };
      });
  },

  async listMentorshipTips() {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('get_public_mentorship_tips', { p_limit: 20 });
      if (error) throw error;
      return (data || []).map((t) => ({
        ...t,
        authorName: t.author_name,
      }));
    }

    const db = readDemoState();
    const profMap = new Map((db.profiles || []).map((p) => [p.id, p]));
    return (db.mentorshipTips || [])
      .filter((t) => t.moderation_status === 'approved')
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .map((t) => ({
        ...t,
        authorName: safeDisplayName(profMap.get(t.author_id)),
      }));
  },

  async createMentorshipTip({ authorProfile, category = 'general', tipText }) {
    const clean = (tipText || '').trim();
    if (!clean || clean.length > 240) {
      throw new Error('Tip must be between 1 and 240 characters.');
    }
    if (!authorProfile || authorProfile.verification_status !== 'verified') {
      throw new Error('Only verified contributors can share mentorship tips.');
    }

    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('mentorship_tips')
        .insert({
          author_id: authorProfile.id,
          category,
          tip_text: clean,
          moderation_status: 'pending',
        })
        .select()
        .single();
      if (error) throw error;
      return data;
    }

    const db = readDemoState();
    const tip = {
      id: `demo-tip-${Date.now()}`,
      author_id: authorProfile.id,
      category,
      tip_text: clean,
      moderation_status: 'pending',
      created_at: new Date().toISOString(),
    };
    db.mentorshipTips = [tip, ...(db.mentorshipTips || [])];
    writeDemoState(db);
    return tip;
  },

  // Admin Moderation Methods
  async getAdminRecognitionData() {
    if (isSupabaseConfigured) {
      try {
        await supabase.rpc('sync_ranking_flags_for_verified_contributions');
      } catch {
        // non-blocking
      }
      const [flagsRes, certsRes, offersRes, notesRes, tipsRes] = await Promise.all([
        supabase.from('ranking_flags').select('*').order('created_at', { ascending: false }).limit(50),
        supabase.from('appreciation_certificates').select('*').order('issued_at', { ascending: false }).limit(50),
        supabase.from('sponsorship_offers').select('*').order('created_at', { ascending: false }).limit(50),
        supabase.from('thank_you_notes').select('*').order('created_at', { ascending: false }).limit(50),
        supabase.from('mentorship_tips').select('*').order('created_at', { ascending: false }).limit(50),
      ]);
      const firstErr = flagsRes.error || certsRes.error || offersRes.error || notesRes.error || tipsRes.error;
      if (firstErr) throw firstErr;
      return {
        flags: flagsRes.data || [],
        certificates: certsRes.data || [],
        offers: offersRes.data || [],
        notes: notesRes.data || [],
        tips: tipsRes.data || [],
      };
    }

    const db = readDemoState();
    const flags = [...(db.rankingFlags || [])];
    const dailyTotals = new Map();
    let flagsChanged = false;

    for (const listing of db.listings || []) {
      if (!isVerifiedListing(listing, db.deliveries, db.requests)) continue;
      const rawServings = Number(listing.servings_estimate) || 0;
      const listingFlag = flags.find(
        (f) => f.entity_type === 'food_listing' && f.entity_id === listing.id && f.flag_type === 'over_listing_cap'
      );
      if (rawServings > RANKING_CAPS.maxServingsPerListing && !listingFlag) {
        flags.unshift({
          id: `demo-flag-listing-${listing.id}`,
          user_id: listing.provider_id,
          category: 'provider',
          entity_type: 'food_listing',
          entity_id: listing.id,
          flag_type: 'over_listing_cap',
          flag_date: null,
          raw_value: rawServings,
          capped_value: RANKING_CAPS.maxServingsPerListing,
          reason: `Single verified listing exceeded ${RANKING_CAPS.maxServingsPerListing} servings (${rawServings} servings).`,
          status: 'open',
          admin_notes: null,
          reviewed_by: null,
          reviewed_at: null,
          created_at: new Date().toISOString(),
        });
        flagsChanged = true;
      }

      const verifiedIso = getVerifiedListingCompletionIso(listing, db.deliveries, db.requests);
      const dayStr = utcDayKey(verifiedIso);
      if (dayStr === 'unknown') continue;
      let credited = Math.min(rawServings, RANKING_CAPS.maxServingsPerListing);
      if (listingFlag?.status === 'excluded') credited = 0;
      else if (listingFlag?.status === 'approved_full_credit') credited = rawServings;
      const dayKey = `${listing.provider_id}::${dayStr}`;
      const prev = dailyTotals.get(dayKey) || { providerId: listing.provider_id, dayStr, sum: 0 };
      prev.sum += credited;
      dailyTotals.set(dayKey, prev);
    }

    for (const entry of dailyTotals.values()) {
      if (entry.sum <= RANKING_CAPS.maxServingsPerProviderPerDay) continue;
      const reason = `Provider UTC daily verified total on ${entry.dayStr} exceeded 2,000 servings (${entry.sum} servings).`;
      const existingIdx = flags.findIndex(
        (f) => f.user_id === entry.providerId && f.flag_type === 'over_daily_cap' && f.flag_date === entry.dayStr
      );
      if (existingIdx !== -1) {
        const cur = flags[existingIdx];
        if (
          cur.raw_value !== entry.sum ||
          cur.capped_value !== RANKING_CAPS.maxServingsPerProviderPerDay ||
          cur.reason !== reason
        ) {
          flags[existingIdx] = {
            ...cur,
            raw_value: entry.sum,
            capped_value: RANKING_CAPS.maxServingsPerProviderPerDay,
            reason,
          };
          flagsChanged = true;
        }
      } else {
        flags.unshift({
          id: `demo-flag-daily-${entry.providerId}-${entry.dayStr}`,
          user_id: entry.providerId,
          category: 'provider',
          entity_type: 'provider_day',
          entity_id: entry.providerId,
          flag_type: 'over_daily_cap',
          flag_date: entry.dayStr,
          raw_value: entry.sum,
          capped_value: RANKING_CAPS.maxServingsPerProviderPerDay,
          reason,
          status: 'open',
          admin_notes: null,
          reviewed_by: null,
          reviewed_at: null,
          created_at: new Date().toISOString(),
        });
        flagsChanged = true;
      }
    }

    for (let i = 0; i < flags.length; i++) {
      const cur = flags[i];
      if (cur.flag_type !== 'over_daily_cap') continue;
      const dayKey = `${cur.user_id}::${cur.flag_date}`;
      const recalculated = dailyTotals.get(dayKey)?.sum || 0;
      if (recalculated <= RANKING_CAPS.maxServingsPerProviderPerDay) {
        const nextReason = `Provider UTC daily verified total on ${cur.flag_date} is now ${recalculated} servings (within the 2,000-serving daily cap; no longer over cap).`;
        if (
          cur.raw_value !== recalculated ||
          cur.capped_value !== recalculated ||
          cur.reason !== nextReason
        ) {
          flags[i] = {
            ...cur,
            raw_value: recalculated,
            capped_value: recalculated,
            reason: nextReason,
          };
          flagsChanged = true;
        }
      }
    }

    if (flagsChanged) {
      db.rankingFlags = flags;
      writeDemoState(db);
    }

    const profMap = new Map((db.profiles || []).map((p) => [p.id, p]));
    return {
      flags: (db.rankingFlags || []).map((f) => ({
        ...f,
        userName: safeDisplayName(profMap.get(f.user_id)),
      })),
      certificates: (db.certificates || []).map((c) => ({
        ...c,
        issuingNgoName: safeDisplayName(profMap.get(c.ngo_id)),
        recipientName: safeDisplayName(profMap.get(c.recipient_id || c.volunteer_id)),
      })),
      offers: (db.sponsorshipOffers || []).map((o) => ({
        ...o,
        providerName: safeDisplayName(profMap.get(o.provider_id)),
        volunteerName: safeDisplayName(profMap.get(o.volunteer_id)),
      })),
      notes: (db.thankYouNotes || []).map((n) => ({
        ...n,
        senderName: safeDisplayName(profMap.get(n.sender_id)),
        recipientName: safeDisplayName(profMap.get(n.recipient_id)),
      })),
      tips: (db.mentorshipTips || []).map((t) => ({
        ...t,
        authorName: safeDisplayName(profMap.get(t.author_id)),
      })),
    };
  },

  async adminReviewRankingFlag({ flagId, decision, notes, adminProfile }) {
    if (!['approved_full_credit', 'kept_capped', 'excluded'].includes(decision)) {
      throw new Error('Invalid flag decision.');
    }
    if (!notes?.trim()) {
      throw new Error('Admin review notes are required.');
    }

    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('admin_review_ranking_flag', {
        p_flag_id: flagId,
        p_decision: decision,
        p_notes: notes.trim(),
      });
      if (error) throw error;
      return data;
    }

    const db = readDemoState();
    const idx = (db.rankingFlags || []).findIndex((f) => f.id === flagId);
    if (idx === -1) throw new Error('Flag not found.');
    db.rankingFlags[idx] = {
      ...db.rankingFlags[idx],
      status: decision,
      admin_notes: notes.trim(),
      reviewed_by: adminProfile?.id || 'demo-admin-1',
      reviewed_at: new Date().toISOString(),
    };
    db.logs = [
      {
        id: `demo-log-${Date.now()}`,
        actor_id: adminProfile?.id || 'demo-admin-1',
        action: `ranking_flag_${decision}`,
        entity_type: 'ranking_flag',
        entity_id: flagId,
        summary: `Admin set ranking flag to ${decision}: ${notes.trim()}`,
        created_at: new Date().toISOString(),
      },
      ...(db.logs || []),
    ];
    writeDemoState(db);
    return db.rankingFlags[idx];
  },

  async adminRevokeCertificate({ certificateId, reason, adminProfile }) {
    if (!reason?.trim()) throw new Error('Revocation reason is required.');

    if (isSupabaseConfigured) {
      const { data, error } = await supabase.rpc('admin_revoke_certificate', {
        p_certificate_id: certificateId,
        p_reason: reason.trim(),
      });
      if (error) throw error;
      return data;
    }

    const db = readDemoState();
    const idx = (db.certificates || []).findIndex((c) => c.id === certificateId);
    if (idx === -1) throw new Error('Certificate not found.');
    db.certificates[idx] = {
      ...db.certificates[idx],
      status: 'revoked',
      revoked_by: adminProfile?.id || 'demo-admin-1',
      revoked_at: new Date().toISOString(),
      revoke_reason: reason.trim(),
    };
    writeDemoState(db);
    return db.certificates[idx];
  },

  async adminModerateRecognition({ kind, id, action, note = '' }) {
    if (isSupabaseConfigured) {
      if (kind === 'offer') {
        const { error } = await supabase
          .from('sponsorship_offers')
          .update({ status: 'moderated_removed', moderation_note: note || 'Removed by Admin' })
          .eq('id', id);
        if (error) throw error;
      } else if (kind === 'note') {
        const nextStatus =
          action === 'approve' || action === 'restore'
            ? 'approved'
            : action === 'reject'
            ? 'rejected'
            : 'hidden';
        const { error } = await supabase
          .from('thank_you_notes')
          .update({ moderation_status: nextStatus })
          .eq('id', id);
        if (error) throw error;
      } else if (kind === 'tip') {
        const nextStatus =
          action === 'approve' || action === 'restore'
            ? 'approved'
            : action === 'reject'
            ? 'rejected'
            : 'hidden';
        const { error } = await supabase
          .from('mentorship_tips')
          .update({ moderation_status: nextStatus })
          .eq('id', id);
        if (error) throw error;
      }
      return true;
    }

    const db = readDemoState();
    if (kind === 'offer') {
      const idx = (db.sponsorshipOffers || []).findIndex((o) => o.id === id);
      if (idx !== -1) {
        db.sponsorshipOffers[idx].status = 'moderated_removed';
        db.sponsorshipOffers[idx].moderation_note = note || 'Removed by Admin';
      }
    } else if (kind === 'note') {
      const idx = (db.thankYouNotes || []).findIndex((n) => n.id === id);
      if (idx !== -1) {
        db.thankYouNotes[idx].moderation_status =
          action === 'approve' || action === 'restore'
            ? 'approved'
            : action === 'reject'
            ? 'rejected'
            : 'hidden';
      }
    } else if (kind === 'tip') {
      const idx = (db.mentorshipTips || []).findIndex((t) => t.id === id);
      if (idx !== -1) {
        db.mentorshipTips[idx].moderation_status =
          action === 'approve' || action === 'restore'
            ? 'approved'
            : action === 'reject'
            ? 'rejected'
            : 'hidden';
      }
    }
    writeDemoState(db);
    return true;
  },
};
