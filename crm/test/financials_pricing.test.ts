import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PRICING,
  calculateEstimateRange,
  progressiveAreaCost,
} from '../src/lib/pricing';
import {
  formatInvoiceRef,
  getLeadBreakdownItems,
  resolveInvoiceDisplayAmounts,
  resolveLeadPricingInputs,
} from '../src/lib/financials';
import { convertFromZar } from '../src/lib/specialConditions';

describe('pricing: calculateEstimateRange & progressive area tiers', () => {
  it('applies progressive marginal area_tiers accurately across tier boundaries', () => {
    // 200 * 18 = 3600
    assert.equal(progressiveAreaCost(DEFAULT_PRICING, 200).rawAreaCost, 3600);
    // 200 * 18 + 800 * 13 = 3600 + 10400 = 14000
    assert.equal(progressiveAreaCost(DEFAULT_PRICING, 1000).rawAreaCost, 14000);
    // 14000 + 4000 * 7.5 = 44000
    assert.equal(progressiveAreaCost(DEFAULT_PRICING, 5000).rawAreaCost, 44000);
    // 44000 + 5000 * 5.5 + 2000 * 4.0 = 44000 + 27500 + 8000 = 79500
    assert.equal(progressiveAreaCost(DEFAULT_PRICING, 12000).rawAreaCost, 79500);
  });

  it('differentiates Hybrid TLS+SLAM (Standard, 0.75x) vs Strict TLS (High Precision, 1.20x)', () => {
    const standard = calculateEstimateRange(DEFAULT_PRICING, {
      area: 2000,
      complexity: 'Industrial Facility / Plant',
      deliverables: ['raw', 'bim'],
      accuracy: 'Standard',
      bimLevel: '300',
      includeTravel: false,
    });

    const highPrec = calculateEstimateRange(DEFAULT_PRICING, {
      area: 2000,
      complexity: 'Industrial Facility / Plant',
      deliverables: ['raw', 'bim'],
      accuracy: 'High Precision',
      bimLevel: '300',
      includeTravel: false,
    });

    assert.equal(standard.breakdown.accuracyMult, 0.75);
    assert.equal(highPrec.breakdown.accuracyMult, 1.2);
    assert.ok(highPrec.mid > standard.mid);
    assert.ok(standard.breakdown.lines[0].label.includes('Hybrid TLS Control + SLAM Infill'));
    assert.ok(highPrec.breakdown.lines[0].label.includes('Terrestrial TLS Only'));
  });

  it('omits Travel line completely when includeTravel is false', () => {
    const est = calculateEstimateRange(DEFAULT_PRICING, {
      area: 1000,
      deliverables: ['raw'],
      includeTravel: false,
      travelAccommodationCost: 15000,
      distanceKm: 450,
    });

    const travelLines = est.breakdown.lines.filter((l) => l.label.toLowerCase().includes('travel'));
    assert.equal(travelLines.length, 0);
  });

  it('formats zero-cost travel line cleanly in ZAR vs USD (no Local — Gauteng on USD)', () => {
    const estZar = calculateEstimateRange(DEFAULT_PRICING, {
      area: 1000,
      deliverables: ['raw'],
      includeTravel: true,
      travelAccommodationCost: 0,
      currency: 'ZAR',
    });
    const zarTravel = estZar.breakdown.lines.find((l) => l.label.toLowerCase().includes('travel'));
    assert.ok(zarTravel);
    assert.equal(zarTravel.amount, 0);
    assert.equal(zarTravel.label, 'Travel & Accommodation (Local — Gauteng)');

    const estUsd = calculateEstimateRange(DEFAULT_PRICING, {
      area: 1000,
      deliverables: ['raw'],
      includeTravel: true,
      travelAccommodationCost: 0,
      currency: 'USD',
    });
    const usdTravel = estUsd.breakdown.lines.find((l) => l.label.toLowerCase().includes('travel'));
    assert.ok(usdTravel);
    assert.equal(usdTravel.amount, 0);
    assert.equal(usdTravel.label, 'Travel & Accommodation');
    assert.ok(!usdTravel.label.includes('Gauteng'));
  });

  it('includes positive Travel & Accommodation Allowance when includeTravel is true with positive cost', () => {
    const est = calculateEstimateRange(DEFAULT_PRICING, {
      area: 1000,
      deliverables: ['raw'],
      includeTravel: true,
      travelAccommodationCost: 18500,
      currency: 'ZAR',
    });

    const travelLine = est.breakdown.lines.find((l) => l.label.toLowerCase().includes('travel'));
    assert.ok(travelLine);
    assert.equal(travelLine.label, 'Travel & Accommodation Allowance');
    assert.equal(travelLine.amount, 18500);
  });
});

describe('financials: resolveLeadPricingInputs', () => {
  it('parses explicit includeTravel boolean and string flags ("false", "true")', () => {
    const explicitFalseBool = resolveLeadPricingInputs({
      includeTravel: false,
      travelAccommodationCost: 12000,
      distanceKm: 300,
    });
    assert.equal(explicitFalseBool.includeTravel, false);
    assert.equal(explicitFalseBool.travelAccommodationCost, 0);
    assert.equal(explicitFalseBool.distanceKm, 0);

    const explicitFalseStr = resolveLeadPricingInputs({
      payload: JSON.stringify({ includeTravel: 'false', travelCost: 9000 }),
    });
    assert.equal(explicitFalseStr.includeTravel, false);
    assert.equal(explicitFalseStr.travelAccommodationCost, 0);

    const explicitTrueStr = resolveLeadPricingInputs({
      payload: JSON.stringify({ includeTravel: 'true', travelCost: 0 }),
    });
    assert.equal(explicitTrueStr.includeTravel, true);
    assert.equal(explicitTrueStr.travelAccommodationCost, 0);
  });

  it('applies legacy lead fallback when includeTravel is omitted (travelCost > 0 or distanceKm > 0 -> true, else false)', () => {
    const legacyWithCost = resolveLeadPricingInputs({
      payload: JSON.stringify({ travelCost: 4500 }),
    });
    assert.equal(legacyWithCost.includeTravel, true);
    assert.equal(legacyWithCost.travelAccommodationCost, 4500);

    const legacyWithDistance = resolveLeadPricingInputs({
      payload: JSON.stringify({ distanceKm: 120 }),
    });
    assert.equal(legacyWithDistance.includeTravel, true);
    assert.equal(legacyWithDistance.distanceKm, 120);

    const legacyLocalNoTravel = resolveLeadPricingInputs({
      payload: JSON.stringify({ area: 500 }),
    });
    assert.equal(legacyLocalNoTravel.includeTravel, false);
  });

  it('normalizes currency, exchangeRate, and bimLevel/lod fields', () => {
    const resolved = resolveLeadPricingInputs({
      payload: JSON.stringify({
        currency: 'usd',
        exchangeRate: '18.45',
        lod: '400',
        deliverables: ['raw', 'bim'],
      }),
    });

    assert.equal(resolved.currency, 'USD');
    assert.equal(resolved.exchangeRate, 18.45);
    assert.equal(resolved.bimLevel, '400');
    assert.deepEqual(resolved.delivList, ['raw', 'bim']);
  });
});

describe('financials: getLeadBreakdownItems rounding & mode fidelity', () => {
  it('balances calculator-mode line items to exact cent against firm quoteTotal (ZAR and USD)', () => {
    const zarTarget = 87654.32;
    const zarItems = getLeadBreakdownItems({
      area: 1850,
      complexity: 'Industrial Facility / Plant',
      deliverables: ['raw', 'cad', 'bim'],
      bimLevel: '300',
      includeTravel: false,
      quoteTotal: zarTarget,
      currency: 'ZAR',
    });
    const zarSum = Math.round(zarItems.reduce((acc, it) => acc + it.totalZar, 0) * 100) / 100;
    assert.equal(zarSum, zarTarget);

    const usdTargetZar = 605200.01;
    const usdItems = getLeadBreakdownItems({
      area: 4500,
      complexity: 'Mining (Surface)',
      deliverables: ['raw', 'bim', 'viewer'],
      bimLevel: '400',
      includeTravel: false,
      quoteTotal: usdTargetZar,
      currency: 'USD',
      exchangeRate: 17.8,
    });
    const usdSumZar = Math.round(usdItems.reduce((acc, it) => acc + it.totalZar, 0) * 100) / 100;
    assert.equal(usdSumZar, usdTargetZar);
  });

  it('balances custom BoQ line items in ZAR and USD and preserves zero-cost rows cleanly', () => {
    const zarBoq = getLeadBreakdownItems({
      quoteTotal: 45000,
      payload: JSON.stringify({
        mode: 'custom',
        currency: 'ZAR',
        customItems: [
          { description: '3D TLS Laser Scanning', quantity: 2, unitPrice: 15000, total: 30000 },
          { description: 'Revit LOD 300 As-Built', quantity: 1, unitPrice: 15000, total: 15000 },
          { description: 'Site Inductions & Access (By Client)', quantity: 1, unitPrice: 0, total: 0 },
        ],
      }),
    });

    assert.equal(zarBoq.length, 3);
    assert.equal(zarBoq[2].totalZar, 0);
    assert.equal(zarBoq[2].description, 'Site Inductions & Access (By Client)');
    const zarBoqSum = Math.round(zarBoq.reduce((acc, it) => acc + it.totalZar, 0) * 100) / 100;
    assert.equal(zarBoqSum, 45000);

    // USD Custom BoQ with sub-cent ZAR conversion rounding against firm quoteTotal
    const exchangeRate = 17.83;
    const firmZar = Math.round(1000 * exchangeRate * 100) / 100; // 17830.00
    const usdBoq = getLeadBreakdownItems({
      quoteTotal: firmZar,
      currency: 'USD',
      exchangeRate,
      payload: JSON.stringify({
        mode: 'custom',
        currency: 'USD',
        customItemsCurrency: 'USD',
        exchangeRate,
        customItems: [
          { description: 'Field Capture', quantity: 1, unitPrice: 333.33, total: 333.33 },
          { description: 'Point Cloud Registration', quantity: 1, unitPrice: 333.33, total: 333.33 },
          { description: 'LOD 400 Modelling', quantity: 1, unitPrice: 333.34, total: 333.34 },
          { description: 'Flights & Customs (By Client)', quantity: 1, unitPrice: 0, total: 0 },
        ],
      }),
    });

    assert.equal(usdBoq.length, 4);
    assert.equal(usdBoq[3].totalZar, 0);
    const usdBoqSum = Math.round(usdBoq.reduce((acc, it) => acc + it.totalZar, 0) * 100) / 100;
    assert.equal(usdBoqSum, firmZar);
  });
});

describe('financials: resolveInvoiceDisplayAmounts', () => {
  it('resolves ZAR invoice with partial payment accurately', () => {
    const res = resolveInvoiceDisplayAmounts({
      currency: 'ZAR',
      amount: 50000,
      amountPaid: 20000,
      status: 'PARTIAL',
    });

    assert.equal(res.currency, 'ZAR');
    assert.equal(res.totalDisplay, 50000);
    assert.equal(res.paidDisplay, 20000);
    assert.equal(res.balanceDisplay, 30000);
  });

  it('uses explicit amountDisplay for USD invoices when present', () => {
    const res = resolveInvoiceDisplayAmounts({
      currency: 'USD',
      exchangeRate: 17.8,
      amount: 605200,
      amountDisplay: 34000,
      amountPaid: 0,
      status: 'UNPAID',
    });

    assert.equal(res.currency, 'USD');
    assert.equal(res.exchangeRate, 17.8);
    assert.equal(res.totalDisplay, 34000);
    assert.equal(res.paidDisplay, 0);
    assert.equal(res.balanceDisplay, 34000);
  });

  it('falls back to converting ZAR amount when USD invoice has no amountDisplay', () => {
    const res = resolveInvoiceDisplayAmounts({
      currency: 'USD',
      exchangeRate: 18.0,
      amount: 180000,
      amountPaid: 0,
      status: 'UNPAID',
    });

    assert.equal(res.currency, 'USD');
    assert.equal(res.totalDisplay, 10000);
    assert.equal(res.paidDisplay, 0);
    assert.equal(res.balanceDisplay, 10000);
  });

  it('snaps PAID invoices so paidDisplay === totalDisplay and balanceDisplay === 0', () => {
    const paidByStatus = resolveInvoiceDisplayAmounts({
      currency: 'USD',
      exchangeRate: 17.8,
      amount: 605200,
      amountDisplay: 34000,
      amountPaid: 0,
      status: 'PAID',
    });
    assert.equal(paidByStatus.totalDisplay, 34000);
    assert.equal(paidByStatus.paidDisplay, 34000);
    assert.equal(paidByStatus.balanceDisplay, 0);

    // Also snaps when amountPaid >= amount even if status has not flipped yet
    const paidByAmount = resolveInvoiceDisplayAmounts({
      currency: 'USD',
      exchangeRate: 17.83,
      amount: 178300,
      amountDisplay: 10000.01,
      amountPaid: 178300,
      status: 'PARTIAL',
    });
    assert.equal(paidByAmount.paidDisplay, 10000.01);
    assert.equal(paidByAmount.balanceDisplay, 0);
  });

  it('calculates partial USD payment and supports snake_case amount_paid & exchange_rate fallbacks', () => {
    const res = resolveInvoiceDisplayAmounts({
      currency: 'USD',
      exchange_rate: 18.5,
      amount: 185000,
      amountDisplay: 10000,
      amount_paid: 74000,
      status: 'PARTIAL',
    });

    assert.equal(res.currency, 'USD');
    assert.equal(res.exchangeRate, 18.5);
    assert.equal(res.totalDisplay, 10000);
    assert.equal(res.paidDisplay, convertFromZar(74000, 'USD', 18.5));
    assert.equal(res.paidDisplay, 4000);
    assert.equal(res.balanceDisplay, 6000);
  });
});

describe('financials: formatInvoiceRef', () => {
  it('strips existing INV- / INV_ prefixes and never produces INV-INV-', () => {
    assert.equal(formatInvoiceRef('inv-drc-001'), 'INV-DRC-001');
    assert.equal(formatInvoiceRef('INV_USD12345'), 'INV-USD12345');
    assert.equal(formatInvoiceRef('INV-1234567890'), 'INV-12345678');
    assert.equal(formatInvoiceRef('a1b2c3d4-e5f6-7890-abcd-ef1234567890'), 'INV-A1B2C3D4');
    assert.equal(formatInvoiceRef(''), 'INV-00000000');
  });
});
