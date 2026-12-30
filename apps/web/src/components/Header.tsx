'use client';

import { CircleUserRound, Clock3 } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { formatChips } from '@/lib/format';
import { openPanel } from '@/lib/panels';
import { useCasino } from './CasinoProvider';
import { HomeLink } from './HomeLink';
import { SoundToggle } from './SoundToggle';

export function Header() {
  const { me } = useCasino();
  const user = me?.user;
  const path = usePathname();
  const nav = (href: string, label: string, short?: string) => (
    <Link
      href={href}
      aria-current={path === href ? 'page' : undefined}
      aria-label={label}
      className="btn btn-dark !px-2.5 min-[380px]:!px-3 lg:!px-4"
    >
      {short ? (
        <>
          <span className="lg:hidden">{short}</span>
          <span className="hidden lg:inline">{label}</span>
        </>
      ) : (
        label
      )}
    </Link>
  );
  return (
    <header className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-2 px-4 py-3">
      <HomeLink />
      <Link
        href="/"
        className="mr-auto inline-flex min-h-11 items-center px-1 text-xl sm:px-2 font-extrabold tracking-tight underline-offset-4 hover:underline sm:ml-2"
      >
        Casino
      </Link>
      {user && me.wallet && (
        <button
          className="btn btn-brass !px-2.5 sm:!px-3.5 md:order-2"
          onClick={() => openPanel('wallet')}
          aria-label={`Solde : ${formatChips(me.wallet.balance)} jetons. Ouvrir le portefeuille`}
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden focusable="false">
            <circle cx="12" cy="12" r="11" fill="#C23B28" />
            <circle
              cx="12"
              cy="12"
              r="9.2"
              fill="none"
              stroke="#FFF"
              strokeWidth="3.4"
              strokeDasharray="4.8 4.8"
            />
            <circle cx="12" cy="12" r="5" fill="#FFF" />
          </svg>
          <span data-testid="balance">{formatChips(me.wallet.balance)}</span>
        </button>
      )}
      {user && (
        <button
          className="btn btn-dark !px-3 md:order-3"
          onClick={() => openPanel('account')}
          aria-label={`Mon compte (${user.name})`}
          title="Mon compte"
        >
          <CircleUserRound className="h-5 w-5" strokeWidth={2.2} aria-hidden />
        </button>
      )}
      <nav
        aria-label="Principale"
        className="flex w-full gap-1.5 md:order-1 md:w-auto lg:mr-2 [&>*:last-child]:mr-auto md:[&>*:last-child]:mr-0"
      >
        {nav('/classements', 'Classements')}
        {nav('/defis', 'Défis et succès', 'Défis')}
        <span className="flex gap-1.5 md:hidden">
          <Tools user={!!user} />
        </span>
      </nav>
      <span className="hidden gap-2 md:order-4 md:flex">
        <Tools user={!!user} />
      </span>
    </header>
  );
}

function Tools({ user }: { user: boolean }) {
  return (
    <>
      {user && (
        <button
          className="btn btn-dark !px-3"
          onClick={() => openPanel('responsible')}
          aria-label="Jeu responsable"
          title="Jeu responsable"
        >
          <Clock3 className="h-5 w-5" strokeWidth={2.2} aria-hidden />
        </button>
      )}
      <SoundToggle />
    </>
  );
}
