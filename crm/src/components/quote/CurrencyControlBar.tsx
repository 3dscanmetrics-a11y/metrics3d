'use client';

import { Globe } from 'lucide-react';
import { type QuoteCurrency, FNB_SWIFT_CODE } from '@/lib/specialConditions';

export interface CurrencyControlBarProps {
  currency: QuoteCurrency;
  onCurrencyChange: (next: QuoteCurrency) => void;
  exchangeRateInput: string;
  onExchangeRateInputChange: (val: string) => void;
  onExchangeRateCommit: () => void;
  safeRate: number;
  variant?: 'default' | 'compact';
}

export default function CurrencyControlBar({
  currency,
  onCurrencyChange,
  exchangeRateInput,
  onExchangeRateInputChange,
  onExchangeRateCommit,
  safeRate,
  variant = 'default',
}: CurrencyControlBarProps) {
  const isCompact = variant === 'compact';

  return (
    <div
      className={`rounded-xl border transition-colors flex flex-wrap items-center justify-between gap-2.5 ${
        currency === 'USD'
          ? 'bg-indigo-50/75 border-indigo-200'
          : 'bg-slate-50/80 border-slate-200/80'
      } ${isCompact ? 'px-3 py-2' : 'px-3.5 py-2.5'}`}
    >
      <div className="flex flex-wrap items-center gap-2.5">
        {/* ZAR <-> USD PILL SWITCH */}
        <div
          role="group"
          aria-label="Quote Currency"
          className="inline-flex items-center p-1 bg-indigo-50 border border-indigo-200/80 rounded-xl text-xs font-bold shrink-0"
        >
          <button
            type="button"
            aria-pressed={currency === 'ZAR'}
            onClick={() => onCurrencyChange('ZAR')}
            className={`${isCompact ? 'py-1 px-2.5' : 'py-1.5 px-3'} rounded-lg transition-all cursor-pointer ${
              currency === 'ZAR'
                ? 'bg-white text-slate-900 shadow-2xs font-extrabold'
                : 'text-indigo-700/75 hover:text-indigo-900'
            }`}
          >
            ZAR (R)
          </button>
          <button
            type="button"
            aria-pressed={currency === 'USD'}
            onClick={() => onCurrencyChange('USD')}
            className={`${isCompact ? 'py-1 px-2.5' : 'py-1.5 px-3'} rounded-lg transition-all cursor-pointer inline-flex items-center space-x-1 ${
              currency === 'USD'
                ? 'bg-indigo-600 text-white shadow-2xs font-extrabold'
                : 'text-indigo-700/75 hover:text-indigo-900'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>USD ($)</span>
          </button>
        </div>

        {currency === 'USD' ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs font-bold text-indigo-950 inline-flex items-center space-x-1">
              <span>Rate (R/USD)</span>
            </label>
            <div
              className="relative flex items-center"
              title={`Active conversion rate: R ${safeRate.toFixed(2)}/USD — verify spot rate before issuing USD quotes`}
            >
              <span className="absolute left-2.5 text-xs font-bold text-indigo-500 pointer-events-none">R</span>
              <input
                type="number"
                step="0.05"
                min="0.01"
                aria-label="USD Exchange Rate (R per USD)"
                title={`Active rate R ${safeRate.toFixed(2)}/USD — verify spot rate before sending`}
                value={exchangeRateInput}
                onChange={(e) => onExchangeRateInputChange(e.target.value)}
                onBlur={onExchangeRateCommit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    onExchangeRateCommit();
                  }
                }}
                className={`${
                  isCompact ? 'w-24 pl-6 pr-2 py-1' : 'w-28 pl-6 pr-2.5 py-1.5'
                } border border-indigo-300 rounded-lg text-xs font-bold text-indigo-950 bg-white focus:ring-2 focus:ring-indigo-500`}
              />
            </div>
            <span
              title={`Verify current interbank/FNB spot rate before sending USD quotes (currently R ${safeRate.toFixed(2)}/USD)`}
              className="text-[11px] text-indigo-700 font-medium"
            >
              Verify spot rate · D1 stores ZAR equiv.
            </span>
          </div>
        ) : (
          <span className="text-[11px] text-slate-500 font-medium">
            South African Rand (ZAR) · Switch to USD for cross-border / SADC quotes
          </span>
        )}
      </div>

      {currency === 'USD' && (
        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold bg-white text-indigo-800 border border-indigo-200 shadow-2xs shrink-0">
          FNB SWIFT: {FNB_SWIFT_CODE} · Non-VAT
        </span>
      )}
    </div>
  );
}
