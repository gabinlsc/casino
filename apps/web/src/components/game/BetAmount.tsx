'use client';

import { useEffect, useId, useState } from 'react';
import { sfx } from '@/lib/sound';

/**
 * Montant de la mise des jeux instantanés : champ numérique, moitié, double et maximum. La valeur est toujours un
 * entier entre 1 et `max` (mise maximale du jeu, plafonnée au solde).
 */
export function BetAmount({
  value,
  onChange,
  max,
  disabled,
}: {
  value: number;
  onChange: (v: number) => void;
  max: number;
  disabled?: boolean;
}) {
  const id = useId();
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const top = Math.max(1, max);
  const set = (v: number) => {
    const n = Math.min(top, Math.max(1, Math.floor(Number.isFinite(v) ? v : 1)));
    setText(String(n));
    onChange(n);
  };
  const quick = (v: number) => {
    sfx.chip();
    set(v);
  };

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-display font-bold">
        Mise
      </label>
      <div className="flex gap-1.5">
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={1}
          max={top}
          step={1}
          className="field min-w-0 flex-1 font-display text-lg font-bold"
          value={text}
          disabled={disabled}
          onChange={(e) => {
            setText(e.target.value);
            const n = Number(e.target.value);
            if (Number.isInteger(n) && n >= 1 && n <= top) onChange(n);
          }}
          onBlur={() => set(Number(text))}
        />
        <button
          type="button"
          className="btn !px-3"
          disabled={disabled}
          aria-label="Diviser la mise par deux"
          onClick={() => quick(value / 2)}
        >
          ½
        </button>
        <button
          type="button"
          className="btn !px-3"
          disabled={disabled}
          aria-label="Doubler la mise"
          onClick={() => quick(value * 2)}
        >
          ×2
        </button>
        <button
          type="button"
          className="btn !px-3"
          disabled={disabled}
          aria-label="Mise maximale"
          onClick={() => quick(top)}
        >
          Max
        </button>
      </div>
    </div>
  );
}
