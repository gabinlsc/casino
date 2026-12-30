'use client';

import { formatChips } from '@/lib/format';
import { sfx } from '@/lib/sound';

export const CHIP_VALUES = [10, 50, 100, 500, 1_000, 5_000] as const;
const CHIP_BG: Record<number, string> = {
  10: 'bg-sand border-wood/60',
  50: 'bg-[#2F62A8] text-white border-white/80',
  100: 'bg-[#22774A] text-white border-white/80',
  500: 'bg-brick text-white border-white/80',
  1000: 'bg-brass border-wood/60',
  5000: 'bg-ink text-white border-white/80',
};

export const chipBg = (v: number): string => CHIP_BG[v] ?? 'bg-sand';

/** Choix de la valeur du jeton posé. */
export function ChipPicker({
  value,
  onChange,
  max,
}: {
  value: number;
  onChange: (v: number) => void;
  max: number;
}) {
  return (
    <fieldset className="flex flex-wrap items-center gap-1 sm:gap-2">
      <legend className="sr-only">Valeur du jeton</legend>
      {CHIP_VALUES.filter((v) => v <= max).map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          aria-label={`Jeton de ${formatChips(v)}`}
          onClick={() => {
            sfx.chip();
            onChange(v);
          }}
          className={`grid h-11 w-11 min-[380px]:h-[52px] min-[380px]:w-[52px] sm:h-14 sm:w-14 place-items-center rounded-full border-[5px] border-dashed text-sm font-extrabold transition-transform ${chipBg(v)} ${
            value === v ? '-translate-y-1 ring-4 ring-brass ring-offset-2 ring-offset-velvet' : ''
          }`}
        >
          {v >= 1000 ? `${v / 1000}k` : v}
        </button>
      ))}
    </fieldset>
  );
}
