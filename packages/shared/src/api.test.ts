import { describe, expect, it } from 'vitest';
import {
  adultSchema,
  deleteAccountSchema,
  guestSchema,
  limitSchema,
  pauseSchema,
  renameSchema,
  rotateSeedSchema,
} from './api';

describe('contrats de l’API', () => {
  it('entrée en invité : majorité obligatoire, pseudo facultatif', () => {
    expect(guestSchema.safeParse({ adult: true }).success).toBe(true);
    expect(guestSchema.safeParse({ adult: true, name: 'Ana' }).success).toBe(true);
    expect(guestSchema.safeParse({ adult: false }).success).toBe(false);
    expect(guestSchema.safeParse({ name: 'Ana' }).success).toBe(false);
    expect(guestSchema.safeParse({ adult: true, name: 'x'.repeat(41) }).success).toBe(false);
  });

  it('pause : 24 h ou 7 jours seulement', () => {
    expect(pauseSchema.parse({ kind: '24h' })).toEqual({ kind: '24h' });
    expect(pauseSchema.parse({ kind: '7d' })).toEqual({ kind: '7d' });
    expect(pauseSchema.safeParse({ kind: '1h' }).success).toBe(false);
  });

  it('limite quotidienne : une valeur du barème, ou aucune', () => {
    for (const minutes of [null, 30, 60, 120, 240])
      expect(limitSchema.parse({ minutes })).toEqual({ minutes });
    for (const minutes of [0, 45, 241, '30', undefined])
      expect(limitSchema.safeParse({ minutes }).success).toBe(false);
  });

  it('autres schémas', () => {
    expect(renameSchema.safeParse({ name: 'Bob' }).success).toBe(true);
    expect(adultSchema.safeParse({ adult: true }).success).toBe(true);
    expect(adultSchema.safeParse({}).success).toBe(false);
    expect(deleteAccountSchema.safeParse({ confirm: 'Bob' }).success).toBe(true);
    expect(deleteAccountSchema.safeParse({}).success).toBe(false);
  });
});

describe('équité : rotation de graine', () => {
  it('graine client facultative, au bon format', () => {
    expect(rotateSeedSchema.safeParse({}).success).toBe(true);
    expect(rotateSeedSchema.safeParse({ clientSeed: 'abc-DEF_9' }).success).toBe(true);
    expect(rotateSeedSchema.safeParse({ clientSeed: 'a b' }).success).toBe(false);
    expect(rotateSeedSchema.safeParse({ clientSeed: '' }).success).toBe(false);
  });
});
