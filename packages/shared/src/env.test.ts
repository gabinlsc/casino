import { describe, expect, it } from 'vitest';
import { EnvError, parseServerEnv } from './env';

const base = {
  DATABASE_URL: 'postgres://u:p@localhost:5432/casino',
  REDIS_URL: 'redis://localhost:6379',
  SESSION_SECRET: 'x'.repeat(32),
};

describe('parseServerEnv', () => {
  it('applique les valeurs par défaut', () => {
    const env = parseServerEnv(base);
    expect(env.NODE_ENV).toBe('development');
    expect(env.SERVER_PORT).toBe(3001);
    expect(env.PUBLIC_URL).toBe('http://localhost:3000');
    expect(env.PROFILES_URL).toBeUndefined();
    expect(env.RESULTS_FILE).toBeUndefined();
    expect(env.METRICS_TOKEN).toBeUndefined();
  });

  it('traite les chaînes vides comme absentes', () => {
    const env = parseServerEnv({ ...base, PROFILES_URL: '', RESULTS_FILE: '', METRICS_TOKEN: '' });
    expect(env.PROFILES_URL).toBeUndefined();
    expect(env.RESULTS_FILE).toBeUndefined();
    expect(env.METRICS_TOKEN).toBeUndefined();
  });

  it('accepte une configuration complète', () => {
    const env = parseServerEnv({
      ...base,
      NODE_ENV: 'production',
      SERVER_PORT: '4000',
      PROFILES_URL: 'http://profiles:3301',
      RESULTS_FILE: '/data/results.jsonl',
      METRICS_TOKEN: 'y'.repeat(16),
    });
    expect(env.SERVER_PORT).toBe(4000);
    expect(env.PROFILES_URL).toBe('http://profiles:3301');
  });

  it('refuse une configuration invalide avec un message lisible', () => {
    expect(() => parseServerEnv({ ...base, SESSION_SECRET: 'court' })).toThrow(EnvError);
    expect(() => parseServerEnv({ ...base, DATABASE_URL: 'mysql://x' })).toThrow(/DATABASE_URL/);
    expect(() => parseServerEnv({ ...base, REDIS_URL: 'http://x' })).toThrow(/REDIS_URL/);
    expect(() => parseServerEnv({ ...base, PROFILES_URL: 'ftp://x' })).toThrow(/PROFILES_URL/);
    try {
      parseServerEnv({});
    } catch (e) {
      expect(e).toBeInstanceOf(EnvError);
      expect((e as EnvError).issues.length).toBeGreaterThanOrEqual(3);
    }
  });
});
