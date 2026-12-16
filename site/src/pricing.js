export {
  DEFAULT_PRICING,
  AREA_BUCKETS,
  formatZAR,
  formatRange,
  isHighPrecisionAccuracy,
  progressiveAreaCost,
  calculatePoint,
  calculateEstimateRange,
  calculateQuote,
} from '../../shared/pricing.js';

import { DEFAULT_PRICING } from '../../shared/pricing.js';

export async function loadPricing(db) {
  const row = await db.prepare('SELECT config_json FROM pricing_config WHERE id = 1').first();
  if (!row?.config_json) {
    return structuredClone(DEFAULT_PRICING);
  }
  try {
    const parsed = JSON.parse(row.config_json);
    if (!parsed || typeof parsed !== 'object' || !(Number(parsed.pricing_version) >= DEFAULT_PRICING.pricing_version)) {
      return structuredClone(DEFAULT_PRICING);
    }
    const base = structuredClone(DEFAULT_PRICING);
    return {
      ...base,
      ...parsed,
      site_multipliers: { ...base.site_multipliers, ...(parsed.site_multipliers || {}) },
      deliverable_multipliers: { ...base.deliverable_multipliers, ...(parsed.deliverable_multipliers || {}) },
      access_multipliers: { ...base.access_multipliers, ...(parsed.access_multipliers || {}) },
      accuracy_multipliers: { ...base.accuracy_multipliers, ...(parsed.accuracy_multipliers || {}) },
      capture_sqm_per_day: { ...base.capture_sqm_per_day, ...(parsed.capture_sqm_per_day || {}) },
      lod_multipliers: { ...base.lod_multipliers, ...(parsed.lod_multipliers || {}) },
      discipline_multipliers: { ...base.discipline_multipliers, ...(parsed.discipline_multipliers || {}) },
    };
  } catch {
    return structuredClone(DEFAULT_PRICING);
  }
}
