/**
 * Centralized configuration and pure calculation helpers for
 * "The Food Rescue Journey" — badges, tenure milestones, anti-gaming caps,
 * community goals, collective milestones, and seasonal campaigns.
 */

export const RANKING_CAPS = {
  maxServingsPerListing: 500,
  maxServingsPerProviderPerDay: 2000,
};

export const JOURNEY_LEVELS = [
  {
    key: 'seedling',
    order: 1,
    tenureDays: 30,
    thresholds: {
      provider: 100, // servings
      volunteer: 5,  // verified deliveries
      ngo: 5,        // verified food rescues received
    },
    roleTitleKey: {
      provider: 'journey.levels.seedling.providerTitle',
      volunteer: 'journey.levels.seedling.volunteerTitle',
      ngo: 'journey.levels.seedling.ngoTitle',
    },
    accent: {
      ring: '#43A875',
      bgLight: '#EEF7F3',
      bgDark: '#122920',
      textLight: '#176B4D',
      textDark: '#7BC3A4',
    },
  },
  {
    key: 'sprout',
    order: 2,
    tenureDays: 90,
    thresholds: {
      provider: 500,
      volunteer: 25,
      ngo: 25,
    },
    roleTitleKey: {
      provider: 'journey.levels.sprout.providerTitle',
      volunteer: 'journey.levels.sprout.volunteerTitle',
      ngo: 'journey.levels.sprout.ngoTitle',
    },
    accent: {
      ring: '#24855F',
      bgLight: '#D4ECE1',
      bgDark: '#143326',
      textLight: '#12543C',
      textDark: '#A9D9C3',
    },
  },
  {
    key: 'harvester',
    order: 3,
    tenureDays: 180,
    thresholds: {
      provider: 1500,
      volunteer: 75,
      ngo: 75,
    },
    roleTitleKey: {
      provider: 'journey.levels.harvester.providerTitle',
      volunteer: 'journey.levels.harvester.volunteerTitle',
      ngo: 'journey.levels.harvester.ngoTitle',
    },
    accent: {
      ring: '#D99126',
      bgLight: '#FEF7E0',
      bgDark: '#2B2210',
      textLight: '#9A5B09',
      textDark: '#F4C46A',
    },
  },
  {
    key: 'guardian',
    order: 4,
    tenureDays: 365,
    thresholds: {
      provider: 5000,
      volunteer: 200,
      ngo: 200,
    },
    roleTitleKey: {
      provider: 'journey.levels.guardian.providerTitle',
      volunteer: 'journey.levels.guardian.volunteerTitle',
      ngo: 'journey.levels.guardian.ngoTitle',
    },
    accent: {
      ring: '#0F766E',
      bgLight: '#E6F4F1',
      bgDark: '#0F2A2A',
      textLight: '#0F5954',
      textDark: '#6EE7B7',
    },
  },
  {
    key: 'community_pillar',
    order: 5,
    tenureDays: 730,
    thresholds: {
      provider: 15000,
      volunteer: 500,
      ngo: 500,
    },
    roleTitleKey: {
      provider: 'journey.levels.community_pillar.providerTitle',
      volunteer: 'journey.levels.community_pillar.volunteerTitle',
      ngo: 'journey.levels.community_pillar.ngoTitle',
    },
    accent: {
      ring: '#B47B1E',
      bgLight: '#F4EFE4',
      bgDark: '#231D12',
      textLight: '#073B2A',
      textDark: '#FDE68A',
    },
  },
];

export const MILESTONE_BADGES = [
  {
    key: 'first_food_rescue',
    roles: ['provider', 'ngo'],
    check: ({ role, contributionTotal = 0, ngoVerifiedDeliveries = 0 }) =>
      role === 'ngo' ? ngoVerifiedDeliveries >= 1 : contributionTotal >= 1,
  },
  {
    key: 'first_successful_delivery',
    roles: ['volunteer'],
    check: ({ contributionTotal = 0 }) => contributionTotal >= 1,
  },
  {
    key: 'consistent_contributor',
    roles: ['provider', 'volunteer', 'ngo'],
    check: ({ role, contributionTotal = 0, ngoVerifiedDeliveries = 0 }) =>
      role === 'provider'
        ? contributionTotal >= 250
        : role === 'ngo'
          ? ngoVerifiedDeliveries >= 10
          : contributionTotal >= 10,
  },
  {
    key: 'community_supporter',
    roles: ['provider', 'volunteer', 'ngo'],
    check: ({ role, contributionTotal = 0, ngoVerifiedDeliveries = 0 }) =>
      role === 'ngo'
        ? ngoVerifiedDeliveries >= 5
        : role === 'volunteer'
          ? contributionTotal >= 5
          : contributionTotal >= 50,
  },
  {
    key: 'long_term_contributor',
    roles: ['provider', 'volunteer', 'ngo'],
    check: ({ role, tenureDays = 0, contributionTotal = 0, ngoVerifiedDeliveries = 0 }) =>
      tenureDays >= 90 &&
      (role === 'ngo' ? ngoVerifiedDeliveries >= 1 : contributionTotal >= 1),
  },
  {
    key: 'trusted_food_partner',
    roles: ['provider', 'volunteer', 'ngo'],
    check: ({ role, isVerifiedAccount, contributionTotal = 0, ngoVerifiedDeliveries = 0 }) =>
      Boolean(isVerifiedAccount) &&
      (role === 'ngo'
        ? ngoVerifiedDeliveries >= 10
        : role === 'volunteer'
          ? contributionTotal >= 10
          : contributionTotal >= 100),
  },
];

export const COMMUNITY_GOALS = [
  {
    key: 'monthly_servings',
    metric: 'monthlyServings',
    target: 10000,
    unitKey: 'common.servings',
  },
  {
    key: 'verified_deliveries',
    metric: 'allTimeDeliveries',
    target: 500,
    unitKey: 'journey.deliveriesUnit',
  },
  {
    key: 'supported_ngos',
    metric: 'supportedNgos',
    target: 25,
    unitKey: 'journey.ngosUnit',
  },
];

export const COLLECTIVE_MILESTONES = [
  { key: 'servings_10k', metric: 'allTimeServings', threshold: 10000 },
  { key: 'deliveries_1k', metric: 'allTimeDeliveries', threshold: 1000 },
  { key: 'orgs_100', metric: 'participatingOrgs', threshold: 100 },
];

export const SEASONAL_CAMPAIGNS = [
  {
    key: 'zero_waste_week',
    titleKey: 'journey.campaigns.zeroWasteTitle',
    descKey: 'journey.campaigns.zeroWasteDesc',
    badgeKey: 'journey.campaigns.activeTag',
  },
  {
    key: 'winter_support',
    titleKey: 'journey.campaigns.winterTitle',
    descKey: 'journey.campaigns.winterDesc',
    badgeKey: 'journey.campaigns.safetyFirstTag',
  },
  {
    key: 'festival_rescue',
    titleKey: 'journey.campaigns.festivalTitle',
    descKey: 'journey.campaigns.festivalDesc',
    badgeKey: 'journey.campaigns.communityTag',
  },
];

export function isVerifiedDelivery(task) {
  if (!task) return false;
  return (
    task.delivery_status === 'Verified' &&
    ['Matched', 'Manually Approved'].includes(task.image_comparison_status)
  );
}

export function isVerifiedSelfPickup(request) {
  if (!request) return false;
  return (
    request.delivery_preference === 'self_pickup' &&
    request.pickup_status === 'completed' &&
    ['verified', 'manually_approved'].includes(request.image_verification_status)
  );
}

export function getTenureDays(createdAt, now = new Date()) {
  if (!createdAt) return 0;
  const start = new Date(createdAt).getTime();
  if (Number.isNaN(start)) return 0;
  return Math.max(0, Math.floor((now.getTime() - start) / 86400000));
}

export function getLevelMeta(levelKey) {
  return JOURNEY_LEVELS.find((lvl) => lvl.key === levelKey) || null;
}

export function computeJourneyProgress({ role = 'provider', contributionTotal = 0, tenureDays = 0 }) {
  const category = role === 'volunteer' ? 'volunteer' : role === 'ngo' ? 'ngo' : 'provider';
  const safeTotal = Math.max(0, Number(contributionTotal) || 0);
  const safeTenure = Math.max(0, Number(tenureDays) || 0);

  let currentLevel = null;
  let nextLevel = JOURNEY_LEVELS[0];

  for (let i = 0; i < JOURNEY_LEVELS.length; i += 1) {
    const lvl = JOURNEY_LEVELS[i];
    const reqContribution = lvl.thresholds[category];
    const reqTenure = lvl.tenureDays;
    if (safeTotal >= reqContribution && safeTenure >= reqTenure) {
      currentLevel = lvl;
      nextLevel = JOURNEY_LEVELS[i + 1] || null;
    } else {
      nextLevel = lvl;
      break;
    }
  }

  const targetContribution = nextLevel ? nextLevel.thresholds[category] : currentLevel.thresholds[category];
  const targetTenure = nextLevel ? nextLevel.tenureDays : currentLevel.tenureDays;

  const remainingContribution = nextLevel ? Math.max(0, targetContribution - safeTotal) : 0;
  const remainingTenureDays = nextLevel ? Math.max(0, targetTenure - safeTenure) : 0;

  const contributionPct = nextLevel
    ? Math.min(100, Math.round((safeTotal / Math.max(1, targetContribution)) * 100))
    : 100;
  const tenurePct = nextLevel
    ? Math.min(100, Math.round((safeTenure / Math.max(1, targetTenure)) * 100))
    : 100;

  return {
    category,
    contributionTotal: safeTotal,
    tenureDays: safeTenure,
    currentLevel,
    nextLevel,
    remainingContribution,
    remainingTenureDays,
    contributionPct,
    tenurePct,
    overallPct: Math.min(contributionPct, tenurePct),
    levels: JOURNEY_LEVELS.map((lvl) => ({
      ...lvl,
      earned: safeTotal >= lvl.thresholds[category] && safeTenure >= lvl.tenureDays,
      requiredContribution: lvl.thresholds[category],
      requiredTenureDays: lvl.tenureDays,
    })),
  };
}

export function evaluateMilestoneBadges(ctx) {
  return MILESTONE_BADGES.filter((b) => b.roles.includes(ctx.role)).map((b) => ({
    key: b.key,
    earned: Boolean(b.check(ctx)),
  }));
}
