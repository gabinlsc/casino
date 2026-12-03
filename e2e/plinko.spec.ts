import { expect, test, type Page } from '@playwright/test';
import { audit, expectNoHorizontalScroll, watchPage } from './helpers';

const uniq = () => Math.random().toString(36).slice(2, 8);

async function enter(page: Page): Promise<void> {
  await page.goto('/');
  const entry = page.getByRole('region', { name: 'Entrer au casino' });
  await entry.getByLabel('Pseudo (facultatif)').fill(`Pli${uniq()}`);
  await entry.getByLabel(/J’ai 18 ans ou plus/).check();
  await entry.getByRole('button', { name: 'Entrer en invité' }).click();
  await expect(page.getByTestId('balance')).toHaveText('5 000');
}

const chips = async (page: Page) =>
  Number((await page.getByTestId('game-balance').textContent())!.replace(/\s/g, ''));

test('plinko : tutoriel, rangées, risque, billes, solde exact', async ({ page }) => {
  const problems = watchPage(page);
  await enter(page);
  await page.getByRole('link', { name: 'Plinko', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Plinko' })).toBeVisible();
  const tuto = page.getByRole('region', { name: 'Tutoriel' });
  await expect(tuto).toContainText('étape 1 sur 4');
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  await tuto.getByRole('button', { name: 'Suivant' }).click();

  await page.getByLabel(/Rangées/).fill('8');
  await expect(page.getByText('Rangées : 8')).toBeVisible();
  await expect(tuto).toContainText('étape 3 sur 4');
  await page.getByRole('button', { name: 'Élevé', exact: true }).click();
  await expect(page.getByText(/Bords : ×29 · retour de cette table : 99 %/)).toBeVisible();
  // Tableau des retours dans les règles : 27 valeurs, toutes entre 98,98 % et 99 %.
  const cells = page.getByRole('table', { name: 'Retour exact de chaque table' }).getByRole('cell');
  await expect(cells).toHaveCount(27);
  for (const t of await cells.allTextContents())
    expect(Number(t.replace(/[^\d,]/g, '').replace(',', '.'))).toBeGreaterThanOrEqual(98.98);

  await page.getByRole('spinbutton', { name: 'Mise' }).fill('100');
  let expected = 5_000;
  const result = page.getByTestId('plinko-result');
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: 'Lâcher la bille · 100' }).click();
    await expect(
      page.getByRole('list', { name: 'Dernières billes' }).getByRole('listitem'),
    ).toHaveCount(i + 1, { timeout: 5_000 });
    const t = (await result.textContent())!;
    const m = Number(t.match(/×([\d,]+)/)![1]!.replace(',', '.'));
    expect([29, 4.9, 1.12, 0.36, 0.2]).toContain(m);
    expected += Math.floor(100 * m + 1e-9) - 100;
    await expect.poll(() => chips(page)).toBe(expected);
  }
  await expect(page.getByLabel(/Rangées/)).toBeEnabled();
  await expect(tuto).toContainText('étape 4 sur 4');
  await expect(page.getByText(/Dernière partie n° 2/)).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});

test('plinko : plusieurs billes à la fois, entraînement, mouvement réduit', async ({ page }) => {
  await enter(page);
  await page.goto('/jeux/plinko');
  await page
    .getByRole('region', { name: 'Tutoriel' })
    .getByRole('button', { name: 'Fermer le tutoriel' })
    .click();
  // Trois billes lâchées sans attendre : elles tombent ensemble.
  const drop = page.getByRole('button', { name: 'Lâcher la bille · 10' });
  for (let i = 0; i < 3; i++) {
    await expect(drop).toBeEnabled();
    await drop.click();
  }
  await expect(page.getByLabel(/Rangées/)).toBeDisabled();
  await expect(
    page.getByRole('list', { name: 'Dernières billes' }).getByRole('listitem'),
  ).toHaveCount(3, { timeout: 8_000 });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await page.getByLabel(/Entraînement \(5 parties gratuites\)/).check();
  for (let i = 0; i < 5; i++) {
    await page.getByRole('button', { name: 'Lâcher la bille · 10' }).click();
    await expect(
      page.getByRole('list', { name: 'Dernières billes' }).getByRole('listitem'),
    ).toHaveCount(i + 1);
  }
  await expect(page.getByLabel(/Entraînement \(0 partie/)).toBeDisabled();
});
