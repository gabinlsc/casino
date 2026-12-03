import { createHash, createHmac } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { audit, expectNoHorizontalScroll, watchPage } from './helpers';

const SEED = '3f'.repeat(32);

test('« Vérifier une partie » recalcule le tirage dans le navigateur', async ({ page }) => {
  const problems = watchPage(page);
  await page.goto('/verifier');
  await expect(page.getByRole('heading', { name: 'Vérifier une partie' })).toBeVisible();
  expect(await audit(page)).toEqual([]);

  await page.getByLabel('Graine serveur révélée').fill('pas-hexa');
  await expect(page.getByRole('alert').filter({ hasText: '64 caractères' })).toBeVisible();

  await page.getByLabel('Graine serveur révélée').fill(SEED);
  await page.getByLabel('Graine client').fill('ma-graine');
  await page.getByLabel('Nonce').fill('7');
  const block = createHmac('sha256', SEED).update('ma-graine:7:0').digest();
  await expect(page.getByText(block.toString('hex'))).toBeVisible();
  const ints = Array.from({ length: 8 }, (_, i) => block.readUInt32BE(i * 4)).join(' ');
  await expect(page.getByText(ints)).toBeVisible();

  const hash = createHash('sha256').update(SEED).digest('hex');
  await page.getByLabel(/Empreinte publiée/).fill(hash);
  await expect(page.getByText('✓ La graine correspond')).toBeVisible();
  await page.getByLabel(/Empreinte publiée/).fill('0'.repeat(64));
  await expect(page.getByText('✗ La graine NE correspond PAS')).toBeVisible();

  await page.getByLabel('Jeu').selectOption('cartes');
  await expect(page.getByText(/^([2-9TJQKA][cdhs] ){51}[2-9TJQKA][cdhs]$/)).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});

test('préremplissage par l’adresse', async ({ page }) => {
  await page.goto(`/verifier?serveur=${SEED}&client=abc&nonce=2`);
  const block = createHmac('sha256', SEED).update('abc:2:0').digest('hex');
  await expect(page.getByText(block)).toBeVisible();
});
