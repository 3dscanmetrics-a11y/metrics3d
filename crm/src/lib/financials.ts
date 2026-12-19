import { calculateEstimateRange, DEFAULT_PRICING } from './pricing';
import {
  type QuoteCurrency,
  convertFromZar,
  convertToZar,
  normalizeCurrency,
  normalizeExchangeRate,
  parseBooleanFlag,
} from './specialConditions';

export function formatInvoiceRef(id: unknown): string {
  const raw = String(id || '').trim().replace(/^INV[-_]?/i, '');
  const clean = raw || '00000000';
  return `INV-${clean.slice(0, 8).toUpperCase()}`;
}

export interface CalculatorQuoteInput {
  leadId: string;
  clientName: string;
  clientEmail: string;
  project: string;
  areaSqM: number;
  complexity: string;
  deliverables: string[];
  fieldDays: number;
  processDays: number;
  firmAmountZar: number;
  distanceKm?: number;
}

export interface LineItem {
  description: string;
  quantity: number;
  unitPriceZar: number;
  totalZar: number;
}

export interface StructuredInvoice {
  items: LineItem[];
  subtotalZar: number;
  taxZar: number;
  totalZar: number;
}

export interface ResolvedInvoiceDisplayAmounts {
  currency: QuoteCurrency;
  exchangeRate: number;
  totalDisplay: number;
  paidDisplay: number;
  balanceDisplay: number;
}

export interface InvoiceDisplayAmountInput {
  currency?: unknown;
  exchangeRate?: unknown;
  exchange_rate?: unknown;
  amount?: unknown;
  amountPaid?: unknown;
  amount_paid?: unknown;
  amountDisplay?: unknown;
  amount_display?: unknown;
  status?: unknown;
}

/**
 * Single source of truth for resolving an invoice's display-currency totals, paid amount,
 * and remaining balance across UI, server actions, and PDF statements.
 */
export function resolveInvoiceDisplayAmounts(
  inv: InvoiceDisplayAmountInput | null | undefined
): ResolvedInvoiceDisplayAmounts {
  const currency = normalizeCurrency(inv?.currency);
  const exchangeRate = normalizeExchangeRate(inv?.exchangeRate ?? inv?.exchange_rate);
  const totalZar = Math.round(Number(inv?.amount || 0) * 100) / 100;
  const rawPaidZar = Number(inv?.amountPaid ?? inv?.amount_paid ?? 0);
  const isPaidStatus = String(inv?.status || '').toUpperCase() === 'PAID';
  const paidZar = isPaidStatus
    ? totalZar
    : Math.min(totalZar, Math.max(0, Math.round(rawPaidZar * 100) / 100));
  const rawAmountDisplay = Number(inv?.amountDisplay ?? inv?.amount_display ?? 0);
  const totalDisplay =
    currency === 'USD' && rawAmountDisplay > 0
      ? Math.round(rawAmountDisplay * 100) / 100
      : convertFromZar(totalZar, currency, exchangeRate);
  const isPaid = isPaidStatus || (totalZar > 0 && paidZar >= totalZar);
  const paidDisplay = isPaid
    ? totalDisplay
    : Math.min(totalDisplay, convertFromZar(paidZar, currency, exchangeRate));
  const balanceDisplay = Math.max(0, Math.round((totalDisplay - paidDisplay) * 100) / 100);
  return { currency, exchangeRate, totalDisplay, paidDisplay, balanceDisplay };
}

export interface ResolvedLeadPricingInputs {
  payloadObj: Record<string, any>;
  delivList: string[];
  customItems: any[];
  isCustomBoq: boolean;
  area: number;
  areaUnknown: boolean;
  areaBucket: number | undefined;
  complexity: string;
  access: string;
  accuracy: string;
  bimLevel: string;
  systems: string[] | string | undefined;
  includeTravel: boolean;
  travelAccommodationCost: number | undefined;
  distanceKm: number;
  finalPrice: number | undefined;
  currency: QuoteCurrency;
  exchangeRate: number;
  customItemsCurrency: QuoteCurrency;
  firmAmountDisplay: number | undefined;
  specialConditions: string;
}

/**
 * Single source of truth for extracting normalized pricing inputs from any D1-shaped lead
 * or client object. Shared by both Quote PDF generation and Tax Invoice line-item sync.
 */
export function resolveLeadPricingInputs(lead: any): ResolvedLeadPricingInputs {
  let payloadObj: Record<string, any> = {};
  if (typeof lead?.payload === 'string') {
    try {
      const parsed = JSON.parse(lead.payload || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        payloadObj = parsed;
      }
    } catch {}
  } else if (lead?.payload && typeof lead.payload === 'object' && !Array.isArray(lead.payload)) {
    payloadObj = lead.payload;
  }

  let delivList: string[] = [];
  if (Array.isArray(lead?.deliverables)) {
    delivList = lead.deliverables.map(String).filter(Boolean);
  } else if (typeof lead?.deliverables === 'string') {
    try {
      const parsed = JSON.parse(lead.deliverables);
      if (Array.isArray(parsed)) {
        delivList = parsed.map(String).filter(Boolean);
      } else if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        if (Object.keys(payloadObj).length === 0) {
          payloadObj = parsed;
        }
        if (Array.isArray(parsed.deliverables)) {
          delivList = parsed.deliverables.map(String).filter(Boolean);
        }
      }
    } catch {}
  }

  if (delivList.length === 0 && Array.isArray(payloadObj.deliverables)) {
    delivList = payloadObj.deliverables.map(String).filter(Boolean);
  }

  const customItems = Array.isArray(lead?.customItems)
    ? lead.customItems
    : Array.isArray(payloadObj.customItems)
      ? payloadObj.customItems
      : [];

  const isCustomBoq = payloadObj.mode === 'custom' && customItems.length > 0;

  const area = Number(lead?.area || payloadObj.area) || 0;
  const areaUnknown = Boolean(lead?.areaUnknown ?? payloadObj.areaUnknown);
  const areaBucket = Number(lead?.areaBucket || payloadObj.areaBucket || lead?.area || payloadObj.area) || undefined;
  const complexity = String(lead?.complexity || payloadObj.complexity || 'Commercial/Retail/Residential');
  const access = String(lead?.access || payloadObj.access || 'Standard business hours only');
  const accuracy = String(lead?.accuracy || payloadObj.accuracy || 'Standard');
  const bimLevel = String(lead?.bimLevel || payloadObj.bimLevel || payloadObj.lod || '300');
  const systems = lead?.systems ?? payloadObj.systems;

  const explicitTravel =
    lead?.travelAccommodationCost ??
    payloadObj.travelAccommodationCost ??
    lead?.travelCost ??
    payloadObj.travelCost;
  const parsedTravel =
    explicitTravel != null && explicitTravel !== '' && Number.isFinite(Number(explicitTravel))
      ? Math.max(0, Number(explicitTravel))
      : undefined;
  const rawDistanceKm = Number(lead?.distanceKm || payloadObj.distanceKm || 0) || 0;
  const legacyTravelFallback = (parsedTravel ?? 0) > 0 || rawDistanceKm > 0;
  const rawIncludeTravel =
    lead?.includeTravel != null ? lead.includeTravel : payloadObj.includeTravel;
  const includeTravel =
    rawIncludeTravel != null
      ? parseBooleanFlag(rawIncludeTravel, legacyTravelFallback)
      : legacyTravelFallback;

  const travelAccommodationCost = !includeTravel ? 0 : parsedTravel;
  const distanceKm = !includeTravel ? 0 : rawDistanceKm;
  const finalPrice = Number(lead?.quoteTotal) > 0 ? Number(lead.quoteTotal) : undefined;
  const currency = normalizeCurrency(lead?.currency ?? payloadObj.currency);
  const exchangeRate = normalizeExchangeRate(lead?.exchangeRate ?? payloadObj.exchangeRate);
  const customItemsCurrency = normalizeCurrency(
    payloadObj.customItemsCurrency ?? lead?.currency ?? payloadObj.currency
  );
  const rawFirmDisplay = lead?.firmAmountDisplay ?? payloadObj.firmAmountDisplay;
  const firmAmountDisplay =
    rawFirmDisplay != null && Number(rawFirmDisplay) > 0 ? Number(rawFirmDisplay) : undefined;
  const specialConditions = String(lead?.specialConditions ?? payloadObj.specialConditions ?? '').trim();

  return {
    payloadObj,
    delivList,
    customItems,
    isCustomBoq,
    area,
    areaUnknown,
    areaBucket,
    complexity,
    access,
    accuracy,
    bimLevel,
    systems,
    includeTravel,
    travelAccommodationCost,
    distanceKm,
    finalPrice,
    currency,
    exchangeRate,
    customItemsCurrency,
    firmAmountDisplay,
    specialConditions,
  };
}

/**
 * Returns exact 1-to-1 line item breakdown for a Lead/Quotation (supporting both Custom BoQ and Calculator Engine modes).
 * Always returns ZAR amounts because invoice_items and CRM financials are stored in ZAR.
 */
export function getLeadBreakdownItems(lead: any): LineItem[] {
  if (!lead) return [];

  const resolved = resolveLeadPricingInputs(lead);

  if (resolved.isCustomBoq) {
    const items = resolved.customItems.map((item: any) => {
      const qty = item.quantity != null && item.quantity !== '' ? Number(item.quantity) : 1;
      const safeQty = Number.isFinite(qty) ? Math.max(0, qty) : 1;
      const rawUnitPrice = Number(item.unitPrice ?? item.unitPriceZar ?? 0) || 0;
      const explicitTotal = item.total ?? item.totalZar;
      const rawTotal =
        explicitTotal != null && explicitTotal !== '' && Number.isFinite(Number(explicitTotal))
          ? Number(explicitTotal)
          : safeQty * rawUnitPrice;
      const unitPriceZar =
        resolved.customItemsCurrency === 'USD'
          ? convertToZar(rawUnitPrice, 'USD', resolved.exchangeRate)
          : Math.round(rawUnitPrice * 100) / 100;
      const totalZar =
        resolved.customItemsCurrency === 'USD'
          ? convertToZar(rawTotal, 'USD', resolved.exchangeRate)
          : Math.round(rawTotal * 100) / 100;
      return {
        description: String(item.description || 'Custom Scope Item'),
        quantity: safeQty,
        unitPriceZar,
        totalZar,
      };
    });

    // Balance any sub-cent USD -> ZAR conversion rounding against resolved.finalPrice so SUM(invoice_items.total_zar) === invoices.amount
    if (resolved.customItemsCurrency === 'USD' && resolved.finalPrice && resolved.finalPrice > 0) {
      const sumZar = Math.round(items.reduce((acc, it) => acc + it.totalZar, 0) * 100) / 100;
      const diff = Math.round((resolved.finalPrice - sumZar) * 100) / 100;
      if (Math.abs(diff) > 0 && Math.abs(diff) <= 0.1) {
        for (let i = items.length - 1; i >= 0; i--) {
          if (items[i].totalZar > 0) {
            items[i].totalZar = Math.round((items[i].totalZar + diff) * 100) / 100;
            if (items[i].quantity > 0) {
              items[i].unitPriceZar = Math.round((items[i].totalZar / items[i].quantity) * 100) / 100;
            }
            break;
          }
        }
      }
    }

    return items;
  }

  const estRange = calculateEstimateRange(DEFAULT_PRICING, {
    area: resolved.area,
    complexity: resolved.complexity,
    deliverables: resolved.delivList,
    access: resolved.access,
    accuracy: resolved.accuracy,
    bimLevel: resolved.bimLevel,
    systems: resolved.systems,
    areaUnknown: resolved.areaUnknown,
    areaBucket: resolved.areaBucket,
    includeTravel: resolved.includeTravel,
    currency: resolved.currency,
    travelAccommodationCost: resolved.travelAccommodationCost,
    distanceKm: resolved.distanceKm,
    finalPrice: resolved.finalPrice,
  });

  const rawLines = estRange.breakdown.lines;
  const quoteTotal = resolved.finalPrice || estRange.mid;
  const sumRaw = rawLines.reduce((acc, l) => acc + (l.amount || 0), 0);

  let lines = rawLines.map((l) => ({ ...l }));
  if (sumRaw > 0 && Math.abs(quoteTotal - sumRaw) > 0.01) {
    const scale = quoteTotal / sumRaw;
    let runningSum = 0;
    const nonZeroCount = lines.filter((l) => l.amount > 0).length;
    let processedCount = 0;

    lines = lines.map((line) => {
      if (line.amount === 0) return line;
      processedCount++;
      let scaledAmount = Math.round(line.amount * scale * 100) / 100;
      runningSum += scaledAmount;

      if (processedCount === nonZeroCount) {
        const diff = Math.round((quoteTotal - runningSum) * 100) / 100;
        scaledAmount = Math.round((scaledAmount + diff) * 100) / 100;
      }
      return { ...line, amount: scaledAmount };
    });
  }

  return lines.map((line) => ({
    description: line.label,
    quantity: 1,
    unitPriceZar: line.amount,
    totalZar: line.amount,
  }));
}

/**
 * Pipes price calculator metrics into structured line items with 15% VAT (ZAR).
 */
export function generateInvoiceLineItems(q: CalculatorQuoteInput): StructuredInvoice {
  const items: LineItem[] = [
    {
      description: `3D Laser Scanning Site Fieldwork (${q.areaSqM || 0} m², ${q.complexity || 'Standard'} Complexity)`,
      quantity: q.fieldDays || 1,
      unitPriceZar: 12500, // ZAR 12,500 / field day
      totalZar: (q.fieldDays || 1) * 12500,
    },
    {
      description: `Point Cloud Registration, Alignment & Delivery (.E57 / .RCP / .LAS) (${q.processDays || 1} CAD/processing days)`,
      quantity: q.processDays || 1,
      unitPriceZar: 8500, // ZAR 8,500 / processing day
      totalZar: (q.processDays || 1) * 8500,
    },
  ];

  if (q.distanceKm && q.distanceKm > 30) {
    const extraKm = q.distanceKm - 30;
    const travelTotal = Math.round(extraKm * 18.5 * 2);
    items.push({
      description: `Travel & Mobilisation (${extraKm} km beyond 30km Johannesburg radius @ R18.50/km roundtrip)`,
      quantity: 1,
      unitPriceZar: travelTotal,
      totalZar: travelTotal,
    });
  }

  if (Array.isArray(q.deliverables)) {
    q.deliverables.forEach((item) => {
      items.push({
        description: `Deliverable Production: ${item}`,
        quantity: 1,
        unitPriceZar: 4500,
        totalZar: 4500,
      });
    });
  }

  const unscaledSubtotal = items.reduce((sum, i) => sum + i.totalZar, 0);
  const targetTotal = q.firmAmountZar || unscaledSubtotal;

  if (unscaledSubtotal > 0 && Math.abs(targetTotal - unscaledSubtotal) > 0.01) {
    const scale = targetTotal / unscaledSubtotal;
    let runningSum = 0;
    items.forEach((item, idx) => {
      let scaledTotal = Math.round(item.totalZar * scale * 100) / 100;
      runningSum += scaledTotal;
      if (idx === items.length - 1) {
        const diff = Math.round((targetTotal - runningSum) * 100) / 100;
        scaledTotal = Math.round((scaledTotal + diff) * 100) / 100;
      }
      item.totalZar = scaledTotal;
      item.unitPriceZar = Math.round((scaledTotal / (item.quantity || 1)) * 100) / 100;
    });
  }

  const subtotalZar = items.reduce((sum, i) => sum + i.totalZar, 0);
  const taxZar = 0;
  const totalZar = subtotalZar;

  return { items, subtotalZar, taxZar, totalZar };
}
