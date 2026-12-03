import { expect, test, type Page } from '@playwright/test';
import { audit, expectNoHorizontalScroll, watchPage } from './helpers';

const uniq = () => Math.random().toString(36).slice(2, 8);

async function enter(page: Page): Promise<void> {
  await page.goto('/');
  const entry = page.getByRole('region', { name: 'Entrer au casino' });
  await entry.getByLabel('Pseudo (facultatif)').fill(`Slot${uniq()}`);
  await entry.getByLabel(/J’ai 18 ans ou plus/).check();
  await entry.getByRole('button', { name: 'Entrer en invité' }).click();
  await expect(page.getByTestId('balance')).toHaveText('5 000');
}

const chips = async (page: Page) =>
  Number((await page.getByTestId('game-balance').textContent())!.replace(/\s/g, ''));
const resultLine = (page: Page) =>
  page.locator('[aria-live="polite"] p').filter({ hasText: /Gagné|Pas de gain/ });

test('machine à sous : tutoriel, mise par ligne, tours, solde exact', async ({ page }) => {
  const problems = watchPage(page);
  await enter(page);
  await page.getByRole('link', { name: 'Fruits Pop' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Fruits Pop' })).toBeVisible();
  const reels = page.getByTestId('reels');
  await expect(reels.getByRole('img')).toHaveCount(15);

  const tuto = page.getByRole('region', { name: 'Tutoriel' });
  await expect(tuto).toContainText('étape 1 sur 5');
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  await tuto.getByRole('button', { name: 'Suivant' }).click();
  await expect(tuto.getByRole('button', { name: 'À toi de jouer…' })).toBeDisabled();

  await page.getByRole('button', { name: '5', exact: true }).click();
  await expect(page.getByText('20 lignes × 5 = mise totale 100')).toBeVisible();
  await expect(tuto).toContainText('étape 3 sur 5');
  // La table des gains suit la mise : Étoile ×5 = 1 000 × 5.
  await expect(
    page
      .getByRole('row', { name: /Étoile \(joker\)/ })
      .getByRole('cell')
      .last(),
  ).toHaveText('5 000');

  await page.getByRole('button', { name: 'Lancer · 100' }).click();
  await expect(page.getByRole('button', { name: 'Les rouleaux tournent…' })).toBeDisabled();
  await expect(resultLine(page)).toBeVisible({ timeout: 15_000 });
  await expect(tuto).toContainText('étape 4 sur 5');
  const text = (await resultLine(page).textContent())!;
  const after = await chips(page);
  if (text.includes('Pas de gain')) expect(after).toBe(4_900);
  else expect(after).toBe(4_900 + Number(text.match(/Gagné ([\d\s ]+)/)![1]!.replace(/\D/g, '')));
  await expect(page.getByTestId('balance')).toHaveText(
    (await page.getByTestId('game-balance').textContent())!,
  );
  await expect(page.getByText(/Dernière partie n° 0/)).toBeVisible();
  await tuto.getByRole('button', { name: 'Suivant' }).click();
  await tuto.getByRole('button', { name: 'Terminer' }).click();

  // Quelques tours de plus : le solde affiché suit chaque résultat.
  for (let i = 0; i < 3; i++) {
    const before = await chips(page);
    await page.getByRole('button', { name: 'Lancer · 100' }).click();
    await expect(page.getByRole('button', { name: 'Lancer · 100' })).toBeEnabled({
      timeout: 30_000,
    });
    const t = (await resultLine(page).textContent())!;
    const won = t.includes('Gagné')
      ? Number(t.match(/Gagné ([\d\s ]+)/)![1]!.replace(/\D/g, ''))
      : 0;
    expect(await chips(page)).toBe(before - 100 + won);
  }
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});

test('machines à sous : les trois machines, entraînement, mouvement réduit', async ({ page }) => {
  const problems = watchPage(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await enter(page);
  for (const [id, name] of [
    ['slots-ocean', 'Océan'],
    ['slots-space', 'Cosmos'],
  ] as const) {
    await page.goto(`/jeux/${id}`);
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await page
      .getByRole('region', { name: 'Tutoriel' })
      .getByRole('button', { name: 'Fermer le tutoriel' })
      .click();
    await expect(page.getByRole('heading', { name: 'Les 20 lignes' })).toBeVisible();
    await expect(page.getByRole('img', { name: /^Ligne \d+ :/ })).toHaveCount(20);
    expect(await audit(page)).toEqual([]);
    await expectNoHorizontalScroll(page);
  }
  // Cosmos en entraînement : 5 tours gratuits, solde réel intact.
  await page.getByLabel(/Entraînement \(5 parties gratuites\)/).check();
  await expect(page.getByTestId('game-balance')).toHaveText('1 000');
  for (let i = 4; i >= 0; i--) {
    await page.getByRole('button', { name: 'Lancer · 20' }).click();
    await expect(resultLine(page)).toBeVisible();
    if (i > 0)
      await expect(page.getByLabel(new RegExp(`Entraînement \\(${i} partie`))).toBeChecked();
  }
  await expect(page.getByLabel(/Entraînement \(0 partie/)).toBeDisabled();
  await expect(page.getByTestId('game-balance')).toHaveText('5 000');
  expect(problems).toEqual([]);
});
