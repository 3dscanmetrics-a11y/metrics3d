import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PDFParse } from 'pdf-parse';
import {
  generateClientStatementPDF,
  generateQuotePDF,
  generateTaxInvoicePDF,
} from '../src/lib/pdf';
import { getSpecialConditionPresets } from '../src/lib/specialConditions';

async function extractPdfText(buffer: Buffer): Promise<string> {
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    return result.text;
  } finally {
    await parser.destroy();
  }
}

describe('PDF generation smoke tests', () => {
  it('ZAR Quote (Travel OFF, no Section 11) renders clean non-VAT quote without travel or internal multipliers', async () => {
    const buf = await generateQuotePDF({
      id: 'zar-quote-001',
      name: 'Thabo Mokoena',
      company: 'Highveld Logistics (Pty) Ltd',
      email: 'thabo@highveldlogistics.co.za',
      phone: '+27 82 555 0101',
      project: 'Johannesburg Warehouse As-Built',
      area: 1800,
      complexity: 'Industrial Facility / Plant',
      deliverables: ['raw', 'cad', 'bim'],
      accuracy: 'Standard',
      bimLevel: '300',
      includeTravel: false,
      currency: 'ZAR',
      quoteTotal: 65000,
      specialConditions: '',
    });

    assert.ok(Buffer.isBuffer(buf) && buf.length > 1000);
    const text = await extractPdfText(buf);

    assert.ok(text.includes('QUOTATION'), 'Expected QUOTATION heading');
    assert.ok(text.includes('QT-'), 'Expected QT- reference');
    assert.ok(text.includes('Non-VAT Vendor'), 'Expected Non-VAT Vendor notice');
    assert.doesNotMatch(text, /Tax Invoice/i, 'Must never mention Tax Invoice');
    assert.ok(!text.includes('Travel & Accommodation'), 'Travel line must be omitted when includeTravel is false');
    assert.doesNotMatch(text, /11\.\s*PROJECT-SPECIFIC SPECIAL CONDITIONS/i, 'Section 11 must be omitted when empty');
    assert.ok(!text.includes('×1.5'), 'Internal multiplier ×1.5 must never leak into PDF');
    assert.ok(!text.includes('Mult:'), 'Internal Mult: label must never leak into PDF');
    assert.ok(text.includes('R 18 000 per day'), 'ZAR Quote Clause 4.5 must show ZAR standby rate');
    assert.ok(!text.includes('USD 1,000'), 'ZAR Quote Clause 4.5 must not leak USD standby rate');
  });

  it('USD Quote (Section 11 LOD 400 + SADC Logistics + Travel OFF) renders USD banking & Section 11 cleanly', async () => {
    const usdPresets = getSpecialConditionPresets('400', 'USD');
    const sadcPreset = usdPresets.find((p) => p.id === 'sadc-client-logistics')!;
    const lod400Preset = usdPresets.find((p) => p.id === 'lod-modelling-scope')!;
    const specialConditions = `${sadcPreset.text}\n\n${lod400Preset.text}`;

    const buf = await generateQuotePDF({
      id: 'usd-quote-002',
      name: 'Jean-Luc Kabongo',
      company: 'Katanga Copper Operations SARL',
      email: 'jlk@katangacopper.cd',
      project: 'Concentrator Plant Crusher Circuit Scan',
      area: 3200,
      complexity: 'Mining (Surface)',
      deliverables: ['raw', 'bim'],
      accuracy: 'High Precision',
      bimLevel: '400',
      includeTravel: false,
      currency: 'USD',
      exchangeRate: 17.8,
      quoteTotal: 605200,
      firmAmountDisplay: 34000,
      specialConditions,
    });

    assert.ok(Buffer.isBuffer(buf) && buf.length > 1000);
    const text = await extractPdfText(buf);

    assert.ok(text.includes('USD'), 'Expected USD currency markers');
    assert.ok(text.includes('SWIFT / BIC'), 'Expected SWIFT / BIC label');
    assert.ok(text.includes('FIRNZAJJ'), 'Expected FNB SWIFT code FIRNZAJJ');
    assert.ok(text.includes('PROJECT-SPECIFIC SPECIAL CONDITIONS'), 'Expected Section 11 heading');
    assert.ok(text.includes('LOD 400'), 'Expected LOD 400 scope text');
    assert.ok(text.includes('Quoted in USD'), 'Expected Quoted in USD note');
    assert.doesNotMatch(text, /Tax Invoice/i, 'Must never mention Tax Invoice');
    assert.ok(!text.includes('Travel & Accommodation'), 'Travel line must be omitted when includeTravel is false');
    assert.ok(text.includes('USD 1,000 per day'), 'USD Quote Clause 4.5 must show USD standby rate');
    assert.ok(!text.includes('R 18 000'), 'USD Quote Clause 4.5 must not leak ZAR standby rate');
  });

  it('USD Invoice (with By Client zero-cost row) renders INVOICE, USD SWIFT details, and By Client status', async () => {
    const buf = await generateTaxInvoicePDF({
      id: 'INV-USD12345',
      clientCompany: 'Katanga Copper Operations SARL',
      contactName: 'Jean-Luc Kabongo',
      clientEmail: 'jlk@katangacopper.cd',
      clientAddress: 'Kolwezi Industrial Zone, DRC',
      project: 'Concentrator Plant Scan — Milestone 1',
      currency: 'USD',
      exchangeRate: 17.8,
      amount: 605200,
      amountDisplay: 34000,
      amountPaid: 0,
      status: 'UNPAID',
      paymentTerms: '14 Days',
      items: [
        {
          description: '3D Terrestrial Laser Scanning & Point Cloud Registration',
          quantity: 1,
          unitPriceZar: 356000,
          totalZar: 356000,
        },
        {
          description: '3D Plant BIM Modelling (LOD 400)',
          quantity: 1,
          unitPriceZar: 249200,
          totalZar: 249200,
        },
        {
          description: 'Return Flights, Hotel & DGDA Customs Clearance (By Client)',
          quantity: 1,
          unitPriceZar: 0,
          totalZar: 0,
        },
      ],
    });

    assert.ok(Buffer.isBuffer(buf) && buf.length > 1000);
    const text = await extractPdfText(buf);

    assert.ok(text.includes('INVOICE'), 'Expected INVOICE heading');
    assert.doesNotMatch(text, /Tax Invoice/i, 'Must never render Tax Invoice');
    assert.ok(text.includes('USD 34,000.00'), 'Expected USD 34,000.00 total');
    assert.ok(text.includes('FIRNZAJJ'), 'Expected FIRNZAJJ SWIFT code');
    assert.ok(text.includes('By Client'), 'Expected By Client status on zero-cost client-covered row');
    assert.ok(text.includes('Invoiced in USD'), 'Expected Invoiced in USD notice');
  });

  it('All-USD Client Project Statement PDF renders pure USD figures, Statement Currency: USD, and zero ZAR R amounts', async () => {
    const buf = await generateClientStatementPDF(
      {
        id: 'cli-usd-001',
        name: 'Jean-Luc Kabongo',
        company: 'Katanga Copper Operations SARL',
        email: 'jlk@katangacopper.cd',
        address: 'Kolwezi, Lualaba, DRC',
      },
      [
        {
          id: 'inv-usd-001',
          project: 'Phase 1 Crusher Complex',
          currency: 'USD',
          exchangeRate: 17.8,
          amount: 2225000,
          amountDisplay: 125000,
          amountPaid: 1112500,
          status: 'PARTIAL',
          createdAt: '2026-03-01T00:00:00Z',
        },
      ],
      'Phase 1 Crusher Complex'
    );

    assert.ok(Buffer.isBuffer(buf) && buf.length > 1000);
    const text = await extractPdfText(buf);

    assert.ok(text.includes('USD 125,000.00'), 'Expected USD 125,000.00 amount');
    assert.ok(text.includes('Statement Currency: USD'), 'Expected Statement Currency: USD header');
    assert.ok(text.includes('FIRNZAJJ'), 'Expected FIRNZAJJ SWIFT code');
    assert.ok(text.includes('INV-USD-001'), 'Expected normalised INV-USD-001 ref');
    assert.ok(!text.includes('INV-INV-'), 'Must never duplicate INV- prefix on statements');
    assert.ok(!text.includes('VAT No:'), 'Blank VAT No: must be omitted on statements');
    assert.doesNotMatch(text, /\bR[\s\u00a0]+\d/, 'All-USD statement must contain zero R ZAR monetary amounts');
  });

  it('All-ZAR Client Project Statement PDF renders ZAR figures and omits SWIFT FIRNZAJJ', async () => {
    const buf = await generateClientStatementPDF(
      {
        id: 'cli-zar-001',
        name: 'Thabo Mokoena',
        company: 'Highveld Logistics (Pty) Ltd',
        email: 'thabo@highveldlogistics.co.za',
        address: 'Sandton, Johannesburg',
      },
      [
        {
          id: 'inv-zar-001',
          project: 'Sandton Distribution Centre',
          currency: 'ZAR',
          amount: 48500,
          amountPaid: 48500,
          status: 'PAID',
          createdAt: '2026-03-10T00:00:00Z',
        },
      ],
      'Sandton Distribution Centre'
    );

    assert.ok(Buffer.isBuffer(buf) && buf.length > 1000);
    const text = await extractPdfText(buf);

    assert.match(text, /\bR[\s\u00a0]+48[\s\u00a0,]500/, 'Expected ZAR formatted amount');
    assert.ok(!text.includes('FIRNZAJJ'), 'All-ZAR statement must omit international SWIFT code');
  });

  it('Mixed ZAR + USD Client Statement PDF renders native row currencies, ZAR EQ. summaries, and FIRNZAJJ', async () => {
    const buf = await generateClientStatementPDF(
      {
        id: 'cli-mix-001',
        name: 'Elena Ndlovu',
        company: 'Pan-African Mining Holdings',
        email: 'elena@panafricanmining.com',
        address: 'Rosebank, Johannesburg',
      },
      [
        {
          id: 'inv-mix-zar',
          project: 'Gauteng Head Office Scan',
          currency: 'ZAR',
          amount: 42000,
          amountPaid: 42000,
          status: 'PAID',
          createdAt: '2026-02-15T00:00:00Z',
        },
        {
          id: 'inv-mix-usd',
          project: 'Zambia Smelter Expansion',
          currency: 'USD',
          exchangeRate: 18.0,
          amount: 360000,
          amountDisplay: 20000,
          amountPaid: 0,
          status: 'UNPAID',
          createdAt: '2026-03-15T00:00:00Z',
        },
      ]
    );

    assert.ok(Buffer.isBuffer(buf) && buf.length > 1000);
    const text = await extractPdfText(buf);

    assert.ok(text.includes('USD 20,000.00'), 'Expected native USD row amount');
    assert.match(text, /\bR[\s\u00a0]+42[\s\u00a0,]000/, 'Expected native ZAR row amount');
    assert.ok(text.includes('ZAR EQ.'), 'Expected ZAR EQ. consolidated summary labels');
    assert.ok(text.includes('Payable by currency:'), 'Expected per-currency payable breakdown on mixed statement');
    assert.ok(text.includes('FIRNZAJJ'), 'Expected FIRNZAJJ SWIFT details on mixed statement');
    assert.ok(!text.includes('INV-INV-'), 'Must never duplicate INV- prefix on mixed statements');
  });
});
