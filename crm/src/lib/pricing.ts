export const DEFAULT_PRICING = {
  pricing_version: 2,
  area_tiers: [
    { max_area: 200 as number | null, rate: 18.0 },
    { max_area: 1000, rate: 13.0 },
    { max_area: 5000, rate: 7.5 },
    { max_area: 10000, rate: 5.5 },
    { max_area: null, rate: 4.0 },
  ],
  site_multipliers: {
    'Commercial/Retail/Residential': 1.0,
    'Civil Infrastructure': 1.2,
    'Industrial Facility / Plant': 1.5,
    'Mining (Surface)': 1.5,
    'Mining (Underground)': 2.0,
  } as Record<string, number>,
  processing_base: 0.2,
  deliverable_multipliers: {
    raw: 0.0,
    viewer: 0.1,
    cad: 0.5,
    topo: 0.4,
    bim: 1.2,
  } as Record<string, number>,
  flat_fee: 2500,
  floor: 4500,
  access_multipliers: {
    'Standard business hours only': 1.0,
    'After-hours / Weekend work required': 1.15,
    'High-security clearance / Escort required': 1.2,
    'Operational plant/mine site': 1.25,
    'Operational plant/mine site (Simultaneous ops)': 1.25,
  } as Record<string, number>,
  accuracy_multipliers: {
    Standard: 0.75,
    'High Precision': 1.2,
  } as Record<string, number>,
  capture_sqm_per_day: {
    Standard: 3000,
    'High Precision': 1400,
  } as Record<string, number>,
  lod_multipliers: {
    100: 0.6,
    200: 0.8,
    300: 1.0,
    400: 1.35,
  } as Record<string, number>,
  discipline_multipliers: {
    architectural: 1.0,
    structural: 0.25,
    mep: 0.45,
    site: 0.15,
  } as Record<string, number>,
};

export const AREA_BUCKETS: Record<number, { min: number; max: number; mid: number }> = {
  100: { min: 50, max: 150, mid: 100 },
  300: { min: 150, max: 600, mid: 300 },
  1000: { min: 600, max: 2500, mid: 1000 },
  5000: { min: 2500, max: 15000, mid: 5000 },
};

export type QuoteInput = {
  area?: number;
  complexity?: string;
  deliverables?: string[];
  access?: string;
  accuracy?: string;
  bimLevel?: string;
  lod?: string;
  systems?: string[] | string;
  includeTravel?: boolean;
  currency?: 'ZAR' | 'USD';
  distanceKm?: number;
  travelCost?: number;
  travelAccommodationCost?: number;
  areaUnknown?: boolean;
  areaBucket?: number;
  baseRate?: number;
  finalPrice?: number;
};

export function calculateTravelCost(distanceKm: number = 0): { extraKm: number; costZar: number; isFree: boolean } {
  const d = Math.max(0, Number(distanceKm) || 0);
  if (d <= 30) {
    return { extraKm: 0, costZar: 0, isFree: true };
  }
  const extraKm = d - 30;
  const costZar = Math.round(extraKm * 18.5 * 2);
  return { extraKm, costZar, isFree: false };
}

export type PricingConfig = typeof DEFAULT_PRICING;

export function formatZAR(val: number) {
  return new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' }).format(Number(val) || 0);
}

export function formatRange(low: number, high: number) {
  return `${formatZAR(low)} – ${formatZAR(high)}`;
}

export function isHighPrecisionAccuracy(accuracy?: string): boolean {
  if (!accuracy) return false;
  const lower = String(accuracy).toLowerCase();
  return lower.includes('high') || lower.includes('tls only') || /(?:^|[^\d])2\s*mm/.test(lower);
}

function pickAccessMult(config: PricingConfig, access?: string) {
  const table = { ...DEFAULT_PRICING.access_multipliers, ...(config.access_multipliers || {}) };
  if (!access) return 1;
  if (table[access] != null) return Number(table[access]);
  const key = Object.keys(table).find((k) => access.startsWith(k) || access.includes(k));
  return key ? Number(table[key]) : 1;
}

function pickAccuracyMult(config: PricingConfig, accuracy?: string) {
  const table = { ...DEFAULT_PRICING.accuracy_multipliers, ...(config.accuracy_multipliers || {}) };
  if (accuracy && table[accuracy] != null) return Number(table[accuracy]);
  if (isHighPrecisionAccuracy(accuracy)) return Number(table['High Precision'] ?? 1.2);
  return Number(table.Standard ?? 0.75);
}

function pickLodMult(config: PricingConfig, bimLevel?: string) {
  const table = { ...DEFAULT_PRICING.lod_multipliers, ...(config.lod_multipliers || {}) };
  const lod = String(bimLevel || '300').replace(/\D/g, '').slice(0, 3) || '300';
  return Number(table[lod] ?? table[Number(lod)] ?? 1);
}

export function progressiveAreaCost(config: PricingConfig, rawArea: number): { rawAreaCost: number; baseRate: number } {
  const area = Math.max(0, Number(rawArea) || 0);
  const tiers =
    Array.isArray(config?.area_tiers) && config.area_tiers.length > 0
      ? config.area_tiers
      : DEFAULT_PRICING.area_tiers;

  const finiteTiers = tiers
    .filter((t) => t && t.max_area != null)
    .sort((a, b) => Number(a.max_area) - Number(b.max_area));
  const unboundedTier = tiers.find((t) => t && t.max_area == null);
  const unboundedRate =
    unboundedTier != null
      ? Number(unboundedTier.rate)
      : Number(finiteTiers[finiteTiers.length - 1]?.rate ?? 4.0);

  let total = 0;
  let prevMax = 0;
  for (const tier of finiteTiers) {
    if (area <= prevMax) break;
    const tierMax = Number(tier.max_area);
    const upper = Math.min(area, tierMax);
    const band = Math.max(0, upper - prevMax);
    total += band * Number(tier.rate);
    prevMax = Math.max(prevMax, tierMax);
  }
  if (area > prevMax) {
    total += (area - prevMax) * unboundedRate;
  }

  const rawAreaCost = Math.round(total * 100) / 100;
  const baseRate =
    area > 0
      ? Math.round((rawAreaCost / area) * 100) / 100
      : Number(finiteTiers[0]?.rate ?? 18.0);

  return { rawAreaCost, baseRate };
}

function isBimDeliverable(d: string): boolean {
  const l = String(d || '').toLowerCase();
  return l.includes('bim') || l.includes('rvt') || l.includes('revit') || l.includes('3d model');
}

function isCadDeliverable(d: string): boolean {
  const l = String(d || '').toLowerCase();
  return l.includes('cad') || l.includes('dwg') || l.includes('2d') || l.includes('floor plan');
}

export function calculatePoint(config: PricingConfig, input: QuoteInput) {
  const cfg = config || DEFAULT_PRICING;
  const area = Math.max(0, Number(input.area) || 0);
  const complexity = input.complexity || 'Commercial/Retail/Residential';
  const deliverables = Array.isArray(input.deliverables) ? input.deliverables.map(String) : [];
  const access = input.access || 'Standard business hours only';
  const accuracy = input.accuracy || 'Standard';
  const bimLevel = input.bimLevel || input.lod || '300';

  const hasBim = deliverables.some(isBimDeliverable);
  const hasCad = deliverables.some(isCadDeliverable);
  const lodMult = hasBim ? pickLodMult(cfg, bimLevel) : 1;

  let baseRate: number;
  let rawAreaCost: number;
  if (input.baseRate != null) {
    baseRate = Number(input.baseRate);
    rawAreaCost = area * baseRate;
  } else {
    const prog = progressiveAreaCost(cfg, area);
    rawAreaCost = prog.rawAreaCost;
    baseRate = prog.baseRate;
  }

  const siteMult = cfg.site_multipliers?.[complexity] ?? DEFAULT_PRICING.site_multipliers[complexity] ?? 1;
  const accessMult = pickAccessMult(cfg, access);
  const accuracyMult = pickAccuracyMult(cfg, accuracy);
  const flatFee = Number(cfg.flat_fee ?? DEFAULT_PRICING.flat_fee);

  const fieldScanBase = rawAreaCost * siteMult * accuracyMult;
  const fieldCost = (fieldScanBase + flatFee) * accessMult;

  // Discipline / Elements to be Modeled multiplier
  let disciplineMult = 1.0;
  const rawSystems = input.systems;
  let systems: string[] = [];
  if (Array.isArray(rawSystems)) {
    systems = rawSystems.map((s) => String(s).toLowerCase());
  } else if (typeof rawSystems === 'string' && rawSystems) {
    const lower = rawSystems.toLowerCase();
    if (lower.includes('architectural')) systems.push('architectural');
    if (lower.includes('structural')) systems.push('structural');
    if (lower.includes('mep')) systems.push('mep');
    if (lower.includes('site') || lower.includes('topography')) systems.push('site');
  }

  if (hasBim && systems.length > 0) {
    const discTable = cfg.discipline_multipliers || DEFAULT_PRICING.discipline_multipliers;
    let extraDisciplineEffort = 0;
    if (systems.includes('structural')) extraDisciplineEffort += Number(discTable.structural ?? 0.25);
    if (systems.includes('mep')) extraDisciplineEffort += Number(discTable.mep ?? 0.45);
    if (systems.includes('site')) extraDisciplineEffort += Number(discTable.site ?? 0.15);
    disciplineMult = 1.0 + extraDisciplineEffort;
  }

  const processingBase = Number(cfg.processing_base ?? DEFAULT_PRICING.processing_base);
  const delivMults = cfg.deliverable_multipliers || DEFAULT_PRICING.deliverable_multipliers;
  let processingMult = processingBase;

  const hasRaw = deliverables.some((d) => String(d).toLowerCase().includes('raw'));

  const discLabels: string[] = [];
  if (systems.includes('architectural')) discLabels.push('Architectural');
  if (systems.includes('structural')) discLabels.push('Structural');
  if (systems.includes('mep')) discLabels.push('MEP Services');
  if (systems.includes('site')) discLabels.push('Site / Civil');
  const discList = discLabels.join(', ');

  const deliverableLines: { label: string; amount: number }[] = [
    {
      label: hasRaw
        ? 'Point Cloud Registration, Alignment & Delivery (.E57 / .RCP / .LAS)'
        : 'Point Cloud Registration & Control Alignment',
      amount: rawAreaCost * processingBase,
    },
  ];

  for (const id of deliverables) {
    const lower = id.toLowerCase();
    if (lower.includes('raw')) {
      continue;
    }

    let add = 0;
    if (isBimDeliverable(id)) {
      add = Number(delivMults.bim ?? 1.2) * disciplineMult * lodMult;
      deliverableLines.push({
        label: `3D Revit BIM Model (.RVT) — LOD ${bimLevel}${discList ? ` (${discList})` : ''}`,
        amount: rawAreaCost * add,
      });
    } else if (isCadDeliverable(id)) {
      add = Number(delivMults.cad ?? 0.5);
      deliverableLines.push({
        label: '2D CAD Floor Plans & Elevations (.DWG)',
        amount: rawAreaCost * add,
      });
    } else if (lower.includes('topo')) {
      add = Number(delivMults.topo ?? 0.4);
      deliverableLines.push({
        label: 'Topographical Survey & 3D Surface Mesh',
        amount: rawAreaCost * add,
      });
    } else if (lower.includes('viewer')) {
      add = Number(delivMults.viewer ?? 0.1);
      deliverableLines.push({
        label: 'Web-Based 3D Point Cloud Viewer',
        amount: rawAreaCost * add,
      });
    } else if (delivMults[id] != null) {
      add = Number(delivMults[id]);
      deliverableLines.push({
        label: `Deliverable — ${id}`,
        amount: rawAreaCost * add,
      });
    }
    processingMult += add;
  }

  const processingCost = rawAreaCost * processingMult;

  // Direct Travel & Accommodation Cost Bundled Figure (or distance fallback)
  const includeTravel = input.includeTravel !== false;
  let travelAccomCost = 0;
  if (includeTravel) {
    if (input.travelAccommodationCost != null) {
      travelAccomCost = Math.max(0, Number(input.travelAccommodationCost) || 0);
    } else if (input.travelCost != null) {
      travelAccomCost = Math.max(0, Number(input.travelCost) || 0);
    } else if (input.distanceKm != null && Number(input.distanceKm) > 0) {
      travelAccomCost = calculateTravelCost(input.distanceKm).costZar;
    }
  }

  let mid = fieldCost + processingCost + travelAccomCost;
  const floor = Number(cfg.floor ?? DEFAULT_PRICING.floor);
  if (mid < floor) mid = floor;
  if (input.finalPrice != null && Number(input.finalPrice) > 0) mid = Number(input.finalPrice);

  const highPrec = isHighPrecisionAccuracy(accuracy);
  const captureTable = {
    ...DEFAULT_PRICING.capture_sqm_per_day,
    ...(cfg.capture_sqm_per_day || {}),
  };
  const sqmPerDay = highPrec
    ? Number(captureTable['High Precision'] ?? 1400)
    : Number(captureTable.Standard ?? 3000);
  const baseFieldDays = Math.max(1, Math.ceil(area / sqmPerDay));
  const fieldDays = Math.max(1, Math.ceil(baseFieldDays * siteMult * accessMult));

  let processRatio = 1;
  if (hasCad) processRatio += 0.5;
  if (hasBim) processRatio += 1.5 * lodMult;
  const baseProcessDays = Math.max(1, Math.ceil((area / 1500) * siteMult));
  const processDays = Math.max(1, Math.ceil(baseProcessDays * processRatio));

  const areaFormatted = String(Math.round(area)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const accessSurcharge = (fieldScanBase + flatFee) * (accessMult - 1);

  const travelLine =
    travelAccomCost > 0
      ? { label: 'Travel & Accommodation Allowance', amount: travelAccomCost }
      : {
          label:
            input.currency === 'USD'
              ? 'Travel & Accommodation'
              : 'Travel & Accommodation (Local — Gauteng)',
          amount: 0,
        };

  const formatAccessLabel = (rawAccess: string): string => {
    const lower = rawAccess.toLowerCase();
    if (lower.includes('simultaneous') || lower.includes('operational plant')) {
      return 'Operational Plant / Mine Site (SIMOPS)';
    }
    return rawAccess;
  };

  const lines: { label: string; amount: number }[] = [
    {
      label: `3D Field Capture — ${highPrec ? 'Terrestrial TLS Only (±2mm)' : 'Hybrid TLS Control + SLAM Infill (±5–10mm)'} (${areaFormatted} m² · ${complexity})`,
      amount: fieldScanBase,
    },
    {
      label: 'Mobilisation & Survey Control Setup',
      amount: flatFee,
    },
  ];

  if (accessSurcharge > 0) {
    lines.push({
      label: `Site Access & Safety Allowance — ${formatAccessLabel(access)}`,
      amount: accessSurcharge,
    });
  }

  lines.push(...deliverableLines);
  if (includeTravel) {
    lines.push(travelLine);
  }

  return {
    amount: mid,
    fieldCost,
    processingCost,
    baseRate,
    siteMult,
    accessMult,
    accuracyMult,
    lodMult,
    processingMult,
    flatFee,
    floor,
    fieldDays,
    processDays,
    lines,
  };
}

export function calculateEstimateRange(config: PricingConfig, input: QuoteInput) {
  const areaUnknown = Boolean(input.areaUnknown);
  const bucketKey = Number(input.areaBucket || input.area);
  const bucket = areaUnknown ? AREA_BUCKETS[bucketKey] || AREA_BUCKETS[Number(input.area)] : null;

  const midArea = bucket ? bucket.mid : Math.max(0, Number(input.area) || 0);
  const midPoint = calculatePoint(config, { ...input, area: midArea });

  let low: number;
  let high: number;
  if (bucket) {
    low = calculatePoint(config, { ...input, area: bucket.min, finalPrice: undefined }).amount;
    high = calculatePoint(config, { ...input, area: bucket.max, finalPrice: undefined }).amount;
  } else {
    low = Math.max(midPoint.floor, midPoint.amount * 0.85);
    high = Math.max(low, midPoint.amount * 1.15);
  }
  if (low > high) {
    const tmp = low;
    low = high;
    high = tmp;
  }

  return {
    low,
    mid: midPoint.amount,
    high,
    formatted: formatRange(low, high),
    formattedMid: formatZAR(midPoint.amount),
    area: midArea,
    fieldDays: midPoint.fieldDays,
    processDays: midPoint.processDays,
    breakdown: {
      ...midPoint,
      low,
      high,
      areaUnknown,
      bucket: bucket || null,
    },
    totalPrice: midPoint.amount,
  };
}

export function calculateQuote(
  area: number,
  complexity: string,
  deliverables: string[],
  overrides?: { baseRate?: number; finalPrice?: number },
  extras?: QuoteInput
) {
  const range = calculateEstimateRange(DEFAULT_PRICING, {
    area,
    complexity,
    deliverables,
    access: extras?.access,
    accuracy: extras?.accuracy,
    bimLevel: extras?.bimLevel,
    systems: extras?.systems,
    includeTravel: extras?.includeTravel,
    travelAccommodationCost: extras?.travelAccommodationCost,
    travelCost: extras?.travelCost,
    distanceKm: extras?.distanceKm,
    areaUnknown: extras?.areaUnknown,
    areaBucket: extras?.areaBucket,
    baseRate: overrides?.baseRate,
    finalPrice: overrides?.finalPrice,
  });
  return {
    totalPrice: overrides?.finalPrice || range.mid,
    fieldDays: range.fieldDays,
    processDays: range.processDays,
    low: range.low,
    mid: range.mid,
    high: range.high,
    formatted: range.formatted,
    breakdown: range.breakdown,
  };
}
