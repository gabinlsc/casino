/** Contrat de GET /api/health, partagé entre serveur, site, healthchecks et la sonde de status.glsc.fr. */
export interface HealthResponse {
  /** `degraded` : le serveur répond mais une dépendance est indisponible. */
  status: 'ok' | 'degraded';
  uptimeSeconds: number;
  version: string;
  services: { db: 'up' | 'down'; redis: 'up' | 'down' };
}
