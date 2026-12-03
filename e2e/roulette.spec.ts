import { expect, test, type Page } from '@playwright/test';
import { audit, expectNoHorizontalScroll, watchPage } from './helpers';

const uniq = () => Math.random().toString(36).slice(2, 8);

async function enter(page: Page): Promise<void> {
  await page.goto('/');
  const entry = page.getByRole('region', { name: 'Entrer au casino' });
  await entry.getByLabel('Pseudo (facultatif)').fill(`Rou${uniq()}`);
  await entry.getByLabel(/J’ai 18 ans ou plus/).check();
  await entry.getByRole('button', { name: 'Entrer en invité' }).click();
  await expect(page.getByTestId('balance')).toHaveText('5 000');
}

const balance = async (page: Page) =>
  Number((await page.getByTestId('game-balance').textContent())!.replace(/\s/g, ''));

test('roulette : tutoriel interactif, mises, lancer, solde', async ({ page }) => {
  const problems = watchPage(page);
  await enter(page);
  await page.getByRole('link', { name: 'Roulette européenne' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Roulette européenne' })).toBeVisible();

  const tuto = page.getByRole('region', { name: 'Tutoriel' });
  await expect(tuto).toContainText('étape 1 sur 5');
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  await tuto.getByRole('button', { name: 'Suivant' }).click();
  await expect(tuto.getByRole('button', { name: 'À toi de jouer…' })).toBeDisabled();

  await page.getByRole('button', { name: 'Jeton de 100' }).click();
  await page.getByRole('button', { name: 'Rouge', exact: true }).click();
  await expect(tuto).toContainText('étape 3 sur 5');
  await page.getByRole('button', { name: 'Plein 17 noir' }).click();
  await expect(page.getByRole('button', { name: 'Plein 17 noir, mise 100' })).toBeVisible();
  await expect(tuto).toContainText('étape 4 sur 5');

  // Mise spéciale : un carré.
  await page.getByText('Mises spéciales').click();
  await page.getByLabel('Type').selectOption('4');
  await page.getByLabel('Numéros').selectOption({ label: '0 · 1 · 2 · 3' });
  await page.getByRole('button', { name: 'Poser 100' }).click();
  await expect(page.getByText('Carré 0-1-2-3 : 100')).toBeVisible();

  await page.getByRole('button', { name: 'Lancer · 300' }).click();
  const result = page.locator('[aria-live="polite"] p').filter({ hasText: /gagné|perdu/ });
  await expect(result).toBeVisible({ timeout: 10_000 });
  await expect(tuto).toContainText('étape 5 sur 5');
  const text = (await result.textContent())!;
  const after = await balance(page);
  if (text.includes('perdu')) expect(after).toBe(4_700);
  else expect(after).toBeGreaterThan(4_700);
  await expect(page.getByTestId('balance')).toHaveText(
    (await page.getByTestId('game-balance').textContent())!,
  );
  await expect(page.getByText(/Dernière partie n° 0/)).toBeVisible();
  await tuto.getByRole('button', { name: 'Terminer' }).click();
  await expect(tuto).toBeHidden();

  // Rejouer la même mise.
  await page.getByRole('button', { name: 'Rejouer la mise' }).click();
  await expect(page.getByRole('button', { name: 'Lancer · 300' })).toBeEnabled();
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);

  // Le tutoriel ne revient pas tout seul.
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Roulette européenne' })).toBeVisible();
  await expect(tuto).toBeHidden();
  expect(problems).toEqual([]);
});

test('roulette : entraînement gratuit, solde réel intact', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await enter(page);
  await page.goto('/jeux/roulette');
  await page
    .getByRole('region', { name: 'Tutoriel' })
    .getByRole('button', { name: 'Fermer le tutoriel' })
    .click();
  const toggle = page.getByLabel(/Entraînement \(5 parties gratuites\)/);
  await toggle.check();
  await expect(page.getByTestId('game-balance')).toHaveText('1 000');
  for (let i = 4; i >= 0; i--) {
    await page.getByRole('button', { name: 'Noir', exact: true }).click();
    await page.getByRole('button', { name: 'Lancer · 10' }).click();
    await expect(
      page.locator('[aria-live="polite"] p').filter({ hasText: /gagné|perdu/ }),
    ).toBeVisible();
    if (i > 0)
      await expect(page.getByLabel(new RegExp(`Entraînement \\(${i} partie`))).toBeChecked();
  }
  // Plus de partie gratuite : retour au solde réel, intact.
  await expect(page.getByLabel(/Entraînement \(0 partie/)).not.toBeChecked();
  await expect(page.getByLabel(/Entraînement \(0 partie/)).toBeDisabled();
  await expect(page.getByTestId('game-balance')).toHaveText('5 000');
});

test('roulette sans compte : invitation à entrer', async ({ page }) => {
  await page.goto('/jeux/roulette');
  await expect(page.getByText('Pour jouer, entre d’abord au casino')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Règles' })).toBeVisible();
  expect(await audit(page)).toEqual([]);
});
