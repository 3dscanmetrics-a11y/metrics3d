'use client';

import { useMemo } from 'react';
import { Check, RotateCcw, ScrollText, X } from 'lucide-react';
import {
  type QuoteCurrency,
  type SpecialConditionPreset,
  countSpecialConditionClauses,
  detectPresetClauseStatus,
  getSpecialConditionPresets,
  normalizeLodLevel,
} from '@/lib/specialConditions';

export interface SpecialConditionsCardProps {
  mode: 'calculator' | 'custom';
  bimLevel: string;
  onBimLevelChange: (nextLod: string) => void;
  hasBimDeliverable: boolean;
  currency: QuoteCurrency;
  specialConditions: string;
  onSpecialConditionsChange: (val: string) => void;
  onTogglePreset: (preset: SpecialConditionPreset) => void;
  compact?: boolean;
}

export default function SpecialConditionsCard({
  mode,
  bimLevel,
  onBimLevelChange,
  hasBimDeliverable,
  currency,
  specialConditions,
  onSpecialConditionsChange,
  onTogglePreset,
  compact = false,
}: SpecialConditionsCardProps) {
  const normalizedLod = normalizeLodLevel(bimLevel);
  const activePresets = useMemo(
    () => getSpecialConditionPresets(normalizedLod, currency),
    [normalizedLod, currency]
  );
  const clauseCount = useMemo(
    () => countSpecialConditionClauses(specialConditions),
    [specialConditions]
  );

  const isNoBimCalculator = mode === 'calculator' && !hasBimDeliverable;

  return (
    <div
      className={`border border-slate-200 rounded-xl bg-slate-50/80 space-y-2.5 ${
        compact ? 'p-3.5' : 'p-4'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <ScrollText className={`${compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} text-orange-600 shrink-0`} />
          <h5
            className={`${
              compact ? 'text-[11px]' : 'text-xs'
            } font-bold text-slate-800 uppercase tracking-wider`}
          >
            Project-Specific Special Conditions (Section 11 — Optional)
          </h5>
          {clauseCount > 0 && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
              {clauseCount} {clauseCount === 1 ? 'clause' : 'clauses'} active
            </span>
          )}
          {mode === 'custom' && (
            <select
              aria-label="Custom BoQ Modelling LOD Level"
              title="Select LOD level for Modelling Scope preset"
              value={normalizedLod}
              onChange={(e) => onBimLevelChange(e.target.value)}
              className={`border border-orange-300 bg-orange-50/80 text-orange-900 rounded-md font-bold focus:ring-2 focus:ring-orange-500 cursor-pointer ${
                compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
              }`}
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
            onClick={() => onSpecialConditionsChange('')}
            className={`${
              compact ? 'text-[10px]' : 'text-[11px]'
            } font-bold text-rose-600 hover:text-rose-700 inline-flex items-center space-x-0.5 cursor-pointer`}
          >
            <X className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
            <span>Clear</span>
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {activePresets.map((preset) => {
          const isLodPreset = preset.id === 'lod-modelling-scope';
          const status = detectPresetClauseStatus(specialConditions, preset);
          const isExactActive = status === 'exact';
          const isCustomActive = status === 'custom';
          const isMutedNoBim = isLodPreset && isNoBimCalculator && status === 'none';

          let chipClass =
            'bg-white text-slate-700 border-slate-300 hover:border-orange-400 hover:text-orange-700';
          let chipTitle = preset.shortDesc;

          if (isExactActive) {
            chipClass = 'bg-emerald-50 text-emerald-800 border-emerald-300 shadow-2xs';
          } else if (isCustomActive) {
            chipClass = 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100 shadow-2xs';
            chipTitle =
              'Customised clause detected — clicking replaces it with the standard template (no duplicate)';
          } else if (isMutedNoBim) {
            chipClass =
              'opacity-70 border-dashed bg-white text-slate-600 border-slate-300 hover:border-orange-400 hover:text-orange-700 hover:opacity-100';
            chipTitle = '3D BIM deliverable is not selected — click only if 3D modelling applies';
          }

          return (
            <button
              key={preset.id}
              type="button"
              title={chipTitle}
              onClick={() => onTogglePreset(preset)}
              className={`${
                compact ? 'text-[10px]' : 'text-[11px]'
              } font-bold px-2.5 py-1 rounded-full border transition-all inline-flex items-center space-x-1 cursor-pointer ${chipClass}`}
            >
              {isExactActive ? (
                <Check className="w-3 h-3 text-emerald-600 shrink-0" />
              ) : isCustomActive ? (
                <RotateCcw className="w-3 h-3 text-amber-600 shrink-0" />
              ) : (
                <span>+</span>
              )}
              <span>
                {isCustomActive
                  ? isLodPreset
                    ? `Custom LOD · Reset to LOD ${normalizedLod}`
                    : `Custom · Reset to ${preset.label}`
                  : preset.label}
              </span>
              {isMutedNoBim && (
                <span className="text-[9px] font-semibold text-slate-500">(No BIM)</span>
              )}
            </button>
          );
        })}
      </div>

      <textarea
        rows={5}
        value={specialConditions}
        onChange={(e) => onSpecialConditionsChange(e.target.value)}
        placeholder="Optional project-specific clauses (e.g. client-covered SADC travel, DGDA customs clearance, LOD modelling scope exclusions, standby rate). Printed as Section 11 above the Signature Block on the Quote PDF."
        className={`w-full border border-gray-300 rounded-lg bg-white text-gray-800 focus:ring-2 focus:ring-orange-500 resize-y ${
          compact ? 'px-2.5 py-2 text-[11px]' : 'px-3 py-2 text-xs'
        }`}
      />
    </div>
  );
}
