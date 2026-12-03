import { expect, test, type Page } from '@playwright/test';
import { audit, expectNoHorizontalScroll, watchPage } from './helpers';

const uniq = () => Math.random().toString(36).slice(2, 8);

async function enter(page: Page): Promise<void> {
  await page.goto('/');
  const entry = page.getByRole('region', { name: 'Entrer au casino' });
  await entry.getByLabel('Pseudo (facultatif)').fill(`Min${uniq()}`);
  await entry.getByLabel(/J’ai 18 ans ou plus/).check();
  await entry.getByRole('button', { name: 'Entrer en invité' }).click();
  await expect(page.getByTestId('balance')).toHaveText('5 000');
}

const chips = async (page: Page) =>
  Number((await page.getByTestId('game-balance').textContent())!.replace(/\s/g, ''));
const tile = (page: Page, i: number) =>
  page.getByRole('button', {
    name: new RegExp(`^Case ligne ${Math.floor(i / 5) + 1}, colonne ${(i % 5) + 1},`),
  });

test('mines : découvrir, encaisser, perdre, solde exact', async ({ page }) => {
  const problems = watchPage(page);
  await enter(page);
  await page.getByRole('link', { name: 'Mines', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mines' })).toBeVisible();
  const tuto = page.getByRole('region', { name: 'Tutoriel' });
  await expect(tuto).toContainText('étape 1 sur 4');
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  await tuto.getByRole('button', { name: 'Suivant' }).click();

  // 1 mine : on découvre des cases jusqu'à 2 sûres (ou la mine), puis on encaisse.
  await page.getByRole('button', { name: '1 mine', exact: true }).click();
  await page.getByRole('spinbutton', { name: 'Mise' }).fill('100');
  await page.getByRole('button', { name: 'Miser · 100' }).click();
  await expect(tuto).toContainText('étape 3 sur 4');
  const result = page.getByTestId('mines-result');
  await expect(result).toContainText('×1,03');
  await expect(page.getByRole('button', { name: 'Encaisser', exact: true })).toBeDisabled();
  for (let i = 0; i < 25; i++) {
    await tile(page, i).click();
    await expect(tile(page, i)).toHaveAccessibleName(/diamant|mine/);
    if ((await result.textContent())!.match(/Mine !|2 cases sûres/)) break;
  }
  let expected = 5_000;
  if ((await result.textContent())!.includes('Mine !')) expected -= 100;
  else {
    // 2 cases sûres avec 1 mine : 0,99 × 300 / 276 → 107 jetons.
    await expect(page.getByRole('button', { name: 'Encaisser · 107' })).toBeEnabled();
    await page.getByRole('button', { name: 'Encaisser · 107' }).click();
    await expect(result).toHaveText('Encaissé ×1,08 : 107 jetons');
    expected += 7;
  }
  await expect.poll(() => chips(page)).toBe(expected);
  await expect(page.getByRole('button', { name: /, mine$/ })).toHaveCount(1);
  await expect(tuto).toContainText('étape 4 sur 4');

  // 24 mines : une case, presque sûrement une mine.
  await page.getByRole('button', { name: '24 mines' }).click();
  await page.getByRole('spinbutton', { name: 'Mise' }).fill('10');
  await page.getByRole('button', { name: 'Miser · 10' }).click();
  await tile(page, 12).click();
  await expect(result).toHaveText(/Mine ! Mise perdue|Encaissé ×24,75 : 247 jetons/);
  expected += (await result.textContent())!.includes('Mine') ? -10 : 237;
  await expect.poll(() => chips(page)).toBe(expected);
  await expect(
    page.getByRole('list', { name: 'Dernières parties' }).getByRole('listitem'),
  ).toHaveCount(2);
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});

test('mines : partie reprise au rechargement, case au hasard, entraînement', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await enter(page);
  await page.goto('/jeux/mines');
  await page
    .getByRole('region', { name: 'Tutoriel' })
    .getByRole('button', { name: 'Fermer le tutoriel' })
    .click();
  await page.getByLabel('Mines', { exact: true }).selectOption('2');
  await page.getByRole('button', { name: 'Miser · 10' }).click();
  await page.reload();
  // La partie reprend : la grille est jouable, la mise toujours engagée.
  await expect(page.getByRole('button', { name: 'Case au hasard' })).toBeVisible();
  await expect.poll(() => chips(page)).toBe(4_990);
  await page.getByRole('button', { name: 'Case au hasard' }).click();
  await expect(page.getByRole('button', { name: /, (diamant|mine)$/ }).first()).toBeVisible();
  const r = page.getByTestId('mines-result');
  if (!(await r.textContent())!.includes('Mine'))
    await page.getByRole('button', { name: /^Encaisser · / }).click();
  await expect(r).toHaveText(/Mine !|Encaissé/);

  await page.getByLabel(/Entraînement \(5 parties gratuites\)/).check();
  for (let i = 0; i < 5; i++) {
    await page.getByRole('button', { name: '24 mines' }).click();
    await page.getByRole('button', { name: 'Miser · 10' }).click();
    await tile(page, 0).click();
    await expect(
      page.getByRole('list', { name: 'Dernières parties' }).getByRole('listitem'),
    ).toHaveCount(i + 2);
  }
  await expect(page.getByLabel(/Entraînement \(0 partie/)).toBeDisabled();
});
