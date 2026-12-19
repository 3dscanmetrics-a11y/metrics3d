import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_USD_RATE,
  LOD_MODELLING_PRESETS,
  SPECIAL_CONDITION_PRESETS,
  convertFromZar,
  convertToZar,
  countSpecialConditionClauses,
  detectLodClauseStatus,
  detectPresetClauseStatus,
  formatMoney,
  formatMoneyRange,
  formatZeroLineStatus,
  getSpecialConditionPresets,
  normalizeCurrency,
  normalizeExchangeRate,
  normalizeLodLevel,
  parseBooleanFlag,
  syncCurrencyPresetsInText,
  syncLodPresetInText,
  toggleSpecialConditionPresetText,
} from '../src/lib/specialConditions';

describe('specialConditions: currency, flags & formatting helpers', () => {
  it('normalizeCurrency normalizes ZAR/USD and defaults safely to ZAR', () => {
    assert.equal(normalizeCurrency('USD'), 'USD');
    assert.equal(normalizeCurrency(' usd '), 'USD');
    assert.equal(normalizeCurrency('ZAR'), 'ZAR');
    assert.equal(normalizeCurrency('EUR'), 'ZAR');
    assert.equal(normalizeCurrency(undefined), 'ZAR');
    assert.equal(normalizeCurrency(null), 'ZAR');
  });

  it('normalizeExchangeRate validates, rounds to 4 decimals, and falls back to DEFAULT_USD_RATE', () => {
    assert.equal(normalizeExchangeRate(18.25), 18.25);
    assert.equal(normalizeExchangeRate('17.854321'), 17.8543);
    assert.equal(normalizeExchangeRate(0), DEFAULT_USD_RATE);
    assert.equal(normalizeExchangeRate(-5), DEFAULT_USD_RATE);
    assert.equal(normalizeExchangeRate(0.001), DEFAULT_USD_RATE);
    assert.equal(normalizeExchangeRate('not-a-number'), DEFAULT_USD_RATE);
    assert.equal(normalizeExchangeRate(undefined), DEFAULT_USD_RATE);
  });

  it('parseBooleanFlag handles booleans, numeric flags, strings, and fallback', () => {
    assert.equal(parseBooleanFlag(true, false), true);
    assert.equal(parseBooleanFlag(false, true), false);
    assert.equal(parseBooleanFlag(1, false), true);
    assert.equal(parseBooleanFlag(0, true), false);
    assert.equal(parseBooleanFlag('true', false), true);
    assert.equal(parseBooleanFlag('TRUE', false), true);
    assert.equal(parseBooleanFlag('yes', false), true);
    assert.equal(parseBooleanFlag('on', false), true);
    assert.equal(parseBooleanFlag('1', false), true);
    assert.equal(parseBooleanFlag('false', true), false);
    assert.equal(parseBooleanFlag('FALSE', true), false);
    assert.equal(parseBooleanFlag('no', true), false);
    assert.equal(parseBooleanFlag('off', true), false);
    assert.equal(parseBooleanFlag('0', true), false);
    assert.equal(parseBooleanFlag('maybe', true), true);
    assert.equal(parseBooleanFlag(undefined, false), false);
  });

  it('convertFromZar and convertToZar convert accurately to the cent', () => {
    assert.equal(convertFromZar(17800, 'USD', 17.8), 1000);
    assert.equal(convertFromZar(10000, 'USD', 18.5), 540.54);
    assert.equal(convertFromZar(12345.678, 'ZAR', 17.8), 12345.68);

    assert.equal(convertToZar(1000, 'USD', 17.8), 17800);
    assert.equal(convertToZar(540.54, 'USD', 18.5), 9999.99);
    assert.equal(convertToZar(9876.543, 'ZAR', 17.8), 9876.54);
  });

  it('formatMoney and formatMoneyRange render unambiguous USD and ZAR strings', () => {
    assert.equal(formatMoney(34000, 'USD'), 'USD 34,000.00');
    assert.equal(formatMoney(125000.5, 'USD'), 'USD 125,000.50');
    assert.equal(formatMoneyRange(1000, 2500.25, 'USD'), 'USD 1,000.00 – USD 2,500.25');

    const zarFormatted = formatMoney(25000, 'ZAR');
    assert.match(zarFormatted, /^R[\s\u00a0]25[\s\u00a0,]000[.,]00$/);

    const zarRange = formatMoneyRange(10000, 20000, 'ZAR');
    assert.ok(zarRange.includes(' – '));
    assert.match(zarRange, /^R[\s\u00a0]/);
  });

  it('formatZeroLineStatus distinguishes By Client from Included across SA and international descriptions', () => {
    assert.equal(formatZeroLineStatus('Return Flights & Accommodation (By Client)'), 'By Client');
    assert.equal(formatZeroLineStatus('DGDA Customs & Equipment Clearance — Client-Covered'), 'By Client');
    assert.equal(formatZeroLineStatus('Site Transport & Camp Accommodation (client provided)'), 'By Client');
    assert.equal(formatZeroLineStatus('Regional Logistics — Covered by Client'), 'By Client');
    assert.equal(formatZeroLineStatus('Business Visas & Medicals (arranged directly by client)'), 'By Client');
    assert.equal(formatZeroLineStatus('Confined Space Permits (Excluded)'), 'By Client');

    assert.equal(formatZeroLineStatus('Travel & Accommodation (Local — Gauteng)'), 'Included');
    assert.equal(formatZeroLineStatus('Web-Based 3D Point Cloud Viewer'), 'Included');
    assert.equal(formatZeroLineStatus('Control Network QA/QC Report'), 'Included');
  });
});

describe('specialConditions: LOD normalization & presets', () => {
  it('normalizeLodLevel parses 100..400, LOD 400+, and falls back to 300', () => {
    assert.equal(normalizeLodLevel('100'), '100');
    assert.equal(normalizeLodLevel('200'), '200');
    assert.equal(normalizeLodLevel('300'), '300');
    assert.equal(normalizeLodLevel('400'), '400');
    assert.equal(normalizeLodLevel('LOD 400+'), '400');
    assert.equal(normalizeLodLevel('LOD 200 (Approximate)'), '200');
    assert.equal(normalizeLodLevel('350'), '300');
    assert.equal(normalizeLodLevel('invalid'), '300');
    assert.equal(normalizeLodLevel(undefined), '300');
  });

  it('getSpecialConditionPresets adapts Standby & SADC clauses to currency without dual-currency strings', () => {
    const zarPresets = getSpecialConditionPresets('300', 'ZAR');
    const usdPresets = getSpecialConditionPresets('400', 'USD');

    assert.deepEqual(SPECIAL_CONDITION_PRESETS, zarPresets);

    const zarSadc = zarPresets.find((p) => p.id === 'sadc-client-logistics')!;
    const usdSadc = usdPresets.find((p) => p.id === 'sadc-client-logistics')!;
    const zarStandby = zarPresets.find((p) => p.id === 'operational-standby')!;
    const usdStandby = usdPresets.find((p) => p.id === 'operational-standby')!;
    const usdLod = usdPresets.find((p) => p.id === 'lod-modelling-scope')!;

    assert.ok(zarSadc.text.includes('R 1 000/person/day'));
    assert.ok(!zarSadc.text.includes('USD'));

    assert.ok(usdSadc.text.includes('USD 55/person/day'));
    assert.ok(!usdSadc.text.includes('R 1 000'));

    assert.ok(zarStandby.text.includes('R 18 000 per day'));
    assert.ok(!zarStandby.text.includes('USD'));

    assert.ok(usdStandby.text.includes('USD 1,000 per day'));
    assert.ok(!usdStandby.text.includes('R 18 000'));

    // Zero awkward dual-currency strings in any preset
    for (const preset of [...zarPresets, ...usdPresets]) {
      assert.doesNotMatch(preset.text, /R\s*\d[\d\s]*\s*\/\s*USD/i);
    }

    assert.equal(usdLod.text, LOD_MODELLING_PRESETS['400'].text);
  });
});

describe('specialConditions: currency sync, LOD detection/sync & preset toggling', () => {
  it('syncCurrencyPresetsInText swaps unmodified ZAR <-> USD and legacy dual-currency clauses while preserving edits', () => {
    const zarPresets = getSpecialConditionPresets('300', 'ZAR');
    const usdPresets = getSpecialConditionPresets('300', 'USD');
    const zarSadc = zarPresets.find((p) => p.id === 'sadc-client-logistics')!.text;
    const usdSadc = usdPresets.find((p) => p.id === 'sadc-client-logistics')!.text;
    const zarStandby = zarPresets.find((p) => p.id === 'operational-standby')!.text;
    const usdStandby = usdPresets.find((p) => p.id === 'operational-standby')!.text;

    const legacyStandby =
      'Operational Site Standby Protocol: In addition to Clause 4.5, any site access delay exceeding two (2) hours per shift due to mine/plant SIMOPS lockouts, working-at-heights permits, medicals, inductions, or customs clearance hold-ups shall be logged daily on a signed site timesheet and billed pro-rata (half-day minimum) at the applicable crew standby rate (R 18 000 / USD 1,000 per day for a 2-person crew).';

    const combinedZar = `${zarSadc}\n\n${zarStandby}`;
    const syncedToUsd = syncCurrencyPresetsInText(combinedZar, 'USD');
    assert.equal(syncedToUsd, `${usdSadc}\n\n${usdStandby}`);

    const syncedBackToZar = syncCurrencyPresetsInText(syncedToUsd, 'ZAR');
    assert.equal(syncedBackToZar, combinedZar);

    assert.equal(syncCurrencyPresetsInText(legacyStandby, 'USD'), usdStandby);
    assert.equal(syncCurrencyPresetsInText(legacyStandby, 'ZAR'), zarStandby);

    // User-edited standby rate must NOT be clobbered
    const userEdited = zarStandby.replace('R 18 000', 'R 22 500');
    assert.equal(syncCurrencyPresetsInText(userEdited, 'USD'), userEdited);
  });

  it('detectLodClauseStatus classifies exact, other_exact, custom (mid-edit and appended), and none', () => {
    assert.equal(detectLodClauseStatus('', '300'), 'none');
    assert.equal(detectLodClauseStatus('Custom non-LOD special condition.', '300'), 'none');

    assert.equal(detectLodClauseStatus(LOD_MODELLING_PRESETS['300'].text, '300'), 'exact');
    assert.equal(detectLodClauseStatus(LOD_MODELLING_PRESETS['200'].text, '300'), 'other_exact');

    const midEdited = LOD_MODELLING_PRESETS['300'].text.replace('>= DN50', '>= DN40');
    assert.equal(detectLodClauseStatus(midEdited, '300'), 'custom');

    const appended = `${LOD_MODELLING_PRESETS['300'].text} Includes crane rails.`;
    assert.equal(detectLodClauseStatus(appended, '300'), 'custom');
  });

  it('syncLodPresetInText swaps unmodified 100 -> 200 -> 300 -> 400 and never overwrites custom edits', () => {
    const s1 = LOD_MODELLING_PRESETS['100'].text;
    const s2 = syncLodPresetInText(s1, '200');
    assert.equal(s2, LOD_MODELLING_PRESETS['200'].text);

    const s3 = syncLodPresetInText(s2, '300');
    assert.equal(s3, LOD_MODELLING_PRESETS['300'].text);

    const s4 = syncLodPresetInText(s3, '400');
    assert.equal(s4, LOD_MODELLING_PRESETS['400'].text);

    // Custom-edited LOD text stays intact
    const customEdited = `${LOD_MODELLING_PRESETS['300'].text} Additional tie-ins per P&ID Rev C.`;
    assert.equal(syncLodPresetInText(customEdited, '400'), customEdited);
  });

  it('toggleSpecialConditionPresetText handles LF & CRLF middle removal without stray blank lines', () => {
    const presets = getSpecialConditionPresets('300', 'ZAR');
    const [sadc, lod, standby] = presets;

    const lfCombined = `${sadc.text}\n\n${lod.text}\n\n${standby.text}`;
    const lfAfterRemove = toggleSpecialConditionPresetText(lfCombined, lod);
    assert.equal(lfAfterRemove, `${sadc.text}\n\n${standby.text}`);
    assert.doesNotMatch(lfAfterRemove, /\n{3,}/);

    const crlfCombined = `${sadc.text}\r\n\r\n${lod.text}\r\n\r\n${standby.text}`;
    const crlfAfterRemove = toggleSpecialConditionPresetText(crlfCombined, lod);
    assert.equal(crlfAfterRemove, `${sadc.text}\n\n${standby.text}`);
    assert.doesNotMatch(crlfAfterRemove, /(?:\r?\n){3,}/);
  });

  it('toggleSpecialConditionPresetText replaces unmodified OTHER LOD and CUSTOM-EDITED LOD in place without duplicates', () => {
    const lod300 = LOD_MODELLING_PRESETS['300'];
    const lod400 = LOD_MODELLING_PRESETS['400'];
    const standby = getSpecialConditionPresets('400', 'USD').find((p) => p.id === 'operational-standby')!;

    // Replace unmodified OTHER LOD in place
    const withOtherLod = `${standby.text}\n\n${lod300.text}`;
    const replacedOther = toggleSpecialConditionPresetText(withOtherLod, lod400);
    assert.equal(replacedOther, `${standby.text}\n\n${lod400.text}`);
    assert.equal((replacedOther.match(/3D Modelling Scope \(LOD/g) || []).length, 1);

    // Replace CUSTOM-EDITED LOD in place (zero duplicate conflicting LOD clauses)
    const customLod = `${lod300.text} Custom structural exclusions apply.`;
    const withCustomLod = `${standby.text}\n\n${customLod}`;
    const replacedCustom = toggleSpecialConditionPresetText(withCustomLod, lod400);
    assert.equal(replacedCustom, `${standby.text}\n\n${lod400.text}`);
    assert.equal((replacedCustom.match(/3D Modelling Scope \(LOD/g) || []).length, 1);
  });

  it('toggleSpecialConditionPresetText replaces opposite-currency Standby and SADC presets in place', () => {
    const zarPresets = getSpecialConditionPresets('300', 'ZAR');
    const usdPresets = getSpecialConditionPresets('300', 'USD');

    const zarSadc = zarPresets.find((p) => p.id === 'sadc-client-logistics')!;
    const usdSadc = usdPresets.find((p) => p.id === 'sadc-client-logistics')!;
    const zarStandby = zarPresets.find((p) => p.id === 'operational-standby')!;
    const usdStandby = usdPresets.find((p) => p.id === 'operational-standby')!;

    const replacedSadc = toggleSpecialConditionPresetText(zarSadc.text, usdSadc);
    assert.equal(replacedSadc, usdSadc.text);

    const replacedStandby = toggleSpecialConditionPresetText(zarStandby.text, usdStandby);
    assert.equal(replacedStandby, usdStandby.text);
  });

  it('countSpecialConditionClauses counts empty, single, and multi-paragraph LF & CRLF clauses accurately', () => {
    assert.equal(countSpecialConditionClauses(''), 0);
    assert.equal(countSpecialConditionClauses('   \r\n  '), 0);
    assert.equal(countSpecialConditionClauses('Single clause line.'), 1);
    assert.equal(countSpecialConditionClauses('Clause 1.\n\nClause 2.\n\nClause 3.'), 3);
    assert.equal(countSpecialConditionClauses('Clause 1.\r\n\r\nClause 2.\r\n\r\nClause 3.'), 3);
    assert.equal(countSpecialConditionClauses('Line 1\nLine 2\nLine 3'), 3);
  });

  it('detectPresetClauseStatus classifies exact, other_variant, custom, and none across ALL 4 presets', () => {
    const zarPresets = getSpecialConditionPresets('300', 'ZAR');
    const usdPresets = getSpecialConditionPresets('400', 'USD');

    const zarSadc = zarPresets.find((p) => p.id === 'sadc-client-logistics')!;
    const usdSadc = usdPresets.find((p) => p.id === 'sadc-client-logistics')!;
    const lod300 = zarPresets.find((p) => p.id === 'lod-modelling-scope')!;
    const lod400 = usdPresets.find((p) => p.id === 'lod-modelling-scope')!;
    const zarStandby = zarPresets.find((p) => p.id === 'operational-standby')!;
    const usdStandby = usdPresets.find((p) => p.id === 'operational-standby')!;
    const shutdown = zarPresets.find((p) => p.id === 'shutdown-vibration')!;

    const legacyStandby =
      'Operational Site Standby Protocol: In addition to Clause 4.5, any site access delay exceeding two (2) hours per shift due to mine/plant SIMOPS lockouts, working-at-heights permits, medicals, inductions, or customs clearance hold-ups shall be logged daily on a signed site timesheet and billed pro-rata (half-day minimum) at the applicable crew standby rate (R 18 000 / USD 1,000 per day for a 2-person crew).';

    // None
    for (const preset of zarPresets) {
      assert.equal(detectPresetClauseStatus('', preset), 'none');
      assert.equal(detectPresetClauseStatus('Unrelated custom site clause.', preset), 'none');
    }

    // Exact
    assert.equal(detectPresetClauseStatus(usdSadc.text, usdSadc), 'exact');
    assert.equal(detectPresetClauseStatus(lod300.text, lod300), 'exact');
    assert.equal(detectPresetClauseStatus(usdStandby.text, usdStandby), 'exact');
    assert.equal(detectPresetClauseStatus(shutdown.text, shutdown), 'exact');

    // Other variants (opposite currency, legacy dual-currency, other LOD)
    assert.equal(detectPresetClauseStatus(zarSadc.text, usdSadc), 'other_variant');
    assert.equal(detectPresetClauseStatus(usdSadc.text, zarSadc), 'other_variant');
    assert.equal(detectPresetClauseStatus(lod300.text, lod400), 'other_variant');
    assert.equal(detectPresetClauseStatus(zarStandby.text, usdStandby), 'other_variant');
    assert.equal(detectPresetClauseStatus(legacyStandby, usdStandby), 'other_variant');
    assert.equal(detectPresetClauseStatus(legacyStandby, zarStandby), 'other_variant');

    // Customised variants for ALL 4 presets
    const customStandby = usdStandby.text.replace('USD 1,000', 'USD 1,250');
    const customSadc = usdSadc.text.replace('USD 55', 'USD 75');
    const customShutdown = shutdown.text.replace('ball mills', 'SAG mills and ball mills');
    const customLodBullet = `${lod300.text}\n- Extra bullet`;

    assert.equal(detectPresetClauseStatus(customStandby, usdStandby), 'custom');
    assert.equal(detectPresetClauseStatus(customSadc, usdSadc), 'custom');
    assert.equal(detectPresetClauseStatus(customShutdown, shutdown), 'custom');
    assert.equal(detectPresetClauseStatus(customLodBullet, lod300), 'custom');
    assert.equal(detectPresetClauseStatus(customLodBullet, lod400), 'custom');
    assert.equal(detectLodClauseStatus(customLodBullet, '300'), 'custom');
    assert.equal(detectLodClauseStatus(customLodBullet, '400'), 'custom');

    // Multi-paragraph document with mixed exact & custom statuses
    const combined = `${customSadc}\n\n${lod300.text}\n- Extra bullet\n\n${usdStandby.text}\n\n${customShutdown}`;
    assert.equal(detectPresetClauseStatus(combined, usdSadc), 'custom');
    assert.equal(detectPresetClauseStatus(combined, lod300), 'custom');
    assert.equal(detectPresetClauseStatus(combined, usdStandby), 'exact');
    assert.equal(detectPresetClauseStatus(combined, shutdown), 'custom');
  });

  it('protects customised clauses across ALL 4 presets on sync and replaces cleanly in place on toggle without duplicates or orphan bullets', () => {
    const usdPresets = getSpecialConditionPresets('300', 'USD');
    const usdSadc = usdPresets.find((p) => p.id === 'sadc-client-logistics')!;
    const lod300 = usdPresets.find((p) => p.id === 'lod-modelling-scope')!;
    const lod400 = LOD_MODELLING_PRESETS['400'];
    const usdStandby = usdPresets.find((p) => p.id === 'operational-standby')!;
    const shutdown = usdPresets.find((p) => p.id === 'shutdown-vibration')!;

    const customStandby = usdStandby.text.replace('USD 1,000', 'USD 1,250');
    const customSadc = usdSadc.text.replace('USD 55', 'USD 75');
    const customShutdown = `${shutdown.text}\n- Night-shift window only`;
    const customLodBullet = `${lod300.text}\n- Extra bullet`;
    const customStandbyBullet = `${usdStandby.text}\n- Excludes weather delays`;

    // 1. syncCurrencyPresetsInText & syncLodPresetInText preserve all customised paragraphs untouched
    const customBundle = `${customSadc}\n\n${customLodBullet}\n\n${customStandby}\n\n${customShutdown}`;
    assert.equal(syncCurrencyPresetsInText(customBundle, 'ZAR'), customBundle);
    assert.equal(syncLodPresetInText(customBundle, '400'), customBundle);
    assert.equal(syncCurrencyPresetsInText(customStandbyBullet, 'ZAR'), customStandbyBullet);

    // 2. toggleSpecialConditionPresetText replaces customised Standby in place (zero duplicates)
    const replacedStandby = toggleSpecialConditionPresetText(
      `${usdSadc.text}\n\n${customStandby}\n\n${shutdown.text}`,
      usdStandby
    );
    assert.equal(replacedStandby, `${usdSadc.text}\n\n${usdStandby.text}\n\n${shutdown.text}`);
    assert.equal((replacedStandby.match(/Operational Site Standby Protocol:/g) || []).length, 1);

    // 3. toggleSpecialConditionPresetText replaces customised SADC Logistics in place (zero duplicates)
    const replacedSadc = toggleSpecialConditionPresetText(
      `${customSadc}\n\n${usdStandby.text}`,
      usdSadc
    );
    assert.equal(replacedSadc, `${usdSadc.text}\n\n${usdStandby.text}`);
    assert.equal((replacedSadc.match(/Client-Provided Cross-Border Logistics & Customs:/g) || []).length, 1);

    // 4. toggleSpecialConditionPresetText replaces customised Shutdown (with bullet) in place (zero orphans)
    const replacedShutdown = toggleSpecialConditionPresetText(
      `${usdSadc.text}\n\n${customShutdown}`,
      shutdown
    );
    assert.equal(replacedShutdown, `${usdSadc.text}\n\n${shutdown.text}`);
    assert.ok(!replacedShutdown.includes('- Night-shift window only'));
    assert.equal((replacedShutdown.match(/Equipment Vibration & Shutdown Access:/g) || []).length, 1);

    // 5. toggleSpecialConditionPresetText replaces multi-line LOD + single-newline bullet cleanly (zero orphans)
    const withLodBullet = `${usdStandby.text}\n\n${customLodBullet}\n\n${shutdown.text}`;
    const resetLod300 = toggleSpecialConditionPresetText(withLodBullet, lod300);
    assert.equal(resetLod300, `${usdStandby.text}\n\n${lod300.text}\n\n${shutdown.text}`);
    assert.ok(!resetLod300.includes('- Extra bullet'));
    assert.equal((resetLod300.match(/3D Modelling Scope \(LOD/g) || []).length, 1);

    const resetLod400 = toggleSpecialConditionPresetText(withLodBullet, lod400);
    assert.equal(resetLod400, `${usdStandby.text}\n\n${lod400.text}\n\n${shutdown.text}`);
    assert.ok(!resetLod400.includes('- Extra bullet'));
    assert.equal((resetLod400.match(/3D Modelling Scope \(LOD/g) || []).length, 1);

    // 6. CRLF single-newline bullet inside a paragraph is also handled cleanly
    const crlfLodBullet = `${usdStandby.text}\r\n\r\n${lod300.text}\r\n- Extra bullet`;
    assert.equal(detectPresetClauseStatus(crlfLodBullet, lod300), 'custom');
    assert.equal(syncLodPresetInText(crlfLodBullet, '400'), crlfLodBullet);
    const resetCrlfLod = toggleSpecialConditionPresetText(crlfLodBullet, lod300);
    assert.equal(resetCrlfLod, `${usdStandby.text}\n\n${lod300.text}`);
    assert.ok(!resetCrlfLod.includes('- Extra bullet'));
  });
});
