import { createPool } from '../db/pool';
import { auditLedger } from '../wallet/audit';

/**
 * `node dist/audit.js` (ou `deploy.sh audit`) : audit complet du grand livre, en lecture seule.
 * Code de sortie 0 si tout est cohérent, 1 sinon.
 */
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL manquant');
  process.exit(2);
}
const pool = createPool(url);
try {
  const a = await auditLedger(pool);
  console.log(JSON.stringify(a, null, 2));
  console.log(
    a.ok
      ? `Grand livre cohérent : ${a.issued} jetons en circulation.`
      : 'ANOMALIE dans le grand livre : voir le détail ci-dessus.',
  );
  process.exitCode = a.ok ? 0 : 1;
} finally {
  await pool.end();
}
