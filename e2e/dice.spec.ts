import { expect, test, type Page } from '@playwright/test';
import { audit, expectNoHorizontalScroll, watchPage } from './helpers';

const uniq = () => Math.random().toString(36).slice(2, 8);

async function enter(page: Page): Promise<void> {
  await page.goto('/');
  const entry = page.getByRole('region', { name: 'Entrer au casino' });
  await entry.getByLabel('Pseudo (facultatif)').fill(`Des${uniq()}`);
  await entry.getByLabel(/J’ai 18 ans ou plus/).check();
  await entry.getByRole('button', { name: 'Entrer en invité' }).click();
  await expect(page.getByTestId('balance')).toHaveText('5 000');
}

const chips = async (page: Page) =>
  Number((await page.getByTestId('game-balance').textContent())!.replace(/\s/g, ''));

test('dés : tutoriel, chance, mise, lancer, solde exact', async ({ page }) => {
  const problems = watchPage(page);
  await enter(page);
  await page.getByRole('link', { name: 'Dés', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Dés' })).toBeVisible();
  const tuto = page.getByRole('region', { name: 'Tutoriel' });
  await expect(tuto).toContainText('étape 1 sur 4');
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  await tuto.getByRole('button', { name: 'Suivant' }).click();

  // Chance précise au centième : 20 % → ×4,95.
  const chance = page.getByLabel('Chance (%)');
  await chance.fill('20');
  await chance.blur();
  await expect(page.getByText(/Chance de gagner : 20,00 % · gain ×4,95/)).toBeVisible();
  await expect(tuto).toContainText('étape 3 sur 4');
  await page.getByRole('button', { name: 'Plus de' }).click();
  await expect(page.getByText(/au moins 80,00/)).toBeVisible();

  // Mise : moitié, double, maximum, saisie.
  const amount = page.getByRole('spinbutton', { name: 'Mise' });
  await amount.fill('40');
  await page.getByRole('button', { name: 'Diviser la mise par deux' }).click();
  await expect(amount).toHaveValue('20');
  await page.getByRole('button', { name: 'Mise maximale' }).click();
  await expect(amount).toHaveValue('5000');
  await amount.fill('100');
  await expect(page.getByText(/si je gagne : 495/)).toBeVisible();

  let expected = 5_000;
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: 'Lancer · 100' }).click();
    const result = page.getByTestId('dice-result').locator('.sr-only');
    await expect(result).toHaveText(/^Tirage /, { timeout: 5_000 });
    const t = (await result.textContent())!;
    const roll = Number(t.match(/Tirage ([\d,]+)/)![1]!.replace(',', '.'));
    expect(t.includes('gagné')).toBe(roll >= 80);
    expected += (t.includes('gagné') ? 495 : 0) - 100;
    await expect.poll(() => chips(page)).toBe(expected);
    await expect(
      page.getByRole('list', { name: 'Derniers tirages' }).getByRole('listitem'),
    ).toHaveCount(i + 1);
  }
  expect(await chips(page)).toBe(expected);
  await expect(tuto).toContainText('étape 4 sur 4');
  await expect(page.getByText(/Dernière partie n° 2/)).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});

test('dés : entraînement, mouvement réduit', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await enter(page);
  await page.goto('/jeux/dice');
  await page
    .getByRole('region', { name: 'Tutoriel' })
    .getByRole('button', { name: 'Fermer le tutoriel' })
    .click();
  await page.getByLabel(/Entraînement \(5 parties gratuites\)/).check();
  for (let i = 0; i < 5; i++) {
    await page.getByRole('button', { name: 'Lancer · 10' }).click();
    await expect(
      page.getByRole('list', { name: 'Derniers tirages' }).getByRole('listitem'),
    ).toHaveCount(i + 1);
  }
  await expect(page.getByLabel(/Entraînement \(0 partie/)).toBeDisabled();
  await expect(page.getByTestId('game-balance')).toHaveText('5 000');
});
