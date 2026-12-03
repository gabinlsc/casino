'use client';

import { CircleUserRound, Clock3, Coins, Gift, Trophy } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { formatChips } from '@/lib/format';
import { openPanel } from '@/lib/panels';
import { useCasino } from './CasinoProvider';
import { SoundToggle } from './SoundToggle';

export function Header() {
  const { me } = useCasino();
  const user = me?.user;
  const path = usePathname();
  const nav = (href: string, label: string, Icon: typeof Trophy) => (
    <Link
      href={href}
      aria-current={path === href ? 'page' : undefined}
      className={`btn !min-h-9 !px-3 !py-1 text-sm ${path === href ? 'btn-ink' : ''}`}
    >
      <Icon className="h-4 w-4" strokeWidth={3} aria-hidden />
      {label}
    </Link>
  );
  return (
    <>
      <header className="mx-auto flex w-full max-w-5xl items-center gap-2 px-4 py-3">
        <Link href="/" className="mr-auto font-display text-2xl font-bold uppercase sm:text-3xl">
          <span className="hl">Casino</span>
        </Link>
        {user && me.wallet && (
          <button
            className="btn btn-banana !px-3"
            onClick={() => openPanel('wallet')}
            aria-label={`Solde : ${formatChips(me.wallet.balance)} jetons. Ouvrir le portefeuille`}
          >
            <Coins className="h-4 w-4" strokeWidth={3} aria-hidden />
            <span data-testid="balance">{formatChips(me.wallet.balance)}</span>
          </button>
        )}
        {user && (
          <>
            <button
              className="btn !px-3"
              onClick={() => openPanel('responsible')}
              aria-label="Jeu responsable"
              title="Jeu responsable"
            >
              <Clock3 className="h-4 w-4" strokeWidth={3} aria-hidden />
            </button>
            <button
              className="btn !px-3"
              onClick={() => openPanel('account')}
              aria-label={`Mon compte (${user.name})`}
              title="Mon compte"
            >
              <CircleUserRound className="h-4 w-4" strokeWidth={3} aria-hidden />
            </button>
          </>
        )}
        <SoundToggle />
      </header>
      <nav aria-label="Principale" className="mx-auto flex w-full max-w-5xl flex-wrap gap-2 px-4">
        {nav('/classements', 'Classements', Trophy)}
        {nav('/defis', 'Défis et succès', Gift)}
      </nav>
    </>
  );
}
