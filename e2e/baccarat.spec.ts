import { expect, test, type Page } from '@playwright/test';
import { audit, expectNoHorizontalScroll, watchPage } from './helpers';

const uniq = () => Math.random().toString(36).slice(2, 8);

async function enter(page: Page): Promise<void> {
  await page.goto('/');
  const entry = page.getByRole('region', { name: 'Entrer au casino' });
  await entry.getByLabel('Pseudo (facultatif)').fill(`Bac${uniq()}`);
  await entry.getByLabel(/J’ai 18 ans ou plus/).check();
  await entry.getByRole('button', { name: 'Entrer en invité' }).click();
  await expect(page.getByTestId('balance')).toHaveText('5 000');
}

const chips = async (page: Page) =>
  Number((await page.getByTestId('game-balance').textContent())!.replace(/\s/g, ''));
const result = (page: Page) => page.getByTestId('bac-result').filter({ hasText: /gagne|Égalité/ });

test('baccarat : tutoriel, mises, distribution, solde exact', async ({ page }) => {
  const problems = watchPage(page);
  await enter(page);
  await page.getByRole('link', { name: 'Baccarat' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Baccarat' })).toBeVisible();
  const tuto = page.getByRole('region', { name: 'Tutoriel' });
  await expect(tuto).toContainText('étape 1 sur 4');
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  await tuto.getByRole('button', { name: 'Suivant' }).click();

  // Banque : un multiple de 20 est exigé.
  await page.getByRole('button', { name: 'Jeton de 10', exact: true }).click();
  await page.getByRole('button', { name: /^Banque, 0,95 pour 1/ }).click();
  await expect(page.getByRole('status').filter({ hasText: /multiple de 20/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Distribuer · 10' })).toBeDisabled();
  await page.getByRole('button', { name: /^Banque, 0,95 pour 1/ }).click();
  await expect(page.getByRole('status').filter({ hasText: /multiple de 20/ })).toBeHidden();
  await expect(tuto).toContainText('étape 3 sur 4');
  await page.getByRole('button', { name: /^Égalité, 8 pour 1/ }).click();
  await page.getByRole('button', { name: 'Distribuer · 30' }).click();
  await expect(result(page)).toBeVisible({ timeout: 10_000 });
  await expect(tuto).toContainText('étape 4 sur 4');
  const t = (await result(page).textContent())!;
  const back = t.includes('rendu') ? Number(t.split('rendu')[1]!.replace(/\D/g, '')) : 0;
  expect(await chips(page)).toBe(5_000 - 30 + back);
  await expect(
    page.getByRole('list', { name: 'Derniers résultats' }).getByRole('listitem'),
  ).toHaveCount(1);
  await expect(page.getByText(/Dernière partie n° 0/)).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  await page.getByRole('button', { name: 'Rejouer la mise' }).click();
  await expect(page.getByRole('button', { name: 'Distribuer · 30' })).toBeEnabled();
  expect(problems).toEqual([]);
});

test('baccarat : entraînement, mouvement réduit', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await enter(page);
  await page.goto('/jeux/baccarat');
  await page
    .getByRole('region', { name: 'Tutoriel' })
    .getByRole('button', { name: 'Fermer le tutoriel' })
    .click();
  await page.getByLabel(/Entraînement \(5 parties gratuites\)/).check();
  for (let i = 0; i < 5; i++) {
    await page.getByRole('button', { name: /^Joueur, 1 pour 1/ }).click();
    await page.getByRole('button', { name: 'Distribuer · 20' }).click();
    await expect(
      page.getByRole('list', { name: 'Derniers résultats' }).getByRole('listitem'),
    ).toHaveCount(i + 1);
  }
  await expect(page.getByLabel(/Entraînement \(0 partie/)).toBeDisabled();
  await expect(page.getByTestId('game-balance')).toHaveText('5 000');
});
