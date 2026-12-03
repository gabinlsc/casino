import { Gauge, Histogram, Registry, collectDefaultMetrics } from 'prom-client';

/** Sondes lues à chaque collecte de /metrics (jauges « instantanées »). */
export interface MetricProbes {
  online?: () => number;
  redisUp?: () => boolean;
}

/**
 * Métriques Prometheus. Un registre PAR instance (pas de global) : les tests peuvent créer plusieurs applications
 * sans collision de noms. Toutes les métriques sont préfixées `casino_`.
 */
export class Metrics {
  readonly registry = new Registry();
  private readonly http: Histogram<'method' | 'route' | 'status'>;
  private probes: MetricProbes = {};

  constructor() {
    collectDefaultMetrics({ register: this.registry, prefix: 'casino_' });
    this.http = new Histogram({
      name: 'casino_http_request_duration_seconds',
      help: 'Durée des requêtes HTTP',
      labelNames: ['method', 'route', 'status'],
      buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
      registers: [this.registry],
    });
    const probes = () => this.probes;
    const gauge = (name: string, help: string, read: () => number) =>
      new Gauge({
        name,
        help,
        registers: [this.registry],
        collect() {
          this.set(read());
        },
      });
    gauge('casino_ws_clients', 'Clients temps réel connectés', () => probes().online?.() ?? 0);
    gauge('casino_redis_up', 'Redis joignable (1) ou non (0)', () =>
      probes().redisUp?.() ? 1 : 0,
    );
  }

  bind(probes: MetricProbes): void {
    this.probes = { ...this.probes, ...probes };
  }

  observeHttp(method: string, route: string, status: number, seconds: number): void {
    this.http.observe({ method, route, status: String(status) }, seconds);
  }

  render(): Promise<string> {
    return this.registry.metrics();
  }
}

const PRIVATE = [
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^::1$/,
  /^fc/i,
  /^fd/i,
  /^::ffff:(127|10|192\.168)\./,
];
/** Vrai pour une adresse du réseau privé (Prometheus dans Docker, sonde locale). */
export const isPrivateIp = (ip: string): boolean => PRIVATE.some((re) => re.test(ip));
