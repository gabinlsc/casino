import { expect, test, type Page } from '@playwright/test';
import { audit, expectNoHorizontalScroll, watchPage } from './helpers';

const uniq = () => Math.random().toString(36).slice(2, 8);

async function enter(page: Page): Promise<void> {
  await page.goto('/');
  const entry = page.getByRole('region', { name: 'Entrer au casino' });
  await entry.getByLabel('Pseudo (facultatif)').fill(`Vp${uniq()}`);
  await entry.getByLabel(/J’ai 18 ans ou plus/).check();
  await entry.getByRole('button', { name: 'Entrer en invité' }).click();
  await expect(page.getByTestId('balance')).toHaveText('5 000');
}

const chips = async (page: Page) =>
  Number((await page.getByTestId('game-balance').textContent())!.replace(/\s/g, ''));
const result = (page: Page) =>
  page.locator('[aria-live="polite"]').filter({ hasText: /Pas de combinaison payante| : \d/ });

test('vidéo poker : tutoriel, donne, conseil, garder, tirer, solde exact', async ({ page }) => {
  const problems = watchPage(page);
  await enter(page);
  await page.getByRole('link', { name: 'Vidéo poker' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Vidéo poker' })).toBeVisible();
  const tuto = page.getByRole('region', { name: 'Tutoriel' });
  await expect(tuto).toContainText('étape 1 sur 4');
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  await tuto.getByRole('button', { name: 'Suivant' }).click();

  await page.getByRole('button', { name: '25', exact: true }).click();
  await expect(page.getByRole('row', { name: /Quinte flush royale/ })).toContainText('20 000');
  await page.getByRole('button', { name: 'Distribuer · 25' }).click();
  await expect(tuto).toContainText('étape 3 sur 4');
  const cards = page.getByRole('group', { name: 'Tes cartes' }).getByRole('button');
  await expect(cards).toHaveCount(5);
  await expect(cards.first()).toBeEnabled();

  // Conseil : met en évidence le meilleur choix ; on le suit.
  await page.getByRole('button', { name: 'Conseil' }).click();
  const tip = page.getByText(/^Meilleur choix :/);
  await expect(tip).toBeVisible();
  const text = (await tip.textContent())!;
  for (let i = 0; i < 5; i++) {
    const name = (await cards.nth(i).getAttribute('aria-label'))!;
    if (text.includes(name)) await cards.nth(i).click();
  }
  const kept = await cards.evaluateAll((els) =>
    els
      .filter((e) => e.getAttribute('aria-pressed') === 'true')
      .map((e) => e.getAttribute('aria-label')!.replace(', gardée', '')),
  );
  expect(await audit(page)).toEqual([]);
  await page.getByRole('button', { name: /^Tirer/ }).click();
  await expect(result(page)).toBeVisible();
  const after = await cards.evaluateAll((els) =>
    els.map((e) => e.getAttribute('aria-label')!.replace(', gardée', '')),
  );
  for (const k of kept) expect(after).toContain(k);
  const t = (await result(page).textContent())!;
  const won = t.includes('Pas de combinaison') ? 0 : Number(t.split(':').pop()!.replace(/\D/g, ''));
  expect(await chips(page)).toBe(5_000 - 25 + won);
  await expect(page.getByText(/Dernière partie n° 0/)).toBeVisible();
  await expect(tuto).toContainText('étape 4 sur 4');
  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});

test('vidéo poker : main en cours reprise au rechargement, entraînement', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await enter(page);
  await page.goto('/jeux/video-poker');
  await page
    .getByRole('region', { name: 'Tutoriel' })
    .getByRole('button', { name: 'Fermer le tutoriel' })
    .click();
  await page.getByRole('button', { name: 'Distribuer · 10' }).click();
  const cards = page.getByRole('group', { name: 'Tes cartes' }).getByRole('button');
  await expect(cards.first()).toBeEnabled();
  const hand = await cards.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  await page.reload();
  await expect(cards.first()).toBeEnabled();
  expect(await cards.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual(
    hand,
  );
  await page.keyboard.press('1');
  await expect(cards.first()).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: /^Tirer/ }).click();
  await expect(result(page)).toBeVisible();

  await page.getByLabel(/Entraînement \(5 parties gratuites\)/).check();
  await expect(page.getByTestId('game-balance')).toHaveText('1 000');
  for (let i = 0; i < 5; i++) {
    await page.getByRole('button', { name: 'Distribuer · 10' }).click();
    await page.getByRole('button', { name: /^Tirer/ }).click();
    await expect(result(page)).toBeVisible();
  }
  await expect(page.getByLabel(/Entraînement \(0 partie/)).toBeDisabled();
  await expect(page.getByTestId('balance')).toHaveText(
    (await page.getByTestId('game-balance').textContent())!,
  );
});
