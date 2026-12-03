import pg from 'pg';

/**
 * bigint (int8) -> number : les montants de jetons et les identifiants restent des entiers exacts tant qu'ils sont
 * sous 2^53 (le barème les borne bien en deçà) ; au-delà, on refuse plutôt que d'arrondir en silence.
 */
pg.types.setTypeParser(pg.types.builtins.INT8, (v: string): number => {
  const n = Number(v);
  if (!Number.isSafeInteger(n)) throw new RangeError(`entier hors de la plage sûre : ${v}`);
  return n;
});

export type Db = Pick<pg.Pool, 'query' | 'connect'>;

export function createPool(connectionString: string): pg.Pool {
  const pool = new pg.Pool({
    connectionString,
    max: 10,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
  });
  // Une erreur sur un client inactif ne doit pas faire tomber le process.
  pool.on('error', (err) => console.error('[pg] erreur client inactif :', err.message));
  return pool;
}
