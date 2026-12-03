import type { Metadata } from 'next';
import Link from 'next/link';
import { Verifier } from './verifier';

export const metadata: Metadata = {
  title: 'Vérifier une partie · CASINO',
  description:
    'Recalculez dans votre navigateur le résultat de n’importe quelle partie du casino à partir des graines publiées.',
};

export default function VerifierPage() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-10">
      <Link href="/" className="font-display font-bold underline">
        ← Retour au casino
      </Link>
      <h1 className="text-3xl sm:text-4xl">
        <span className="hl">Vérifier une partie</span>
      </h1>
      <section className="card flex flex-col gap-3 p-4" aria-labelledby="comment">
        <h2 id="comment" className="text-xl">
          Comment ça marche
        </h2>
        <ol className="list-decimal space-y-1 pl-5">
          <li>
            Avant ta mise, le casino publie l’<strong>empreinte</strong> (SHA-256) de sa graine
            secrète. Il ne peut donc plus la changer.
          </li>
          <li>
            Le tirage est calculé à partir de cette graine, de <strong>ta graine client</strong>{' '}
            (que tu peux changer à tout moment) et du <strong>nonce</strong> (numéro de la partie) :
            HMAC-SHA256(graine serveur, « graine client:nonce:curseur »).
          </li>
          <li>
            Quand tu changes de graine, l’ancienne est <strong>révélée</strong> : colle-la ici, le
            calcul est refait dans ton navigateur, sans rien demander au serveur.
          </li>
        </ol>
        <p className="text-sm">
          Tables partagées (roulette en direct, crash, poker…) : la graine client est publique (
          <code>jeu-numéro de manche</code>) et le nonce vaut 0.
        </p>
      </section>
      <Verifier />
    </main>
  );
}
