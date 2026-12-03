import { expect, test, type Page } from '@playwright/test';
import { audit, expectNoHorizontalScroll, watchPage } from './helpers';

const uniq = () => Math.random().toString(36).slice(2, 8);

async function enter(page: Page): Promise<void> {
  await page.goto('/');
  const entry = page.getByRole('region', { name: 'Entrer au casino' });
  await entry.getByLabel('Pseudo (facultatif)').fill(`Roue${uniq()}`);
  await entry.getByLabel(/J’ai 18 ans ou plus/).check();
  await entry.getByRole('button', { name: 'Entrer en invité' }).click();
  await expect(page.getByTestId('balance')).toHaveText('5 000');
}

const chips = async (page: Page) =>
  Number((await page.getByTestId('game-balance').textContent())!.replace(/\s/g, ''));
const MULTS: Record<string, number[]> = {
  Faible: [0, 1.2, 1.5],
  Moyen: [0, 1.5, 2, 4.8],
  Élevé: [0, 29.7],
};

test('roue : tutoriel, risques, tours, solde exact', async ({ page }) => {
  const problems = watchPage(page);
  await enter(page);
  await page.getByRole('link', { name: 'Roue', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Roue' })).toBeVisible();
  const tuto = page.getByRole('region', { name: 'Tutoriel' });
  await expect(tuto).toContainText('étape 1 sur 4');
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  await tuto.getByRole('button', { name: 'Suivant' }).click();

  const legend = page.getByRole('list', { name: 'Cases de la roue' });
  await expect(legend.getByRole('listitem')).toHaveCount(4);
  await page.getByRole('button', { name: 'Faible' }).click();
  await expect(tuto).toContainText('étape 3 sur 4');
  await expect(legend).toContainText('7 sur 10');

  await page.getByRole('spinbutton', { name: 'Mise' }).fill('20');
  let expected = 5_000;
  let n = 0;
  for (const risk of ['Faible', 'Moyen', 'Élevé']) {
    await page.getByRole('button', { name: risk, exact: true }).click();
    await page.getByRole('button', { name: 'Tourner · 20' }).click();
    const result = page.getByTestId('wheel-result');
    await expect(result).toHaveText(/^×/, { timeout: 6_000 });
    const m = Number((await result.textContent())!.match(/×([\d,]+)/)![1]!.replace(',', '.'));
    expect(MULTS[risk]).toContain(m);
    expected += Math.floor(20 * m + 1e-9) - 20;
    await expect.poll(() => chips(page)).toBe(expected);
    await expect(
      page.getByRole('list', { name: 'Derniers tours' }).getByRole('listitem'),
    ).toHaveCount(++n);
  }
  await expect(tuto).toContainText('étape 4 sur 4');
  await expect(page.getByText(/Dernière partie n° 2/)).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});

test('roue : entraînement, mouvement réduit', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await enter(page);
  await page.goto('/jeux/wheel');
  await page
    .getByRole('region', { name: 'Tutoriel' })
    .getByRole('button', { name: 'Fermer le tutoriel' })
    .click();
  await page.getByLabel(/Entraînement \(5 parties gratuites\)/).check();
  for (let i = 0; i < 5; i++) {
    await page.getByRole('button', { name: 'Tourner · 10' }).click();
    await expect(
      page.getByRole('list', { name: 'Derniers tours' }).getByRole('listitem'),
    ).toHaveCount(i + 1);
  }
  await expect(page.getByLabel(/Entraînement \(0 partie/)).toBeDisabled();
  await expect(page.getByTestId('game-balance')).toHaveText('5 000');
});
