'use client';

import {
  type QuoteCurrency,
  formatMoney,
  formatZeroLineStatus,
} from '@/lib/specialConditions';

export interface BreakdownPreviewTableProps {
  mode: 'calculator' | 'custom';
  currency: QuoteCurrency;
  safeRate: number;
  customItems: Array<{ description: string; quantity: number; unitPrice: number; total: number }>;
  itemizedLines: Array<{ label: string; amount: number }>;
  effectiveTotalDisplay: number;
  effectiveTotalZar: number;
  isManualOverride?: boolean;
  overrideLabel?: string;
  compact?: boolean;
}

export default function BreakdownPreviewTable({
  mode,
  currency,
  safeRate,
  customItems,
  itemizedLines,
  effectiveTotalDisplay,
  effectiveTotalZar,
  isManualOverride = false,
  overrideLabel,
  compact = false,
}: BreakdownPreviewTableProps) {
  const headerTitle =
    mode === 'custom'
      ? 'Rendered BoQ PDF Table'
      : compact
        ? 'PDF Itemised Scope Breakdown'
        : 'Itemised Technical Scope Breakdown (Live Rendered PDF Table)';

  const resolvedOverrideLabel =
    overrideLabel ??
    (compact
      ? `Scaled (${formatMoney(effectiveTotalDisplay, currency)})`
      : `⚡ Scaled to match set Grand Total (${formatMoney(effectiveTotalDisplay, currency)})`);

  return (
    <div className="border border-gray-200 rounded-xl overflow-hidden bg-white shadow-2xs">
      <div
        className={`bg-slate-900 text-white flex items-center justify-between font-bold ${
          compact ? 'px-3 py-2 text-[11px]' : 'px-4 py-2.5 text-xs'
        }`}
      >
        <span>{headerTitle}</span>
        {mode === 'calculator' && isManualOverride && (
          <span className={compact ? 'text-[10px] text-orange-400' : 'text-[11px] font-normal text-orange-400'}>
            {resolvedOverrideLabel}
          </span>
        )}
      </div>

      <div className={`divide-y divide-gray-100 ${compact ? 'text-[11px]' : 'text-xs'}`}>
        {mode === 'custom' ? (
          customItems.map((line, idx) => (
            <div
              key={idx}
              className={`${compact ? 'px-3 py-1.5' : 'px-4 py-2'} flex items-center justify-between gap-2`}
            >
              <span className="text-gray-700 font-medium truncate">
                {line.quantity}× {line.description || 'Custom Scope Item'}
              </span>
              <span className={`shrink-0 ${line.total === 0 ? 'font-medium text-gray-500' : 'font-bold text-gray-900'}`}>
                {line.total === 0 ? formatZeroLineStatus(line.description) : formatMoney(line.total, currency)}
              </span>
            </div>
          ))
        ) : (
          itemizedLines.map((line, idx) => (
            <div
              key={idx}
              className={`${compact ? 'px-3 py-1.5' : 'px-4 py-2'} flex items-center justify-between gap-2 ${
                !compact && idx % 2 === 1 ? 'bg-slate-50/50' : ''
              }`}
            >
              <span className={`${compact ? 'text-gray-600' : 'text-gray-700 font-medium'} truncate`}>
                {line.label}
              </span>
              <span className={`shrink-0 ${line.amount === 0 ? 'font-medium text-gray-500' : 'font-bold text-gray-900'}`}>
                {line.amount === 0 ? formatZeroLineStatus(line.label) : formatMoney(line.amount, currency)}
              </span>
            </div>
          ))
        )}
      </div>

      <div
        className={`bg-orange-600 text-white flex items-center justify-between font-bold ${
          compact ? 'px-3 py-2 text-xs' : 'px-4 py-2.5 text-sm'
        }`}
      >
        <span>Grand Total Quote Amount ({currency})</span>
        <span>{formatMoney(effectiveTotalDisplay, currency)}</span>
      </div>

      {currency === 'USD' && (
        <div
          className={`bg-slate-50 border-t border-gray-100 flex items-center justify-between text-slate-600 font-medium ${
            compact ? 'px-3 py-1.5 text-[10px]' : 'px-4 py-1.5 text-[11px]'
          }`}
        >
          <span>ZAR Accounting Equivalent @ R {safeRate.toFixed(2)}/USD</span>
          <span className="font-bold text-slate-800">≈ {formatMoney(effectiveTotalZar, 'ZAR')}</span>
        </div>
      )}
    </div>
  );
}
