'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  CheckCircle,
  XCircle,
  FileText,
  Send,
  RotateCcw,
  User,
  Calculator,
  ListPlus,
  Plus,
  Trash2,
  Save,
  Globe,
  ScrollText,
  Check,
  X,
  Truck,
} from 'lucide-react';
import { AREA_BUCKETS, calculateEstimateRange, DEFAULT_PRICING, isHighPrecisionAccuracy } from '@/lib/pricing';
import {
  type QuoteCurrency,
  type SpecialConditionPreset,
  FNB_SWIFT_CODE,
  normalizeCurrency,
  normalizeExchangeRate,
  normalizeLodLevel,
  parseBooleanFlag,
  convertFromZar,
  convertToZar,
  formatMoney,
  formatMoneyRange,
  formatZeroLineStatus,
  getSpecialConditionPresets,
  syncLodPresetInText,
  toggleSpecialConditionPresetText,
} from '@/lib/specialConditions';
import { rejectLead, saveLeadQuote } from '../app/actions';
import SendEmailModal from './SendEmailModal';

const COMPLEXITY = [
  'Commercial/Retail/Residential',
  'Civil Infrastructure',
  'Industrial Facility / Plant',
  'Mining (Surface)',
  'Mining (Underground)',
];

const ACCESS = [
  'Standard business hours only',
  'After-hours / Weekend work required',
  'High-security clearance / Escort required',
  'Operational plant/mine site (Simultaneous ops)',
];

const ACCURACY = [
  { value: 'Standard', label: 'Standard — Hybrid TLS + SLAM (±5–10mm) · 0.75x Field' },
  { value: 'High Precision', label: 'High Precision — Strict TLS Only (±2mm) · 1.20x Field' },
];
const LOD = ['100', '200', '300', '400'];
const DELIVS = [
  { id: 'raw', label: 'Raw Point Cloud' },
  { id: 'cad', label: '2D CAD' },
  { id: 'topo', label: 'Topo / Mesh' },
  { id: 'bim', label: '3D BIM' },
];
const SYSTEMS = [
  { id: 'architectural', label: 'Architectural (Base)' },
  { id: 'structural', label: 'Structural (+25%)' },
  { id: 'mep', label: 'MEP (+45%)' },
  { id: 'site', label: 'Site / Civil (+15%)' },
];

type LeadProps = {
  id: string;
  email: string;
  name: string;
  company: string;
  project: string;
  area: number;
  complexity: string;
  deliverables: string;
  quoteTotal: number;
  estimateFormatted?: string;
  estimateLow?: number;
  estimateHigh?: number;
  payload?: Record<string, unknown>;
};

type CustomBoqItem = {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
};

function normalizeDeliverableKey(d: string): string {
  const l = String(d || '').toLowerCase().trim();
  if (l === 'raw' || l.includes('raw') || l.includes('cloud')) return 'raw';
  if (l === 'viewer' || l.includes('viewer') || l.includes('truview')) return 'viewer';
  if (l === 'cad' || l.includes('cad') || l.includes('2d') || l.includes('drawing') || l.includes('floor plan')) return 'cad';
  if (l === 'topo' || l.includes('topo') || l.includes('mesh') || l.includes('survey')) return 'topo';
  if (l === 'bim' || l.includes('bim') || l.includes('rvt') || l.includes('revit') || l.includes('3d model')) return 'bim';
  return l;
}

function parseDelivs(raw: unknown): string[] {
  let list: string[] = [];
  if (Array.isArray(raw)) {
    list = raw.map(String);
  } else if (typeof raw === 'string') {
    try {
      const v = JSON.parse(raw || '[]');
      list = Array.isArray(v) ? v.map(String) : [];
    } catch {
      list = raw ? [raw] : [];
    }
  }
  return Array.from(new Set(list.map(normalizeDeliverableKey)));
}

function normalizeComplexity(c: string): string {
  if (!c) return COMPLEXITY[0];
  if (c.toLowerCase().includes('civil')) return 'Civil Infrastructure';
  if (c.toLowerCase().includes('industrial') || c.toLowerCase().includes('plant')) return 'Industrial Facility / Plant';
  if (c.toLowerCase().includes('mining') && c.toLowerCase().includes('underground')) return 'Mining (Underground)';
  if (c.toLowerCase().includes('mining')) return 'Mining (Surface)';
  return 'Commercial/Retail/Residential';
}

function normalizeAccess(a: string): string {
  if (!a) return ACCESS[0];
  const lower = a.toLowerCase();
  if (lower.includes('after-hours') || lower.includes('weekend')) return ACCESS[1];
  if (lower.includes('security') || lower.includes('escort')) return ACCESS[2];
  if (lower.includes('operational') || lower.includes('plant') || lower.includes('mine')) return ACCESS[3];
  return ACCESS[0];
}

function normalizeAccuracy(a: unknown): string {
  return isHighPrecisionAccuracy(String(a || '')) ? 'High Precision' : 'Standard';
}

function parseSystems(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    const arr = raw.map((s) => String(s).toLowerCase().trim()).filter(Boolean);
    return arr.length > 0 ? arr : ['architectural'];
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((s) => String(s).toLowerCase().trim());
      }
    } catch {
      return [raw.toLowerCase().trim()];
    }
  }
  return ['architectural'];
}

export default function QuoteEditor({ lead, onSaveSuccess }: { lead: LeadProps; onSaveSuccess?: () => void }) {
  const router = useRouter();
  const payload = lead.payload || {};
  const initialCurrency = normalizeCurrency(payload.currency);
  const initialRate = normalizeExchangeRate(payload.exchangeRate);

  const [mode, setMode] = useState<'calculator' | 'custom'>((payload.mode as 'calculator' | 'custom') || 'calculator');
  const [currency, setCurrency] = useState<QuoteCurrency>(initialCurrency);
  const [exchangeRate, setExchangeRate] = useState<number>(initialRate);
  const [exchangeRateInput, setExchangeRateInput] = useState<string>(initialRate.toFixed(2));
  const [specialConditions, setSpecialConditions] = useState<string>(String(payload.specialConditions || ''));

  const [name, setName] = useState(lead.name || '');
  const [email, setEmail] = useState(lead.email || '');
  const [company, setCompany] = useState(lead.company || '');
  const [phone, setPhone] = useState(String(payload.phone || ''));
  const initialTravelZar = Number(payload.travelAccommodationCost) || Number(payload.travelCost) || 0;
  const legacyTravelFallback = initialTravelZar > 0 || Number(payload.distanceKm || 0) > 0;
  const [includeTravel, setIncludeTravel] = useState<boolean>(() =>
    payload.includeTravel != null
      ? parseBooleanFlag(payload.includeTravel, legacyTravelFallback)
      : legacyTravelFallback
  );
  const [travelAccommodationCost, setTravelAccommodationCost] = useState<number>(initialTravelZar);

  // Custom BoQ Line Items (expressed in active display currency)
  const [customItems, setCustomItems] = useState<CustomBoqItem[]>(() => {
    if (Array.isArray(payload.customItems) && payload.customItems.length > 0) {
      const savedItemsCurrency = normalizeCurrency(payload.customItemsCurrency || payload.currency);
      const rawItems = payload.customItems as CustomBoqItem[];
      if (savedItemsCurrency === initialCurrency) {
        return rawItems;
      }
      return rawItems.map((item) => {
        const qty = Number(item.quantity) || 0;
        const unitInZar =
          savedItemsCurrency === 'USD'
            ? convertToZar(item.unitPrice, 'USD', initialRate)
            : Number(item.unitPrice) || 0;
        const nextUnit =
          initialCurrency === 'USD'
            ? convertFromZar(unitInZar, 'USD', initialRate)
            : Math.round(unitInZar * 100) / 100;
        return {
          ...item,
          unitPrice: nextUnit,
          total: Math.round(qty * nextUnit * 100) / 100,
        };
      });
    }
    const seededPrice = convertFromZar(Number(lead.quoteTotal || 15000), initialCurrency, initialRate);
    return [
      {
        id: '1',
        description: `3D Laser Scanning & Fieldwork Surveying: ${lead.project || 'Site Scan'}`,
        quantity: 1,
        unitPrice: seededPrice,
        total: seededPrice,
      },
    ];
  });

  const [area, setArea] = useState(Number(lead.area) || 0);
  const [areaUnknown, setAreaUnknown] = useState<boolean>(Boolean(payload.areaUnknown));
  const [areaBucket, setAreaBucket] = useState<number>(
    Number(payload.areaBucket) || (AREA_BUCKETS[Number(lead.area)] ? Number(lead.area) : 5000)
  );
  const [complexity, setComplexity] = useState(normalizeComplexity(lead.complexity));
  const [access, setAccess] = useState(normalizeAccess(String(payload.access || ACCESS[0])));
  const [accuracy, setAccuracy] = useState(normalizeAccuracy(payload.accuracy));
  const [bimLevel, setBimLevel] = useState<string>(normalizeLodLevel(payload.bimLevel || payload.lod));
  const [systems, setSystems] = useState<string[]>(parseSystems(payload.systems));

  const parsedDelivs = useMemo(() => {
    const fromLead = parseDelivs(lead.deliverables);
    if (fromLead.length > 0) return fromLead;
    const fromPayload = parseDelivs(payload.deliverables);
    if (fromPayload.length > 0) return fromPayload;
    return ['raw'];
  }, [lead.deliverables, payload.deliverables]);

  const [deliverables, setDeliverables] = useState<string[]>(parsedDelivs);

  const [isManualFirmAmount, setIsManualFirmAmount] = useState<boolean>(
    Boolean(payload.isManualFirmAmount)
  );
  const [manualFirmAmountDisplay, setManualFirmAmountDisplay] = useState<number | null>(() => {
    if (!payload.isManualFirmAmount) return null;
    const savedDisplay = Number(payload.firmAmountDisplay);
    if (Number.isFinite(savedDisplay) && savedDisplay > 0) {
      return savedDisplay;
    }
    return convertFromZar(Number(payload.firmAmount || lead.quoteTotal), initialCurrency, initialRate);
  });

  const [pending, setPending] = useState<'save' | 'pdf' | 'send' | 'reject' | null>(null);
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const range = useMemo(
    () =>
      calculateEstimateRange(DEFAULT_PRICING, {
        area: areaUnknown ? areaBucket : area,
        complexity,
        deliverables,
        access,
        accuracy,
        bimLevel,
        systems,
        areaUnknown,
        areaBucket: areaUnknown ? areaBucket : undefined,
        includeTravel,
        currency,
        travelAccommodationCost: includeTravel ? travelAccommodationCost : 0,
      }),
    [area, areaUnknown, areaBucket, complexity, deliverables, access, accuracy, bimLevel, systems, includeTravel, currency, travelAccommodationCost]
  );

  const safeRate = normalizeExchangeRate(exchangeRate);
  const travelDisplay = convertFromZar(travelAccommodationCost, currency, safeRate);
  const rangeLowDisplay = convertFromZar(range.low, currency, safeRate);
  const rangeHighDisplay = convertFromZar(range.high, currency, safeRate);
  const rangeMidDisplay = convertFromZar(range.mid, currency, safeRate);

  // Dynamic calculation of effective firm amount in active display currency & ZAR accounting base:
  // Automatically tracks range.mid unless user manually inputs a custom figure
  const effectiveCalculatorDisplay =
    isManualFirmAmount && manualFirmAmountDisplay !== null ? manualFirmAmountDisplay : rangeMidDisplay;

  const effectiveCalculatorZar =
    isManualFirmAmount && manualFirmAmountDisplay !== null
      ? convertToZar(manualFirmAmountDisplay, currency, safeRate)
      : range.mid;

  const customTotalDisplay = useMemo(
    () => Math.round(customItems.reduce((acc, item) => acc + (Number(item.total) || 0), 0) * 100) / 100,
    [customItems]
  );

  const customTotalZar = convertToZar(customTotalDisplay, currency, safeRate);

  const effectiveTotalDisplay = mode === 'custom' ? customTotalDisplay : effectiveCalculatorDisplay;
  const effectiveTotalZar = mode === 'custom' ? customTotalZar : effectiveCalculatorZar;

  function handleCurrencyChange(nextCurrency: QuoteCurrency) {
    if (nextCurrency === currency) return;
    const rate = normalizeExchangeRate(exchangeRate);

    setCustomItems((prev) =>
      prev.map((item) => {
        const qty = Number(item.quantity) || 0;
        const unitInZar = currency === 'USD' ? convertToZar(item.unitPrice, 'USD', rate) : Number(item.unitPrice) || 0;
        const nextUnitPrice =
          nextCurrency === 'USD' ? convertFromZar(unitInZar, 'USD', rate) : Math.round(unitInZar * 100) / 100;
        return {
          ...item,
          unitPrice: nextUnitPrice,
          total: Math.round(qty * nextUnitPrice * 100) / 100,
        };
      })
    );

    if (isManualFirmAmount && manualFirmAmountDisplay !== null) {
      const firmInZar =
        currency === 'USD' ? convertToZar(manualFirmAmountDisplay, 'USD', rate) : manualFirmAmountDisplay;
      const nextFirmDisplay =
        nextCurrency === 'USD' ? convertFromZar(firmInZar, 'USD', rate) : Math.round(firmInZar * 100) / 100;
      setManualFirmAmountDisplay(nextFirmDisplay);
    }

    setCurrency(nextCurrency);
  }

  const activePresets = useMemo(() => getSpecialConditionPresets(bimLevel), [bimLevel]);

  function handleBimLevelChange(nextLod: string) {
    const normalized = normalizeLodLevel(nextLod);
    setBimLevel(normalized);
    setSpecialConditions((prev) => syncLodPresetInText(prev, normalized));
  }

  function toggleSpecialConditionPreset(preset: SpecialConditionPreset) {
    setSpecialConditions((prev) => toggleSpecialConditionPresetText(prev, preset));
  }

  function addCustomItem() {
    setCustomItems((prev) => [
      ...prev,
      { id: String(Date.now()), description: '', quantity: 1, unitPrice: 0, total: 0 },
    ]);
  }

  function updateCustomItem(id: string, field: keyof CustomBoqItem, value: any) {
    setCustomItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const updated = { ...item, [field]: value };
        if (field === 'quantity' || field === 'unitPrice') {
          const qty = Number(field === 'quantity' ? value : updated.quantity) || 0;
          const price = Number(field === 'unitPrice' ? value : updated.unitPrice) || 0;
          updated.total = Math.round(qty * price * 100) / 100;
        }
        return updated;
      })
    );
  }

  function removeCustomItem(id: string) {
    setCustomItems((prev) => prev.filter((item) => item.id !== id));
  }

  // Scaled line items converted to active display currency with exact rounding balance matching PDF 1-to-1
  const itemizedLines = useMemo(() => {
    const rawLines = range.breakdown.lines;
    const targetDisplay = effectiveCalculatorDisplay;
    const sumRaw = rawLines.reduce((acc, l) => acc + (l.amount || 0), 0);

    if (sumRaw <= 0) {
      return rawLines.map((line) => ({
        ...line,
        amount: convertFromZar(line.amount, currency, safeRate),
      }));
    }

    const scale = targetDisplay / sumRaw;
    let runningSum = 0;
    const nonZeroCount = rawLines.filter((l) => l.amount > 0).length;
    let processedCount = 0;

    return rawLines.map((line) => {
      if (line.amount === 0) return { ...line, amount: 0 };
      processedCount++;
      let scaledAmount = Math.round(line.amount * scale * 100) / 100;
      runningSum = Math.round((runningSum + scaledAmount) * 100) / 100;
      if (processedCount === nonZeroCount) {
        const diff = Math.round((targetDisplay - runningSum) * 100) / 100;
        scaledAmount = Math.round((scaledAmount + diff) * 100) / 100;
      }
      return { ...line, amount: scaledAmount };
    });
  }, [range, effectiveCalculatorDisplay, currency, safeRate]);

  const isCustomPrice = mode === 'calculator' && isManualFirmAmount;

  function toggleDeliv(id: string) {
    setDeliverables((prev) => (prev.includes(id) ? prev.filter((d) => d !== id) : [...prev, id]));
  }

  function toggleSystem(id: string) {
    setSystems((prev) => (prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]));
  }

  function appendForm(fd: FormData) {
    fd.set('id', lead.id);
    fd.set('mode', mode);
    fd.set('currency', currency);
    fd.set('exchangeRate', String(normalizeExchangeRate(exchangeRate)));
    fd.set('customItemsCurrency', currency);
    fd.set('customItems', JSON.stringify(mode === 'custom' ? customItems : []));
    fd.set('name', name);
    fd.set('email', email);
    fd.set('company', company);
    fd.set('phone', phone);
    fd.set('includeTravel', String(includeTravel));
    fd.set('travelAccommodationCost', String(includeTravel ? travelAccommodationCost : 0));
    fd.set('travelCost', String(includeTravel ? travelAccommodationCost : 0));
    fd.set('area', String(areaUnknown ? areaBucket : area));
    fd.set('areaUnknown', String(areaUnknown));
    fd.set('areaBucket', String(areaBucket));
    fd.set('complexity', complexity);
    fd.set('access', access);
    fd.set('accuracy', accuracy);
    fd.set('bimLevel', bimLevel);
    fd.set('systems', JSON.stringify(systems));
    fd.set('deliverables', JSON.stringify(deliverables));
    fd.set('isManualFirmAmount', String(isManualFirmAmount));
    fd.set('firmAmount', String(effectiveTotalZar));
    fd.set('firmAmountDisplay', String(effectiveTotalDisplay));
    fd.set('specialConditions', specialConditions);
  }

  async function handleReviewPdf() {
    setPending('pdf');
    setError(null);
    setMessage(null);
    try {
      const fd = new FormData();
      appendForm(fd);
      await saveLeadQuote(fd);
      window.open(`/api/quotes/${lead.id}/pdf?t=${Date.now()}`, '_blank');
      setMessage('Opening PDF quote preview in a new tab for review...');
    } catch (err: any) {
      setError(err.message || 'Failed to prepare PDF preview');
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="space-y-4">
      {message && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs font-semibold text-emerald-800 flex items-center space-x-2">
          <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs font-semibold text-rose-800 flex items-center space-x-2">
          <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* EDITABLE CLIENT CONTACT INFO BLOCK & MODE TOGGLE */}
      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <h5 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center space-x-1.5">
            <User className="w-3.5 h-3.5 text-orange-600" />
            <span>Edit Client Contact Profile</span>
          </h5>

          {/* QUOTATION MODE & CURRENCY SWITCHER TOGGLES */}
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <div className="flex items-center p-1 bg-indigo-50 border border-indigo-200/80 rounded-xl text-xs font-bold">
              <button
                type="button"
                onClick={() => handleCurrencyChange('ZAR')}
                className={`py-1.5 px-2.5 rounded-lg transition-all cursor-pointer ${
                  currency === 'ZAR'
                    ? 'bg-white text-slate-900 shadow-2xs font-extrabold'
                    : 'text-indigo-700/75 hover:text-indigo-900'
                }`}
              >
                ZAR (R)
              </button>
              <button
                type="button"
                onClick={() => handleCurrencyChange('USD')}
                className={`py-1.5 px-2.5 rounded-lg transition-all cursor-pointer flex items-center space-x-1 ${
                  currency === 'USD'
                    ? 'bg-indigo-600 text-white shadow-2xs font-extrabold'
                    : 'text-indigo-700/75 hover:text-indigo-900'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                <span>USD ($)</span>
              </button>
            </div>

            <div className="flex items-center p-1 bg-gray-200/80 rounded-xl text-xs font-bold flex-1 sm:flex-none">
              <button
                type="button"
                onClick={() => setMode('calculator')}
                className={`flex-1 sm:flex-none py-1.5 px-3 rounded-lg transition-all flex items-center justify-center space-x-1.5 cursor-pointer ${
                  mode === 'calculator' ? 'bg-white text-orange-600 shadow-2xs font-extrabold' : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                <Calculator className="w-3.5 h-3.5" />
                <span>⚡ Calculator Engine</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('custom')}
                className={`flex-1 sm:flex-none py-1.5 px-3 rounded-lg transition-all flex items-center justify-center space-x-1.5 cursor-pointer ${
                  mode === 'custom' ? 'bg-slate-900 text-white shadow-2xs font-extrabold' : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                <ListPlus className="w-3.5 h-3.5" />
                <span>📋 Custom BoQ Items</span>
              </button>
            </div>
          </div>
        </div>

        {/* USD EXCHANGE RATE & SWIFT BAR */}
        {currency === 'USD' && (
          <div className="px-3 py-2 bg-indigo-50/80 border border-indigo-200 rounded-lg flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs font-bold text-indigo-950 flex items-center space-x-1.5">
                <Globe className="w-3.5 h-3.5 text-indigo-600" />
                <span>Exchange Rate (R / USD)</span>
              </label>
              <div className="relative flex items-center">
                <span className="absolute left-2 text-xs font-bold text-indigo-500">R</span>
                <input
                  type="number"
                  step="0.05"
                  min="0.01"
                  value={exchangeRateInput}
                  onChange={(e) => {
                    setExchangeRateInput(e.target.value);
                    const parsed = Number(e.target.value);
                    if (Number.isFinite(parsed) && parsed > 0) {
                      setExchangeRate(parsed);
                    }
                  }}
                  onBlur={() => {
                    const normalized = normalizeExchangeRate(exchangeRateInput);
                    setExchangeRate(normalized);
                    setExchangeRateInput(normalized.toFixed(2));
                  }}
                  className="w-24 border border-indigo-300 rounded-lg pl-5 pr-2 py-1 text-xs font-bold text-indigo-950 bg-white focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <span className="text-[11px] text-indigo-700">
                Accounting stores ZAR equivalent ({formatMoney(effectiveTotalZar, 'ZAR')})
              </span>
            </div>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white text-indigo-800 border border-indigo-200">
              SWIFT: {FNB_SWIFT_CODE} · Non-VAT
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-gray-700 mb-1">Contact Name</label>
            <input
              type="text"
              className="w-full border rounded-lg px-2.5 py-1.5 text-xs bg-white focus:ring-2 focus:ring-orange-500"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Full Name"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-gray-700 mb-1">Email Address</label>
            <input
              type="email"
              className="w-full border rounded-lg px-2.5 py-1.5 text-xs bg-white focus:ring-2 focus:ring-orange-500"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email Address"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-gray-700 mb-1">Company Name</label>
            <input
              type="text"
              className="w-full border rounded-lg px-2.5 py-1.5 text-xs bg-white focus:ring-2 focus:ring-orange-500"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              placeholder="Company Name"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-gray-700 mb-1">Phone Number</label>
            <input
              type="text"
              className="w-full border rounded-lg px-2.5 py-1.5 text-xs bg-white focus:ring-2 focus:ring-orange-500"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Phone Number"
            />
          </div>
        </div>
      </div>

      {mode === 'calculator' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-medium text-gray-600">Area (sqm)</label>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={areaUnknown}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setAreaUnknown(checked);
                      if (checked) {
                        const b = AREA_BUCKETS[area] ? area : areaBucket || 5000;
                        setAreaBucket(b);
                        setArea(b);
                      }
                    }}
                  />
                  <span>Unknown Size Bucket</span>
                </label>
              </div>

              {areaUnknown ? (
                <select
                  className="w-full border border-amber-300 rounded-lg px-3 py-2 text-xs font-semibold bg-amber-50/40 text-gray-900"
                  value={areaBucket}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setAreaBucket(val);
                    setArea(val);
                  }}
                >
                  <option value={100}>Small Bucket (50 – 150 sqm, Mid: 100 sqm)</option>
                  <option value={300}>Medium Bucket (150 – 600 sqm, Mid: 300 sqm)</option>
                  <option value={1000}>Large Bucket (600 – 2,500 sqm, Mid: 1,000 sqm)</option>
                  <option value={5000}>Massive Bucket (2,500 – 15,000 sqm, Mid: 5,000 sqm)</option>
                </select>
              ) : (
                <input
                  type="number"
                  className="w-full border rounded-lg px-3 py-3 md:py-2 text-base md:text-sm bg-white"
                  value={area}
                  onChange={(e) => {
                    setAreaUnknown(false);
                    setArea(Number(e.target.value));
                  }}
                />
              )}
            </div>

            <label className="block text-xs font-medium text-gray-600 mt-3">
              Complexity
              <select
                className="mt-1 w-full border rounded-lg px-3 py-3 md:py-2 text-base md:text-sm bg-white"
                value={complexity}
                onChange={(e) => setComplexity(e.target.value)}
              >
                {COMPLEXITY.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-medium text-gray-600 mt-3">
              Site Access
              <select
                className="mt-1 w-full border rounded-lg px-3 py-3 md:py-2 text-base md:text-sm bg-white"
                value={access}
                onChange={(e) => setAccess(e.target.value)}
              >
                {ACCESS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-medium text-gray-600 mt-3">
              Accuracy
              <select
                className="mt-1 w-full border rounded-lg px-3 py-3 md:py-2 text-base md:text-sm bg-white"
                value={accuracy}
                onChange={(e) => setAccuracy(e.target.value)}
              >
                {ACCURACY.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>

            <div
              className={`mt-3 rounded-xl border p-3 transition-colors ${
                includeTravel ? 'border-orange-200 bg-orange-50/40' : 'border-gray-200 bg-gray-50/70'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center space-x-1.5">
                  <Truck className={`w-3.5 h-3.5 shrink-0 ${includeTravel ? 'text-orange-600' : 'text-gray-400'}`} />
                  <span className="text-xs font-semibold text-gray-800">Travel &amp; Accommodation</span>
                </div>
                <div className="flex items-center space-x-2">
                  <span
                    className={`text-[10px] font-bold uppercase tracking-wider ${
                      includeTravel ? 'text-orange-600' : 'text-gray-400'
                    }`}
                  >
                    {includeTravel ? 'On' : 'Off'}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={includeTravel}
                    aria-label="Include Travel & Accommodation"
                    onClick={() => setIncludeTravel((prev) => !prev)}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-orange-500 focus:ring-offset-1 ${
                      includeTravel ? 'bg-orange-600' : 'bg-gray-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                        includeTravel ? 'translate-x-[18px]' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>
              </div>

              {!includeTravel ? (
                <p className="text-[11px] text-gray-500 mt-1.5">
                  Off — excluded from quote total &amp; PDF breakdown
                </p>
              ) : (
                <div className="mt-2.5 space-y-1.5">
                  <label className="block text-[11px] font-semibold text-gray-700">
                    Amount ({currency})
                  </label>
                  <div className="relative flex items-center">
                    <span className="absolute left-3 text-xs text-gray-500 font-bold pointer-events-none">
                      {currency === 'USD' ? 'USD' : 'R'}
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={currency === 'USD' ? 50 : 100}
                      value={travelDisplay === 0 ? '' : travelDisplay}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        setTravelAccommodationCost(
                          currency === 'USD' ? convertToZar(val, 'USD', safeRate) : val
                        );
                      }}
                      placeholder="0"
                      className={`w-full border border-gray-300 rounded-lg ${
                        currency === 'USD' ? 'pl-11' : 'pl-7'
                      } pr-3 py-2 text-xs font-bold text-gray-900 bg-white focus:ring-2 focus:ring-orange-500`}
                    />
                  </div>
                  <p className="text-[10px] text-gray-500">
                    {travelAccommodationCost === 0
                      ? currency === 'USD'
                        ? 'Enter USD travel allowance (at USD 0.00 it shows as "Included" — toggle Off if covered by Client)'
                        : 'Local Gauteng / JHB site — shown as "Included" on quote'
                      : `+${formatMoney(travelDisplay, currency)} surcharge added to quote${
                          currency === 'USD' ? ` (≈ ${formatMoney(travelAccommodationCost, 'ZAR')})` : ''
                        }`}
                  </p>
                </div>
              )}
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-gray-600 mb-1">Deliverables</p>
            <div className="flex flex-wrap gap-2">
              {DELIVS.map((d) => (
                <label key={d.id} className="text-xs flex items-center gap-1 border rounded px-2 py-1 bg-white cursor-pointer">
                  <input type="checkbox" checked={deliverables.includes(d.id)} onChange={() => toggleDeliv(d.id)} />
                  {d.label}
                </label>
              ))}
              {deliverables.includes('viewer') && (
                <button
                  type="button"
                  onClick={() => toggleDeliv('viewer')}
                  title="Remove legacy Web Viewer option from this quote"
                  className="text-xs flex items-center gap-1 border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 font-semibold rounded px-2 py-1 cursor-pointer transition-colors"
                >
                  <span>Legacy: Web Viewer ×</span>
                </button>
              )}
            </div>

            {deliverables.includes('bim') && (
              <>
                <label className="block text-xs font-medium text-gray-600 mt-3">
                  BIM LOD ×{range.breakdown.lodMult}
                  <select
                    className="mt-1 w-full border rounded-lg px-3 py-3 md:py-2 text-base md:text-sm bg-white"
                    value={bimLevel}
                    onChange={(e) => handleBimLevelChange(e.target.value)}
                  >
                    {LOD.map((c) => (
                      <option key={c} value={c}>
                        LOD {c}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="mt-2.5">
                  <p className="text-xs font-medium text-gray-600 mb-1">BIM Disciplines Modeled</p>
                  <div className="flex flex-wrap gap-2">
                    {SYSTEMS.map((sys) => (
                      <label key={sys.id} className="text-[11px] flex items-center gap-1 border rounded px-2 py-1 bg-white cursor-pointer">
                        <input
                          type="checkbox"
                          checked={systems.includes(sys.id)}
                          onChange={() => toggleSystem(sys.id)}
                        />
                        {sys.label}
                      </label>
                    ))}
                  </div>
                </div>
              </>
            )}

            <div className="mt-4 text-xs text-gray-500 space-y-1 p-4 bg-white rounded-lg border border-gray-100 shadow-xs">
              <p className="font-bold text-orange-600 uppercase tracking-wider text-[11px]">
                Live Re-calculated Scope Range ({currency})
              </p>
              <p className="text-xl font-bold text-gray-900">
                {formatMoneyRange(rangeLowDisplay, rangeHighDisplay, currency)}
              </p>
              <p>
                Calculated Mid: {formatMoney(rangeMidDisplay, currency)} · Field {range.fieldDays}d · Process {range.processDays}d · Travel:{' '}
                <span className="font-semibold text-gray-700">
                  {!includeTravel
                    ? 'Off (Excluded)'
                    : travelAccommodationCost === 0
                      ? 'Included'
                      : `+${formatMoney(travelDisplay, currency)}`}
                </span>
              </p>
              {currency === 'USD' && (
                <p className="text-[11px] text-indigo-600 font-medium">
                  ≈ {formatMoney(effectiveTotalZar, 'ZAR')} @ R {safeRate.toFixed(2)}/USD
                </p>
              )}
            </div>

            <div className="mt-3">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-medium text-gray-600">
                  Firm Quote Amount ({currency})
                  {!isManualFirmAmount && (
                    <span className="text-[11px] text-emerald-600 font-semibold ml-1.5">(Auto-populating Baseline Midpoint)</span>
                  )}
                </label>
                {isManualFirmAmount && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsManualFirmAmount(false);
                      setManualFirmAmountDisplay(null);
                    }}
                    className="text-xs text-orange-600 hover:text-orange-700 font-bold flex items-center space-x-1 cursor-pointer transition-colors"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Revert to Auto Baseline ({formatMoney(rangeMidDisplay, currency)})</span>
                  </button>
                )}
              </div>
              <input
                type="number"
                step="0.01"
                className="mt-1 w-full border rounded-lg px-3 py-3 md:py-2 text-base md:text-sm font-semibold bg-white focus:ring-2 focus:ring-orange-500"
                value={effectiveCalculatorDisplay}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setIsManualFirmAmount(true);
                  setManualFirmAmountDisplay(val);
                }}
              />
              {currency === 'USD' && (
                <p className="text-[11px] text-gray-500 mt-1">
                  ≈ {formatMoney(effectiveCalculatorZar, 'ZAR')} @ R {safeRate.toFixed(2)}/USD
                </p>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* CUSTOM BILL OF QUANTITIES (BOQ) EDITOR */
        <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-3 animate-in fade-in duration-200">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center space-x-1.5">
              <ListPlus className="w-4 h-4 text-orange-600" />
              <span>Custom Bill of Quantities (BoQ) Editor</span>
            </h4>
            <button
              type="button"
              onClick={addCustomItem}
              className="text-xs text-orange-600 hover:text-orange-700 font-bold flex items-center space-x-1 cursor-pointer bg-orange-50 border border-orange-200 px-2.5 py-1 rounded-lg transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Line Item</span>
            </button>
          </div>

          <div className="space-y-3">
            {customItems.map((item, index) => (
              <div key={item.id} className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2 relative">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-500">Line Item #{index + 1}</span>
                  {customItems.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeCustomItem(item.id)}
                      className="text-rose-500 hover:text-rose-700 p-1 rounded transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div>
                  <label className="block text-[10px] font-semibold text-gray-600 mb-0.5">Item Scope Description</label>
                  <input
                    type="text"
                    value={item.description}
                    onChange={(e) => updateCustomItem(item.id, 'description', e.target.value)}
                    placeholder="e.g. Ground Floor MEP 3D Scan & Revit Modeling"
                    className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs bg-white focus:ring-2 focus:ring-orange-500"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] font-semibold text-gray-600 mb-0.5">Qty</label>
                    <input
                      type="number"
                      min={1}
                      value={item.quantity}
                      onChange={(e) => updateCustomItem(item.id, 'quantity', Number(e.target.value))}
                      className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs bg-white font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-gray-600 mb-0.5">
                      Unit Price ({currency})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={item.unitPrice}
                      onChange={(e) => updateCustomItem(item.id, 'unitPrice', Number(e.target.value))}
                      className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs bg-white font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-gray-600 mb-0.5">
                      Total ({currency})
                    </label>
                    <div className="border border-slate-200 bg-slate-100 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-900 truncate">
                      {formatMoney(item.total, currency)}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PROJECT-SPECIFIC SPECIAL CONDITIONS CARD (SECTION 11 — OPTIONAL) */}
      <div className="mt-4 p-4 bg-slate-50/80 border border-slate-200 rounded-xl space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center space-x-1.5">
              <ScrollText className="w-4 h-4 text-orange-600 shrink-0" />
              <h5 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                Project-Specific Special Conditions (Section 11 — Optional)
              </h5>
            </div>
            {mode === 'custom' && (
              <select
                aria-label="Custom BoQ Modelling LOD Level"
                title="Select LOD level for Modelling Scope preset"
                value={bimLevel}
                onChange={(e) => handleBimLevelChange(e.target.value)}
                className="border border-orange-300 bg-orange-50/80 text-orange-900 rounded-md px-2 py-0.5 text-[11px] font-bold focus:ring-2 focus:ring-orange-500 cursor-pointer"
              >
                <option value="100">LOD 100</option>
                <option value="200">LOD 200</option>
                <option value="300">LOD 300</option>
                <option value="400">LOD 400</option>
              </select>
            )}
          </div>
          {specialConditions.trim().length > 0 && (
            <button
              type="button"
              onClick={() => setSpecialConditions('')}
              className="text-[11px] font-bold text-rose-600 hover:text-rose-700 inline-flex items-center space-x-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {activePresets.map((preset) => {
            const isActive = specialConditions.includes(preset.text);
            return (
              <button
                key={preset.id}
                type="button"
                title={preset.shortDesc}
                onClick={() => toggleSpecialConditionPreset(preset)}
                className={`text-[11px] font-bold px-2.5 py-1 rounded-full border transition-all inline-flex items-center space-x-1 cursor-pointer ${
                  isActive
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300 shadow-2xs'
                    : 'bg-white text-slate-700 border-slate-300 hover:border-orange-400 hover:text-orange-700'
                }`}
              >
                {isActive ? <Check className="w-3 h-3 text-emerald-600" /> : <span>+</span>}
                <span>{preset.label}</span>
              </button>
            );
          })}
        </div>

        <textarea
          rows={4}
          value={specialConditions}
          onChange={(e) => setSpecialConditions(e.target.value)}
          placeholder="Optional project-specific clauses (e.g. client-covered SADC travel, DGDA customs clearance, LOD modelling scope exclusions, standby rate). Printed as Section 11 above the Signature Block on the Quote PDF."
          className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs bg-white text-gray-800 focus:ring-2 focus:ring-orange-500"
        />
      </div>

      {/* LIVE ITEMIZED SCOPE BREAKDOWN TABLE */}
      <div className="mt-4 border border-gray-200 rounded-xl overflow-hidden bg-white shadow-2xs">
        <div className="bg-slate-900 text-white px-4 py-2.5 flex items-center justify-between text-xs font-bold">
          <span>{mode === 'custom' ? 'Rendered BoQ PDF Table' : 'Itemised Technical Scope Breakdown (Live Rendered PDF Table)'}</span>
          {mode === 'calculator' && isCustomPrice && (
            <span className="text-[11px] font-normal text-orange-400">
              ⚡ Scaled to match set Grand Total ({formatMoney(effectiveCalculatorDisplay, currency)})
            </span>
          )}
        </div>
        <div className="divide-y divide-gray-100 text-xs">
          {mode === 'custom' ? (
            customItems.map((line, idx) => (
              <div key={idx} className="px-4 py-2 flex items-center justify-between">
                <span className="text-gray-700 font-medium">{line.quantity}× {line.description || 'Custom Scope Item'}</span>
                <span className={line.total === 0 ? 'font-medium text-gray-500' : 'font-bold text-gray-900'}>
                  {line.total === 0 ? formatZeroLineStatus(line.description) : formatMoney(line.total, currency)}
                </span>
              </div>
            ))
          ) : (
            itemizedLines.map((line, idx) => (
              <div key={idx} className={`px-4 py-2 flex items-center justify-between ${idx % 2 === 1 ? 'bg-slate-50/50' : ''}`}>
                <span className="text-gray-700 font-medium">{line.label}</span>
                <span className={line.amount === 0 ? 'font-medium text-gray-500' : 'font-bold text-gray-900'}>
                  {line.amount === 0 ? 'Included' : formatMoney(line.amount, currency)}
                </span>
              </div>
            ))
          )}
        </div>
        <div className="bg-orange-600 text-white px-4 py-2.5 flex items-center justify-between font-bold text-sm">
          <span>Grand Total Quote Amount ({currency})</span>
          <span>{formatMoney(effectiveTotalDisplay, currency)}</span>
        </div>
        {currency === 'USD' && (
          <div className="bg-slate-50 border-t border-gray-100 px-4 py-1.5 flex items-center justify-between text-[11px] text-slate-600 font-medium">
            <span>ZAR Accounting Equivalent @ R {safeRate.toFixed(2)}/USD</span>
            <span className="font-bold text-slate-800">≈ {formatMoney(effectiveTotalZar, 'ZAR')}</span>
          </div>
        )}
      </div>

      <div className="flex flex-col sm:flex-row gap-2 pt-2">
        <button
          type="button"
          disabled={pending !== null}
          onClick={handleReviewPdf}
          className="flex-1 bg-white border border-gray-300 hover:bg-gray-50 text-gray-900 font-bold py-2.5 rounded-lg text-xs flex items-center justify-center transition-colors shadow-xs cursor-pointer disabled:opacity-50"
        >
          <FileText className="w-4 h-4 mr-1.5 text-orange-600" />
          <span>{pending === 'pdf' ? 'Preparing PDF...' : '📄 Review PDF Document'}</span>
        </button>

        <button
          type="button"
          disabled={pending !== null}
          className="flex-1 bg-slate-900 hover:bg-slate-800 text-white font-bold py-2.5 rounded-lg text-xs flex items-center justify-center transition-colors shadow-xs cursor-pointer disabled:opacity-50"
          onClick={async () => {
            setPending('save');
            setError(null);
            setMessage(null);
            try {
              const fd = new FormData();
              appendForm(fd);
              await saveLeadQuote(fd);
              setMessage('Quote parameters and amounts saved successfully!');
              router.refresh();
              if (onSaveSuccess) onSaveSuccess();
            } catch (err: any) {
              setError(err.message || 'Failed to save quote changes');
            } finally {
              setPending(null);
            }
          }}
        >
          <Save className="w-4 h-4 mr-1.5" />
          <span>{pending === 'save' ? 'Saving Changes...' : '💾 Save Quote Changes'}</span>
        </button>

        <button
          type="button"
          disabled={pending !== null}
          className="flex-1 bg-orange-600 hover:bg-orange-700 text-white font-bold py-2.5 rounded-lg text-xs flex items-center justify-center transition-colors shadow-xs cursor-pointer disabled:opacity-50"
          onClick={async () => {
            setPending('send');
            setError(null);
            setMessage(null);
            try {
              const fd = new FormData();
              appendForm(fd);
              await saveLeadQuote(fd);
              setShowEmailModal(true);
            } catch (err: any) {
              setError(err.message || 'Failed to save quote');
            } finally {
              setPending(null);
            }
          }}
        >
          <Send className="w-4 h-4 mr-1.5" />
          <span>{pending === 'send' ? 'Saving...' : 'Confirm & Send Email...'}</span>
        </button>

        <button
          type="button"
          disabled={pending !== null}
          className="bg-white border border-gray-300 hover:bg-red-50 text-rose-600 p-2.5 rounded-lg transition-colors cursor-pointer flex items-center justify-center"
          aria-label="Reject"
          onClick={async () => {
            if (!confirm('Are you sure you want to reject this lead?')) return;
            setPending('reject');
            setError(null);
            setMessage(null);
            try {
              await rejectLead(lead.id);
              setMessage('Lead rejected.');
            } catch (err: any) {
              setError(err.message || 'Failed to reject lead');
            } finally {
              setPending(null);
            }
          }}
        >
          <XCircle className="w-5 h-5" />
        </button>
      </div>

      {showEmailModal && (
        <SendEmailModal
          type="quote"
          documentId={lead.id}
          defaultToEmail={email}
          defaultClientName={name}
          defaultProject={lead.project}
          onClose={() => setShowEmailModal(false)}
          onSuccess={() => {
            setMessage('Formal Quote sent to client! Moved to Formal Quotations tab.');
          }}
        />
      )}
    </div>
  );
}
