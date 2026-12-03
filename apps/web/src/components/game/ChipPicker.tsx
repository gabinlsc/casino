'use client';

import { formatChips } from '@/lib/format';
import { sfx } from '@/lib/sound';

export const CHIP_VALUES = [10, 50, 100, 500, 1_000, 5_000] as const;
const CHIP_BG: Record<number, string> = {
  10: 'bg-white',
  50: 'bg-sky',
  100: 'bg-mint',
  500: 'bg-coral',
  1000: 'bg-banana',
  5000: 'bg-lilac',
};

export const chipBg = (v: number): string => CHIP_BG[v] ?? 'bg-white';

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
    <fieldset className="flex flex-wrap items-center gap-2">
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
          className={`grid h-12 w-12 place-items-center rounded-full border-3 border-dashed border-ink font-display text-xs font-bold shadow-pop-sm transition ${chipBg(v)} ${
            value === v ? '-translate-y-1 ring-4 ring-ink ring-offset-2 ring-offset-cream' : ''
          }`}
        >
          {v >= 1000 ? `${v / 1000}k` : v}
        </button>
      ))}
    </fieldset>
  );
}
