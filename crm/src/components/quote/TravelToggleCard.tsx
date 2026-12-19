'use client';

import { Truck } from 'lucide-react';
import { type QuoteCurrency, formatMoney } from '@/lib/specialConditions';

export interface TravelToggleCardProps {
  includeTravel: boolean;
  onToggle: (next: boolean) => void;
  travelDisplay: number;
  travelZar: number;
  currency: QuoteCurrency;
  safeRate: number;
  onTravelDisplayChange: (val: number) => void;
  className?: string;
}

export default function TravelToggleCard({
  includeTravel,
  onToggle,
  travelDisplay,
  travelZar,
  currency,
  safeRate,
  onTravelDisplayChange,
  className = '',
}: TravelToggleCardProps) {
  return (
    <div
      className={`rounded-xl border p-3 transition-colors ${
        includeTravel ? 'border-orange-200 bg-orange-50/40' : 'border-gray-200 bg-gray-50/70'
      } ${className}`.trim()}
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
            onClick={() => onToggle(!includeTravel)}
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
          Excluded from quote total &amp; PDF
        </p>
      ) : (
        <div className="mt-2.5 space-y-1.5">
          <label className="flex items-center justify-between text-[11px] font-semibold text-gray-700">
            <span>Amount ({currency})</span>
            <span className="text-[10px] font-normal text-gray-500">0 = Included</span>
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
                onTravelDisplayChange(val);
              }}
              placeholder="0"
              className={`w-full border border-gray-300 rounded-lg ${
                currency === 'USD' ? 'pl-11' : 'pl-7'
              } pr-3 py-2 text-xs font-bold text-gray-900 bg-white focus:ring-2 focus:ring-orange-500`}
            />
          </div>
          <p className="text-[10px] text-gray-500">
            {travelZar === 0
              ? currency === 'USD'
                ? 'At USD 0.00 it displays as "Included" — toggle Off if covered by Client'
                : 'Local Gauteng / JHB site — shown as "Included" on quote'
              : `+${formatMoney(travelDisplay, currency)} surcharge added to quote${
                  currency === 'USD' ? ` (≈ ${formatMoney(travelZar, 'ZAR')} @ R ${safeRate.toFixed(2)}/USD)` : ''
                }`}
          </p>
        </div>
      )}
    </div>
  );
}
