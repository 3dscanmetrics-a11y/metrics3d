import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_PRICING,
  AREA_BUCKETS,
  isHighPrecisionAccuracy,
  progressiveAreaCost,
  calculatePoint,
  calculateEstimateRange,
  loadPricing,
} from '../src/pricing.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test('progressiveAreaCost hits exact marginal bracket checkpoints and effective baseRate', () => {
  const cases = [
    { area: 200, expectedCost: 3600, expectedRate: 18 },
    { area: 1000, expectedCost: 14000, expectedRate: 14 },
    { area: 5000, expectedCost: 44000, expectedRate: 8.8 },
    { area: 5001, expectedCost: 44005.5, expectedRate: 8.8 },
    { area: 10000, expectedCost: 71500, expectedRate: 7.15 },
    { area: 10001, expectedCost: 71504, expectedRate: 7.15 },
    { area: 0, expectedCost: 0, expectedRate: 18 },
  ];

  for (const c of cases) {
    const res = progressiveAreaCost(DEFAULT_PRICING, c.area);
    assert.equal(res.rawAreaCost, c.expectedCost, `rawAreaCost mismatch for area=${c.area}`);
    assert.equal(res.baseRate, c.expectedRate, `baseRate mismatch for area=${c.area}`);
  }
});

test('isHighPrecisionAccuracy detects High Precision, TLS Only, and 2mm labels', () => {
  assert.equal(isHighPrecisionAccuracy('Standard'), false);
  assert.equal(isHighPrecisionAccuracy('Hybrid TLS + SLAM (±5-10mm)'), false);
  assert.equal(isHighPrecisionAccuracy(''), false);
  assert.equal(isHighPrecisionAccuracy(undefined), false);

  assert.equal(isHighPrecisionAccuracy('High Precision'), true);
  assert.equal(isHighPrecisionAccuracy('High (+/- 2mm)'), true);
  assert.equal(isHighPrecisionAccuracy('Terrestrial TLS Only (±2mm)'), true);
  assert.equal(isHighPrecisionAccuracy('tls only'), true);
  assert.equal(isHighPrecisionAccuracy('±2mm survey'), true);
});

test('exact ZAR checkpoints for Hybrid Standard vs Strict TLS High Precision across all 5 scenarios', () => {
  const scenarios = [
    {
      name: '5,000 m² Commercial Raw only',
      input: {
        area: 5000,
        complexity: 'Commercial/Retail/Residential',
        access: 'Standard business hours only',
        deliverables: ['raw'],
      },
      standard: 44300,
      highPrecision: 64100,
    },
    {
      name: '5,000 m² Commercial Raw + CAD',
      input: {
        area: 5000,
        complexity: 'Commercial/Retail/Residential',
        access: 'Standard business hours only',
        deliverables: ['raw', 'cad'],
      },
      standard: 66300,
      highPrecision: 86100,
    },
    {
      name: '5,000 m² Commercial Scan-to-BIM LOD 300 Arch',
      input: {
        area: 5000,
        complexity: 'Commercial/Retail/Residential',
        access: 'Standard business hours only',
        deliverables: ['raw', 'bim'],
        bimLevel: '300',
        systems: ['architectural'],
      },
      standard: 97100,
      highPrecision: 116900,
    },
    {
      name: '1,000 m² Commercial Raw + CAD',
      input: {
        area: 1000,
        complexity: 'Commercial/Retail/Residential',
        access: 'Standard business hours only',
        deliverables: ['raw', 'cad'],
      },
      standard: 22800,
      highPrecision: 29100,
    },
    {
      name: '5,000 m² Industrial Plant Raw only',
      input: {
        area: 5000,
        complexity: 'Industrial Facility / Plant',
        access: 'Standard business hours only',
        deliverables: ['raw'],
      },
      standard: 60800,
      highPrecision: 90500,
    },
  ];

  for (const s of scenarios) {
    const std = calculatePoint(DEFAULT_PRICING, { ...s.input, accuracy: 'Standard' });
    const high = calculatePoint(DEFAULT_PRICING, { ...s.input, accuracy: 'High Precision' });
    assert.equal(std.amount, s.standard, `${s.name} (Standard)`);
    assert.equal(high.amount, s.highPrecision, `${s.name} (High Precision)`);
    assert.equal(std.accuracyMult, 0.75);
    assert.equal(high.accuracyMult, 1.2);
  }
});

test('strict monotonicity across 50 to 20,000 sqm with zero price cliffs at tier boundaries', () => {
  const boundaries = [
    [200, 201],
    [1000, 1001],
    [5000, 5001],
    [10000, 10001],
  ];

  for (const accuracy of ['Standard', 'High Precision']) {
    for (const deliverables of [['raw'], ['raw', 'cad'], ['raw', 'bim']]) {
      let prevArea = 50;
      let prevPrice = calculatePoint(DEFAULT_PRICING, {
        area: prevArea,
        deliverables,
        accuracy,
      }).amount;

      for (let area = 100; area <= 20000; area += 100) {
        const curPrice = calculatePoint(DEFAULT_PRICING, {
          area,
          deliverables,
          accuracy,
        }).amount;
        assert.ok(
          curPrice >= prevPrice,
          `Price dropped from ${prevArea} sqm (${prevPrice}) to ${area} sqm (${curPrice}) [${accuracy}, ${deliverables.join('+')}]`
        );
        prevArea = area;
        prevPrice = curPrice;
      }

      for (const [a, b] of boundaries) {
        const pa = calculatePoint(DEFAULT_PRICING, { area: a, deliverables, accuracy }).amount;
        const pb = calculatePoint(DEFAULT_PRICING, { area: b, deliverables, accuracy }).amount;
        assert.ok(
          pb > pa,
          `Expected strict increase at boundary ${a} (${pa}) -> ${b} (${pb}) [${accuracy}, ${deliverables.join('+')}]`
        );
      }
    }
  }
});

test('decoupling proof: High Precision - Standard delta is identical across Raw, Raw+CAD, and Scan-to-BIM, and flatFee is unscaled', () => {
  const area = 5000;
  const complexity = 'Commercial/Retail/Residential';

  const rawStd = calculatePoint(DEFAULT_PRICING, { area, complexity, deliverables: ['raw'], accuracy: 'Standard' });
  const rawHigh = calculatePoint(DEFAULT_PRICING, { area, complexity, deliverables: ['raw'], accuracy: 'High Precision' });

  const cadStd = calculatePoint(DEFAULT_PRICING, { area, complexity, deliverables: ['raw', 'cad'], accuracy: 'Standard' });
  const cadHigh = calculatePoint(DEFAULT_PRICING, { area, complexity, deliverables: ['raw', 'cad'], accuracy: 'High Precision' });

  const bimStd = calculatePoint(DEFAULT_PRICING, {
    area,
    complexity,
    deliverables: ['raw', 'bim'],
    bimLevel: '300',
    systems: ['architectural', 'mep'],
    accuracy: 'Standard',
  });
  const bimHigh = calculatePoint(DEFAULT_PRICING, {
    area,
    complexity,
    deliverables: ['raw', 'bim'],
    bimLevel: '300',
    systems: ['architectural', 'mep'],
    accuracy: 'High Precision',
  });

  const deltaRaw = rawHigh.amount - rawStd.amount;
  const deltaCad = cadHigh.amount - cadStd.amount;
  const deltaBim = bimHigh.amount - bimStd.amount;

  assert.equal(deltaRaw, 19800);
  assert.equal(deltaCad, deltaRaw);
  assert.equal(deltaBim, deltaRaw);

  // Processing costs are strictly identical between Standard and High Precision
  assert.equal(rawHigh.processingCost, rawStd.processingCost);
  assert.equal(cadHigh.processingCost, cadStd.processingCost);
  assert.equal(bimHigh.processingCost, bimStd.processingCost);

  // Mobilisation flatFee is NEVER scaled by accuracyMult
  const zeroAreaStd = calculatePoint(DEFAULT_PRICING, { area: 0, deliverables: ['raw'], accuracy: 'Standard' });
  const zeroAreaHigh = calculatePoint(DEFAULT_PRICING, { area: 0, deliverables: ['raw'], accuracy: 'High Precision' });
  assert.equal(zeroAreaStd.fieldCost, DEFAULT_PRICING.flat_fee);
  assert.equal(zeroAreaHigh.fieldCost, DEFAULT_PRICING.flat_fee);
});

test('all line items are non-negative and sum(lines) equals fieldCost + processingCost to within < 0.01', () => {
  const testCases = [
    { area: 200, complexity: 'Commercial/Retail/Residential', access: 'Standard business hours only', deliverables: ['raw'], accuracy: 'Standard' },
    { area: 1000, complexity: 'Civil Infrastructure', access: 'After-hours / Weekend work required', deliverables: ['raw', 'cad', 'topo'], accuracy: 'Standard' },
    { area: 5000, complexity: 'Industrial Facility / Plant', access: 'Operational plant/mine site (Simultaneous ops)', deliverables: ['raw', 'cad', 'viewer', 'bim'], bimLevel: '400', systems: ['architectural', 'structural', 'mep'], accuracy: 'High Precision' },
    { area: 12500, complexity: 'Mining (Underground)', access: 'High-security clearance / Escort required', deliverables: ['raw', 'topo'], accuracy: 'Standard' },
    { area: 3500, complexity: 'Commercial/Retail/Residential', access: 'Standard business hours only', deliverables: ['raw', 'cad'], accuracy: 'High Precision', baseRate: 10 },
  ];

  for (const input of testCases) {
    const res = calculatePoint(DEFAULT_PRICING, input);
    assert.ok(res.lines.length >= 3);
    for (const line of res.lines) {
      assert.ok(
        line.amount >= 0,
        `Negative line item "${line.label}": ${line.amount}`
      );
    }
    const sumLines = res.lines.reduce((acc, l) => acc + l.amount, 0);
    const expectedSum = res.fieldCost + res.processingCost;
    assert.ok(
      Math.abs(sumLines - expectedSum) < 0.01,
      `sum(lines)=${sumLines} !== fieldCost+processingCost=${expectedSum}`
    );
  }
});

test('clean executive line items omit internal multipliers, omit R0.00/zero access clutter, and format area with ASCII spaces', () => {
  const stdAccess = calculatePoint(DEFAULT_PRICING, {
    area: 5000,
    complexity: 'Commercial/Retail/Residential',
    access: 'Standard business hours only',
    deliverables: ['raw', 'cad'],
    accuracy: 'Standard',
  });

  // Standard business hours omits Site Access & Safety Allowance -> 3 clean lines
  assert.equal(stdAccess.lines.length, 3);
  assert.equal(
    stdAccess.lines[0].label,
    '3D Field Capture — Hybrid TLS Control + SLAM Infill (±5–10mm) (5 000 m² · Commercial/Retail/Residential)'
  );
  assert.equal(stdAccess.lines[1].label, 'Mobilisation & Survey Control Setup');
  assert.equal(stdAccess.lines[2].label, 'Point Cloud Registration & Deliverables');

  const plantAccess = calculatePoint(DEFAULT_PRICING, {
    area: 12500,
    complexity: 'Industrial Facility / Plant',
    access: 'After-hours / Weekend work required',
    deliverables: ['raw', 'bim'],
    bimLevel: '300',
    systems: ['architectural', 'mep'],
    accuracy: 'High Precision',
  });

  // Non-standard access includes Site Access & Safety Allowance -> 4 clean lines
  assert.equal(plantAccess.lines.length, 4);
  assert.equal(
    plantAccess.lines[0].label,
    '3D Field Capture — Terrestrial TLS Only (±2mm) (12 500 m² · Industrial Facility / Plant)'
  );
  assert.equal(plantAccess.lines[2].label, 'Site Access & Safety Allowance (After-hours / Weekend work required)');
  assert.ok(plantAccess.lines[2].amount > 0);
  assert.equal(plantAccess.lines[3].label, 'Point Cloud Registration & Deliverables (LOD 300)');

  for (const res of [stdAccess, plantAccess]) {
    for (const line of res.lines) {
      assert.ok(line.amount > 0, `Expected strictly positive line item, got ${line.amount} for "${line.label}"`);
      assert.ok(!line.label.includes('×'), `Unexpected multiplier symbol in "${line.label}"`);
      assert.ok(!line.label.includes('Mult:'), `Unexpected Mult: text in "${line.label}"`);
      assert.ok(!line.label.includes('R0.00'), `Unexpected R0.00 in "${line.label}"`);
      assert.ok(!line.label.includes('LOD n/a'), `Unexpected LOD n/a in "${line.label}"`);
      assert.ok(!line.label.includes('\u00A0'), `Unexpected NBSP in "${line.label}"`);
    }
    const sum = res.lines.reduce((acc, l) => acc + l.amount, 0);
    assert.ok(Math.abs(sum - (res.fieldCost + res.processingCost)) < 0.01);
  }

  // Legacy 'viewer' multiplier retained for D1 backwards compatibility
  assert.equal(DEFAULT_PRICING.deliverable_multipliers.viewer, 0.1);
});

test('fieldDays is faster on Standard Hybrid (2d) vs Strict TLS (4d) at 5,000 m², while processDays stays equal (6d with CAD)', () => {
  const baseInput = {
    area: 5000,
    complexity: 'Commercial/Retail/Residential',
    access: 'Standard business hours only',
    deliverables: ['raw', 'cad'],
  };

  const std = calculatePoint(DEFAULT_PRICING, { ...baseInput, accuracy: 'Standard' });
  const high = calculatePoint(DEFAULT_PRICING, { ...baseInput, accuracy: 'High Precision' });

  assert.equal(std.fieldDays, 2);
  assert.equal(high.fieldDays, 4);
  assert.equal(std.processDays, 6);
  assert.equal(high.processDays, 6);
});

test('loadPricing ignores legacy v1 D1 rows and merges valid v2 D1 rows', async () => {
  function mockDbWithConfig(configObj) {
    return {
      prepare() {
        return {
          async first() {
            return configObj === null ? null : { config_json: JSON.stringify(configObj) };
          },
        };
      },
    };
  }

  // Missing row -> DEFAULT_PRICING v2
  const emptyCfg = await loadPricing(mockDbWithConfig(null));
  assert.equal(emptyCfg.pricing_version, 2);
  assert.equal(emptyCfg.accuracy_multipliers.Standard, 0.75);

  // Legacy v1 row (no pricing_version, stale v1 rates) -> ignored, falls back to v2
  const legacyV1Row = {
    area_tiers: [
      { max_area: 200, rate: 18.0 },
      { max_area: 1000, rate: 14.0 },
      { max_area: 5000, rate: 9.5 },
      { max_area: 10000, rate: 6.5 },
      { max_area: null, rate: 4.5 },
    ],
    flat_fee: 9999,
    accuracy_multipliers: { Standard: 1.0, 'High Precision': 1.25 },
  };
  const fromLegacy = await loadPricing(mockDbWithConfig(legacyV1Row));
  assert.equal(fromLegacy.pricing_version, 2);
  assert.equal(fromLegacy.flat_fee, 2500);
  assert.equal(fromLegacy.accuracy_multipliers.Standard, 0.75);
  assert.equal(fromLegacy.area_tiers[1].rate, 13.0);

  // Explicit pricing_version: 1 -> also ignored
  const fromV1Explicit = await loadPricing(mockDbWithConfig({ ...legacyV1Row, pricing_version: 1 }));
  assert.equal(fromV1Explicit.pricing_version, 2);
  assert.equal(fromV1Explicit.flat_fee, 2500);

  // Valid v2 row with custom overrides -> respected and nested maps merged
  const customV2Row = {
    pricing_version: 2,
    flat_fee: 3000,
    accuracy_multipliers: { Standard: 0.8 },
  };
  const fromV2 = await loadPricing(mockDbWithConfig(customV2Row));
  assert.equal(fromV2.pricing_version, 2);
  assert.equal(fromV2.flat_fee, 3000);
  assert.equal(fromV2.accuracy_multipliers.Standard, 0.8);
  assert.equal(fromV2.accuracy_multipliers['High Precision'], 1.2);
  assert.equal(fromV2.capture_sqm_per_day.Standard, 3000);
});

test('0005_hybrid_pricing_v2.sql embeds valid JSON matching DEFAULT_PRICING', () => {
  const migrationPath = path.resolve(__dirname, '../migrations/0005_hybrid_pricing_v2.sql');
  const sql = fs.readFileSync(migrationPath, 'utf8');
  const match = sql.match(/VALUES\s*\(\s*1\s*,\s*'([\s\S]+?)'\s*,\s*datetime\('now'\)\s*\)/i);
  assert.ok(match, 'Expected INSERT OR REPLACE VALUES with JSON string');
  const parsed = JSON.parse(match[1]);
  assert.equal(parsed.pricing_version, DEFAULT_PRICING.pricing_version);
  assert.deepEqual(parsed.area_tiers, DEFAULT_PRICING.area_tiers);
  assert.deepEqual(parsed.site_multipliers, DEFAULT_PRICING.site_multipliers);
  assert.equal(parsed.processing_base, DEFAULT_PRICING.processing_base);
  assert.deepEqual(parsed.deliverable_multipliers, DEFAULT_PRICING.deliverable_multipliers);
  assert.equal(parsed.flat_fee, DEFAULT_PRICING.flat_fee);
  assert.equal(parsed.floor, DEFAULT_PRICING.floor);
  assert.deepEqual(parsed.access_multipliers, DEFAULT_PRICING.access_multipliers);
  assert.deepEqual(parsed.accuracy_multipliers, DEFAULT_PRICING.accuracy_multipliers);
  assert.deepEqual(parsed.capture_sqm_per_day, DEFAULT_PRICING.capture_sqm_per_day);
  assert.deepEqual(parsed.discipline_multipliers, DEFAULT_PRICING.discipline_multipliers);
  for (const [k, v] of Object.entries(DEFAULT_PRICING.lod_multipliers)) {
    assert.equal(parsed.lod_multipliers[k], v);
  }
});

test('calculateEstimateRange with areaUnknown buckets produces low <= mid <= high', () => {
  for (const bucketKey of Object.keys(AREA_BUCKETS).map(Number)) {
    for (const accuracy of ['Standard', 'High Precision']) {
      const range = calculateEstimateRange(DEFAULT_PRICING, {
        area: bucketKey,
        areaUnknown: true,
        areaBucket: bucketKey,
        complexity: 'Commercial/Retail/Residential',
        deliverables: ['raw', 'cad'],
        accuracy,
      });
      assert.ok(
        range.low <= range.mid && range.mid <= range.high,
        `Expected low (${range.low}) <= mid (${range.mid}) <= high (${range.high}) for bucket ${bucketKey} (${accuracy})`
      );
      assert.equal(range.area, AREA_BUCKETS[bucketKey].mid);
      assert.ok(range.breakdown.areaUnknown);
    }
  }

  // Known area uses ±15% clamped at floor
  const smallKnown = calculateEstimateRange(DEFAULT_PRICING, {
    area: 100,
    areaUnknown: false,
    deliverables: ['raw'],
    accuracy: 'Standard',
  });
  assert.ok(smallKnown.low >= DEFAULT_PRICING.floor);
  assert.ok(smallKnown.low <= smallKnown.mid && smallKnown.mid <= smallKnown.high);
});

test('isHighPrecisionAccuracy matches high/TLS-only/2mm without false positives on 12mm or 22mm', () => {
  assert.equal(isHighPrecisionAccuracy('High Precision'), true);
  assert.equal(isHighPrecisionAccuracy('High (+/- 2mm)'), true);
  assert.equal(isHighPrecisionAccuracy('Terrestrial TLS Only (±2mm)'), true);
  assert.equal(isHighPrecisionAccuracy('±2mm'), true);
  assert.equal(isHighPrecisionAccuracy('2 mm tolerance'), true);
  assert.equal(isHighPrecisionAccuracy('Standard'), false);
  assert.equal(isHighPrecisionAccuracy('Standard (± 10mm to 15mm)'), false);
  assert.equal(isHighPrecisionAccuracy('Standard (±12mm)'), false);
  assert.equal(isHighPrecisionAccuracy('22mm coarse'), false);
  assert.equal(isHighPrecisionAccuracy(''), false);
  assert.equal(isHighPrecisionAccuracy(undefined), false);
});
