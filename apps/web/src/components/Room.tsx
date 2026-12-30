/** Le chat du quartier, croupier de la salle : visière verte sur les yeux, pattes sur la table. */
export function Croupier({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 220 190" aria-hidden focusable="false">
      <CatShape />
    </svg>
  );
}

function CatShape() {
  return (
    <>
      <path fill="#0D0F14" d="M26 190C22 140 58 118 110 118C162 118 198 140 194 190Z" />
      <path
        fill="#0D0F14"
        d="M52 8C50 4 56 1 60 4L92 26H128L160 4C164 1 170 4 168 8L176 62C182 104 154 134 110 134C66 134 38 104 44 62Z"
      />
      <g className="wink" fill="#FFD25E">
        <ellipse cx="82" cy="90" rx="12" ry="13" />
        <ellipse cx="138" cy="90" rx="12" ry="13" />
      </g>
      <ellipse cx="82" cy="90" rx="3.5" ry="11" fill="#0D0F14" />
      <ellipse cx="138" cy="90" rx="3.5" ry="11" fill="#0D0F14" />
      <path fill="#E79A8C" d="M103 106h14l-7 8Z" />
      <path fill="#EFBE4F" d="M40 34Q110 12 180 34L182 56Q110 32 38 56Z" />
      <path
        fill="#2FA374"
        d="M30 48Q110 20 190 48C206 62 204 82 190 94Q110 52 30 94C16 82 14 62 30 48Z"
      />
      <path fill="#FFF" fillOpacity=".22" d="M30 66C34 58 48 51 66 47L60 60C46 64 36 70 30 78Z" />
    </>
  );
}

const chipStack = (x: number, y: number, n: number, color: string, edge: string) =>
  Array.from({ length: n }, (_, i) => (
    <g key={`${x}-${i}`} transform={`translate(${x} ${y - i * 11})`}>
      <path fill={color} d="M-30 0v9c0 7 13 12 30 12s30-5 30-12V0Z" />
      <path fill={edge} d="M-9 11h18v10q-9 1-18 0ZM-30 3l9 6v8q-8-3-9-8ZM30 3l-9 6v8q8-3 9-8Z" />
      <ellipse rx="30" ry="12" fill={color} />
      {i === n - 1 && <ellipse rx="19" ry="7" fill={edge} />}
    </g>
  ));

const card = (x: number, y: number, angle: number, rank: string, suit: string, red: boolean) => (
  <g transform={`translate(${x} ${y}) rotate(${angle})`} key={rank + suit}>
    <rect x="-32" y="-46" width="64" height="92" rx="6" fill="#FFF" />
    <g fill={red ? '#C23B28' : '#16213F'} fontWeight="800" fontFamily="Onest, sans-serif">
      <text x="-26" y="-22" fontSize="22">
        {rank}
      </text>
      <text x="0" y="26" fontSize="44" textAnchor="middle">
        {suit}
      </text>
    </g>
  </g>
);

/** La salle, la nuit : une lampe, une table, et quelqu'un pour distribuer. */
export function Room({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 760 540" aria-hidden focusable="false">
      <path fill="#EFBE4F" fillOpacity=".12" d="M286 122H474L738 430H22Z" />
      <path fill="#EFBE4F" fillOpacity=".12" d="M330 122H430L590 430H170Z" />
      <path fill="#EFBE4F" d="M376 0h8v44h-8z" />
      <path fill="#2FA374" d="M268 122C274 66 322 38 380 38S486 66 492 122Z" />
      <path fill="#1F7D58" d="M268 122C274 66 322 38 380 38C340 52 318 82 316 122Z" />
      <path fill="#FFF3C9" d="M330 122a50 22 0 0 0 100 0Z" />
      <path fill="#EFBE4F" d="M260 116h240v12H260z" />

      <svg x="238" y="160" width="284" height="245" viewBox="0 0 220 190">
        <CatShape />
      </svg>

      <path fill="#55301B" d="M22 418v32c0 52 160 88 358 88s358-36 358-88v-32Z" />
      <ellipse cx="380" cy="418" rx="358" ry="96" fill="#7A4425" />
      <ellipse cx="380" cy="414" rx="332" ry="82" fill="#17624A" />
      <ellipse cx="380" cy="412" rx="240" ry="56" fill="#1C6E53" />
      <g fill="#0D0F14">
        <path d="M262 366c0-20 16-34 34-34s34 14 34 34c0 14-14 22-34 22s-34-8-34-22Z" />
        <path d="M430 366c0-20 16-34 34-34s34 14 34 34c0 14-14 22-34 22s-34-8-34-22Z" />
      </g>
      {card(540, 408, 12, 'A', '♥', true)}
      {card(592, 420, 26, 'R', '♠', false)}
      {chipStack(166, 440, 5, '#C23B28', '#FBF5E8')}
      {chipStack(112, 420, 3, '#EFBE4F', '#7A4425')}
      {chipStack(232, 462, 2, '#2F62A8', '#FBF5E8')}
      <g transform="translate(396 446) rotate(-10)">
        <rect x="-19" y="-19" width="38" height="38" rx="7" fill="#C23B28" />
        <g fill="#FFF">
          <circle cx="-9" cy="-9" r="4" />
          <circle cx="0" cy="0" r="4" />
          <circle cx="9" cy="9" r="4" />
        </g>
      </g>
      <g transform="translate(444 462) rotate(16)">
        <rect x="-19" y="-19" width="38" height="38" rx="7" fill="#C23B28" />
        <g fill="#FFF">
          <circle cx="-9" cy="-9" r="4" />
          <circle cx="9" cy="-9" r="4" />
          <circle cx="-9" cy="9" r="4" />
          <circle cx="9" cy="9" r="4" />
        </g>
      </g>
    </svg>
  );
}
