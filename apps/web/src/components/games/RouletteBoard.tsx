'use client';

import { RED_NUMBERS, ROULETTE_BETS } from '@casino/shared';
import { useMemo, useState, type CSSProperties } from 'react';
import { formatChips } from '@/lib/format';

export const keyOf = (label: string) => ROULETTE_BETS.find((b) => b.label === label)!.key;
export const OUTSIDE = {
  columns: [1, 2, 3].map((c) => ({
    key: keyOf(`Colonne ${c}`),
    label: '2 à 1',
    aria: `Colonne ${c}`,
  })),
  dozens: [1, 2, 3].map((d) => ({
    key: keyOf(`Douzaine ${d}`),
    label: `${12 * d - 11}-${12 * d}`,
    aria: `Douzaine ${d}`,
  })),
  evens: [
    { key: keyOf('Manque (1-18)'), label: '1-18', aria: 'Manque, 1 à 18' },
    { key: keyOf('Pair'), label: 'Pair', aria: 'Pair' },
    { key: keyOf('Rouge'), label: 'Rouge', aria: 'Rouge' },
    { key: keyOf('Noir'), label: 'Noir', aria: 'Noir' },
    { key: keyOf('Impair'), label: 'Impair', aria: 'Impair' },
    { key: keyOf('Passe (19-36)'), label: '19-36', aria: 'Passe, 19 à 36' },
  ],
};
const SPECIAL_KINDS = [
  { size: 2, label: 'Cheval (2 numéros, 17 contre 1)' },
  { size: 3, label: 'Transversale (3 numéros, 11 contre 1)' },
  { size: 4, label: 'Carré (4 numéros, 8 contre 1)' },
  { size: 6, label: 'Sixain (6 numéros, 5 contre 1)' },
];

export type Bets = Record<string, number>;
export const totalOf = (b: Bets) => Object.values(b).reduce((s, v) => s + v, 0);

/**
 * Tapis de roulette européenne (numéros, colonnes, douzaines, chances simples) et mises spéciales (cheval,
 * transversale, carré, sixain). `placed` : jetons déjà validés (table en direct), affichés sous les nouveaux.
 */
export function RouletteBoard({
  bets,
  placed = {},
  chip,
  disabled,
  pocket,
  onAdd,
}: {
  bets: Bets;
  placed?: Bets;
  chip: number;
  disabled: boolean;
  /** Case tirée (surligne les mises gagnantes). */
  pocket: number | null;
  onAdd: (key: string) => void;
}) {
  const [kind, setKind] = useState(2);
  const [special, setSpecial] = useState('');
  const specials = useMemo(() => ROULETTE_BETS.filter((b) => b.numbers.length === kind), [kind]);
  const all: Bets = { ...placed };
  for (const [k, v] of Object.entries(bets)) all[k] = (all[k] ?? 0) + v;
  const add = onAdd;
  // `col`, `row` : place sur le tapis couché des grands écrans (sur téléphone, le tapis est debout).
  const cell = (
    key: string,
    label: string,
    aria: string,
    cls: string,
    col: string,
    row: string,
  ) => (
    <button
      key={key}
      type="button"
      onClick={() => add(key)}
      disabled={disabled}
      style={{ '--col': col, '--row': row } as CSSProperties}
      aria-label={`${aria}${all[key] ? `, mise ${formatChips(all[key])}` : ''}`}
      className={`relative min-h-11 rounded text-sm lg:[grid-column:var(--col)] lg:[grid-row:var(--row)] font-bold ${cls} ${
        pocket !== null && ROULETTE_BETS.find((b) => b.key === key)?.numbers.includes(pocket)
          ? 'ring-4 ring-brass'
          : ''
      }`}
    >
      {label}
      {all[key] ? (
        <span
          className={`absolute -right-1.5 -top-1.5 z-10 grid h-6 min-w-6 place-items-center rounded-full border-2 border-dashed border-wood bg-brass px-1 text-[11px] text-ink`}
          aria-hidden
        >
          {all[key] >= 1000 ? `${Math.round(all[key] / 100) / 10}k` : all[key]}
        </span>
      ) : null}
    </button>
  );

  return (
    <>
      <div
        className="felt grid grid-cols-3 gap-1 p-2 lg:grid-cols-[repeat(14,minmax(0,1fr))] lg:auto-rows-[52px] lg:p-3"
        role="group"
        aria-label="Tapis"
      >
        {cell(
          keyOf('Plein 0'),
          '0',
          'Plein 0',
          'col-span-3 bg-felt-dark text-white',
          '1',
          '1 / span 3',
        )}
        {Array.from({ length: 36 }, (_, i) => i + 1).map((n) =>
          cell(
            String(n),
            String(n),
            `Plein ${n} ${RED_NUMBERS.has(n) ? 'rouge' : 'noir'}`,
            RED_NUMBERS.has(n) ? 'bg-brick text-white' : 'bg-ink text-white',
            String(1 + Math.ceil(n / 3)),
            String(3 - ((n - 1) % 3)),
          ),
        )}
        {OUTSIDE.columns.map((c, i) =>
          cell(c.key, c.label, c.aria, 'bg-felt-dark text-white', '14', String(3 - i)),
        )}
        {OUTSIDE.dozens.map((c, i) =>
          cell(c.key, c.label, c.aria, 'bg-felt-dark text-white', `${2 + 4 * i} / span 4`, '4'),
        )}
        {OUTSIDE.evens.map((c, i) =>
          cell(
            c.key,
            c.label,
            c.aria,
            c.label === 'Rouge'
              ? 'bg-brick text-white'
              : c.label === 'Noir'
                ? 'bg-ink text-white'
                : 'bg-felt-dark text-white',
            `${2 + 2 * i} / span 2`,
            '5',
          ),
        )}
      </div>

      <details className="card-sm px-4 py-1">
        <summary className="cursor-pointer py-2.5 font-bold">Mises spéciales</summary>
        <div className="mt-2 flex flex-col gap-2">
          <label htmlFor="rs-kind" className="text-sm font-medium">
            Type
          </label>
          <select
            id="rs-kind"
            className="field"
            value={kind}
            onChange={(e) => {
              setKind(Number(e.target.value));
              setSpecial('');
            }}
          >
            {SPECIAL_KINDS.map((k) => (
              <option key={k.size} value={k.size}>
                {k.label}
              </option>
            ))}
          </select>
          <label htmlFor="rs-nums" className="text-sm font-medium">
            Numéros
          </label>
          <select
            id="rs-nums"
            className="field"
            value={special}
            onChange={(e) => setSpecial(e.target.value)}
          >
            <option value="">Choisir…</option>
            {specials.map((b) => (
              <option key={b.key} value={b.key}>
                {b.numbers
                  .slice()
                  .sort((a, z) => a - z)
                  .join(' · ')}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn"
            disabled={!special || disabled}
            onClick={() => special && add(special)}
          >
            Poser {formatChips(chip)}
          </button>
          <ul className="text-sm">
            {Object.entries(all)
              .filter(([k]) => k.includes('-') && k.split('-').length <= 6)
              .map(([k, v]) => (
                <li key={k}>
                  {ROULETTE_BETS.find((b) => b.key === k)?.label} : {formatChips(v)}
                </li>
              ))}
          </ul>
        </div>
      </details>
    </>
  );
}

/** Derniers numéros sortis. */
export function RouletteHistory({ history }: { history: number[] }) {
  if (!history.length) return null;
  return (
    <div>
      <h2 className="mb-1 text-sm font-bold">Derniers numéros</h2>
      <ol className="flex flex-wrap gap-1" aria-label="Derniers numéros sortis">
        {history.map((n, i) => (
          <li
            key={i}
            className={`grid h-8 w-8 place-items-center rounded text-sm font-bold text-white ${
              n === 0 ? 'bg-felt-dark' : RED_NUMBERS.has(n) ? 'bg-brick' : 'bg-ink'
            }`}
          >
            {n}
          </li>
        ))}
      </ol>
    </div>
  );
}
