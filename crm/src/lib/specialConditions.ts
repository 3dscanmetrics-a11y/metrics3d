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

export const SPECIAL_CONDITION_PRESETS: SpecialConditionPreset[] = [
  {
    id: 'sadc-client-logistics',
    label: 'SADC Client Travel & DGDA Customs',
    shortDesc: 'Client covers flights, hotel/camp, transfers, visas & temporary equipment import',
    text:
      'Client-Provided Cross-Border Logistics & Customs: All return flights (incl. excess baggage for LiDAR equipment cases and tripods), secure single-occupancy accommodation and meals (or USD 55/person/day per diem), airport and daily site transport, official business visa invitation letters and visa fees, mine medicals/inductions, and temporary equipment import/re-export clearance and customs bonds (Admission Temporaire / ATA Carnet) shall be arranged and covered directly by the Client. 3D Scan Metrics will supply equipment serial numbers, pro-forma valuations, and packing lists prior to mobilisation.',
  },
  {
    id: 'plant-lod300-scope',
    label: 'Plant LOD 300 Modelling Scope',
    shortDesc: 'Defines steel, piping >= DN50, cable trays >= 100mm & equipment envelopes',
    text:
      'Industrial / Process Plant LOD 300 Modelling Scope: 3D modelling includes primary and secondary structural steelwork, stairs, platforms, handrails, concrete plinths and retaining walls, conveyors, chutes, tanks, cable trays (>= 100mm), process piping (>= DN50), and major mechanical equipment modelled as accurate outer-geometry and tie-in/nozzle envelopes. Small-bore instrumentation tubing (< DN50), loose flexible cabling, fasteners/bolts, and internal machinery components are excluded unless explicitly itemised.',
  },
  {
    id: 'operational-standby',
    label: 'Operational Plant Standby Terms',
    shortDesc: 'Confirms SIMOPS, induction & customs standby logging and half/full-day billing',
    text:
      'Operational Site Standby Protocol: In addition to Clause 4.5, any site access delay exceeding two (2) hours per shift due to mine/plant SIMOPS lockouts, working-at-heights permits, medicals, inductions, or customs clearance hold-ups shall be logged daily on a signed site timesheet and billed pro-rata (half-day minimum) at the applicable crew standby rate (R 18 000 / USD 1,000 per day for a 2-person crew).',
  },
  {
    id: 'shutdown-vibration',
    label: 'Shutdown / Live Vibration Window',
    shortDesc: 'Recommends maintenance stop for mills/crushers; excludes live vibration re-scans',
    text:
      'Equipment Vibration & Shutdown Access: High-precision terrestrial scanning around active ball mills, crushers, or vibrating screens is recommended during a scheduled maintenance shutdown. Where scanning is instructed during live plant operations, 3D Scan Metrics shall not be liable for vibration-induced point cloud noise, and any subsequent re-scans required shall be billed as additional field time.',
  },
];
