export type QuoteCurrency = 'ZAR' | 'USD';

export const DEFAULT_USD_RATE = 17.8;
export const FNB_SWIFT_CODE = 'FIRNZAJJ';

export function normalizeCurrency(raw: unknown): QuoteCurrency {
  const s = String(raw || '').trim().toUpperCase();
  return s === 'USD' ? 'USD' : 'ZAR';
}

export function parseBooleanFlag(raw: unknown, fallback: boolean): boolean {
  if (raw === true || raw === 1) return true;
  if (raw === false || raw === 0) return false;
  if (typeof raw === 'string') {
    const s = raw.trim().toLowerCase();
    if (s === 'true' || s === '1' || s === 'yes' || s === 'on') return true;
    if (s === 'false' || s === '0' || s === 'no' || s === 'off') return false;
  }
  return fallback;
}

export function normalizeExchangeRate(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0.01) return DEFAULT_USD_RATE;
  const rounded = Math.round(n * 10000) / 10000;
  return rounded < 0.01 ? DEFAULT_USD_RATE : rounded;
}

/**
 * Classifies zero-cost line items cleanly so client-covered / excluded rows
 * never falsely display "Included" on formal Quotes or Invoices.
 */
export function formatZeroLineStatus(description: string): 'By Client' | 'Included' {
  const lower = String(description || '').toLowerCase();
  if (
    /\bby client\b|client[- ]covered|client[- ]provided|covered by client|arranged.*client|\bexcluded\b/.test(
      lower
    )
  ) {
    return 'By Client';
  }
  return 'Included';
}

export function convertFromZar(amountZar: number, currency: QuoteCurrency, exchangeRate: number): number {
  const zar = Number(amountZar) || 0;
  if (currency !== 'USD') return Math.round(zar * 100) / 100;
  const rate = normalizeExchangeRate(exchangeRate);
  return Math.round((zar / rate) * 100) / 100;
}

export function convertToZar(amountDisplay: number, currency: QuoteCurrency, exchangeRate: number): number {
  const val = Number(amountDisplay) || 0;
  if (currency !== 'USD') return Math.round(val * 100) / 100;
  const rate = normalizeExchangeRate(exchangeRate);
  return Math.round(val * rate * 100) / 100;
}

/**
 * Formats an amount already expressed in the target currency.
 * Uses unambiguous ASCII-safe `USD 34,000.00` for USD and standard `en-ZA` ZAR formatting for ZAR.
 */
export function formatMoney(amount: number, currency: QuoteCurrency = 'ZAR'): string {
  const val = Number(amount) || 0;
  if (currency === 'USD') {
    const formatted = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(val);
    return `USD ${formatted}`;
  }
  return new Intl.NumberFormat('en-ZA', {
    style: 'currency',
    currency: 'ZAR',
  }).format(val);
}

export function formatMoneyRange(low: number, high: number, currency: QuoteCurrency = 'ZAR'): string {
  return `${formatMoney(low, currency)} – ${formatMoney(high, currency)}`;
}

export interface SpecialConditionPreset {
  id: string;
  label: string;
  shortDesc: string;
  text: string;
}

export type LodLevel = '100' | '200' | '300' | '400';

const LOD_LEVELS: readonly LodLevel[] = ['100', '200', '300', '400'];

export function normalizeLodLevel(raw?: unknown): LodLevel {
  const digits = String(raw || '300').replace(/\D/g, '').slice(0, 3);
  if (digits === '100' || digits === '200' || digits === '300' || digits === '400') {
    return digits;
  }
  return '300';
}

export const LOD_MODELLING_PRESETS: Record<LodLevel, SpecialConditionPreset> = {
  '100': {
    id: 'lod-modelling-scope',
    label: 'Modelling Scope (LOD 100)',
    shortDesc: 'Conceptual building/plant massing, levels & footprint; excludes detailed structure/MEP',
    text:
      '3D Modelling Scope (LOD 100 — Conceptual Massing): 3D modelling covers overall building or plant envelope, primary massing, major floor and roof levels, and site footprint for early feasibility and spatial planning. Detailed structural members, internal partitions, doors/windows, MEP/piping systems, and equipment geometry are excluded unless explicitly itemised.',
  },
  '200': {
    id: 'lod-modelling-scope',
    label: 'Modelling Scope (LOD 200)',
    shortDesc: 'Approximate spatial geometry & generic layout massing (pipes >= DN100); excludes fabrication',
    text:
      '3D Modelling Scope (LOD 200 — General Layout & Space Planning): 3D modelling covers approximate spatial geometry and generic structural, architectural, and major equipment/piping massing (pipes >= DN100) for general arrangement layouts and design coordination. Exact steel connection geometry, pipe schedules, small-bore piping (< DN100), valves/flanges, and fabrication detailing are excluded unless explicitly itemised.',
  },
  '300': {
    id: 'lod-modelling-scope',
    label: 'Modelling Scope (LOD 300)',
    shortDesc: 'Precise as-built steel, architecture, piping >= DN50, cable trays >= 100mm & equipment envelopes',
    text:
      '3D Modelling Scope (LOD 300 — Precise As-Built): 3D modelling covers primary and secondary structural steelwork, walls, floors, stairs, platforms, handrails, concrete plinths and retaining walls, conveyors, chutes, tanks, cable trays (>= 100mm), process piping/MEP (>= DN50), and major mechanical equipment modelled as accurate outer-geometry and tie-in/nozzle envelopes as visibly captured in the laser scan. Small-bore instrumentation tubing (< DN50), loose flexible cabling, fasteners/bolts, and internal machinery components are excluded unless explicitly itemised.',
  },
  '400': {
    id: 'lod-modelling-scope',
    label: 'Modelling Scope (LOD 400)',
    shortDesc: 'Fabrication & tie-in grade steel profiles, plates, pipe spools >= DN25, flanges & nozzles',
    text:
      '3D Modelling Scope (LOD 400 — Fabrication & Tie-In Grade): 3D modelling covers fabrication-level structural steel profiles, connection plates, pipe spools (>= DN25), valves, flanges, supports/hangers, cable trays, and precise equipment tie-in nozzles as visibly captured in the laser scan. Hidden or occluded internal geometry, pipe wall thicknesses/schedules, engineering fabrication shop drawings/sign-off, weld/bolt specifications, small-bore instrumentation tubing (< DN25), and internal machinery components are excluded unless explicitly itemised.',
  },
};

const SADC_CLIENT_LOGISTICS_PRESET: SpecialConditionPreset = {
  id: 'sadc-client-logistics',
  label: 'SADC Client Travel & DGDA Customs',
  shortDesc: 'Client covers flights, hotel/camp, transfers, visas & temporary equipment import',
  text:
    'Client-Provided Cross-Border Logistics & Customs: All return flights (incl. excess baggage for LiDAR equipment cases and tripods), secure single-occupancy accommodation and meals (or USD 55/person/day per diem), airport and daily site transport, official business visa invitation letters and visa fees, mine medicals/inductions, and temporary equipment import/re-export clearance and customs bonds (Admission Temporaire / ATA Carnet) shall be arranged and covered directly by the Client. 3D Scan Metrics will supply equipment serial numbers, pro-forma valuations, and packing lists prior to mobilisation.',
};

const OPERATIONAL_STANDBY_PRESET: SpecialConditionPreset = {
  id: 'operational-standby',
  label: 'Operational Plant Standby Terms',
  shortDesc: 'Confirms SIMOPS, induction & customs standby logging and half/full-day billing',
  text:
    'Operational Site Standby Protocol: In addition to Clause 4.5, any site access delay exceeding two (2) hours per shift due to mine/plant SIMOPS lockouts, working-at-heights permits, medicals, inductions, or customs clearance hold-ups shall be logged daily on a signed site timesheet and billed pro-rata (half-day minimum) at the applicable crew standby rate (R 18 000 / USD 1,000 per day for a 2-person crew).',
};

const SHUTDOWN_VIBRATION_PRESET: SpecialConditionPreset = {
  id: 'shutdown-vibration',
  label: 'Shutdown / Live Vibration Window',
  shortDesc: 'Recommends maintenance stop for mills/crushers; excludes live vibration re-scans',
  text:
    'Equipment Vibration & Shutdown Access: High-precision terrestrial scanning around active ball mills, crushers, or vibrating screens is recommended during a scheduled maintenance shutdown. Where scanning is instructed during live plant operations, 3D Scan Metrics shall not be liable for vibration-induced point cloud noise, and any subsequent re-scans required shall be billed as additional field time.',
};

export function getSpecialConditionPresets(bimLevel?: unknown): SpecialConditionPreset[] {
  return [
    SADC_CLIENT_LOGISTICS_PRESET,
    LOD_MODELLING_PRESETS[normalizeLodLevel(bimLevel)],
    OPERATIONAL_STANDBY_PRESET,
    SHUTDOWN_VIBRATION_PRESET,
  ];
}

export const SPECIAL_CONDITION_PRESETS: SpecialConditionPreset[] = getSpecialConditionPresets('300');

export function syncLodPresetInText(currentText: string, nextBimLevel: unknown): string {
  if (!currentText) return currentText;
  const nextText = LOD_MODELLING_PRESETS[normalizeLodLevel(nextBimLevel)].text;
  for (const lvl of LOD_LEVELS) {
    const existingText = LOD_MODELLING_PRESETS[lvl].text;
    if (currentText.includes(existingText)) {
      if (existingText === nextText) return currentText;
      return currentText.replace(existingText, nextText);
    }
  }
  return currentText;
}

export function toggleSpecialConditionPresetText(
  currentText: string,
  preset: SpecialConditionPreset
): string {
  if (currentText.includes(preset.text)) {
    return currentText
      .replace(preset.text, '')
      .replace(/(?:\r?\n){3,}/g, '\n\n')
      .trim();
  }
  if (preset.id === 'lod-modelling-scope') {
    const existingLod = Object.values(LOD_MODELLING_PRESETS).find(
      (p) => p.text !== preset.text && currentText.includes(p.text)
    );
    if (existingLod) {
      return currentText.replace(existingLod.text, preset.text);
    }
  }
  const trimmed = currentText.trim();
  return trimmed ? `${trimmed}\n\n${preset.text}` : preset.text;
}
