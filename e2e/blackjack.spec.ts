import { expect, test, type Page } from '@playwright/test';
import { audit, expectNoHorizontalScroll, watchPage } from './helpers';

const uniq = () => Math.random().toString(36).slice(2, 8);

async function enter(page: Page): Promise<void> {
  await page.goto('/');
  const entry = page.getByRole('region', { name: 'Entrer au casino' });
  await entry.getByLabel('Pseudo (facultatif)').fill(`Bj${uniq()}`);
  await entry.getByLabel(/J’ai 18 ans ou plus/).check();
  await entry.getByRole('button', { name: 'Entrer en invité' }).click();
  await expect(page.getByTestId('balance')).toHaveText('5 000');
}

const chips = async (page: Page) =>
  Number((await page.getByTestId('game-balance').textContent())!.replace(/\s/g, ''));
const outcome = (page: Page) =>
  page.locator('[aria-live="polite"] p').filter({ hasText: /Tu gagnes|Mise rendue|Perdu/ });

/** Joue la main jusqu'au bout en suivant le conseil (stratégie de base) ; renvoie le gain net affiché. */
async function playOut(page: Page): Promise<number> {
  const noInsure = page.getByRole('button', { name: 'Pas d’assurance' });
  const stand = page.getByRole('button', { name: 'Rester', exact: true });
  const hands = () =>
    page
      .locator('[aria-label^="Main "]')
      .evaluateAll((els) =>
        els.map((e) => `${e.getAttribute('aria-label')}:${e.textContent}`).join('|'),
      );
  for (let i = 0; i < 30; i++) {
    // On attend la réponse du serveur : manche finie, assurance proposée, ou décision à prendre.
    await expect(outcome(page).or(noInsure).or(stand)).toBeVisible();
    if (await outcome(page).isVisible()) break;
    if (await noInsure.isVisible()) {
      await noInsure.click();
      await expect(noInsure).toBeHidden();
      continue;
    }
    const tip = page.getByText(/^Stratégie de base :/);
    const advice = (await tip.isVisible())
      ? (await tip.locator('strong').textContent())!
      : 'Rester';
    const before = await hands();
    await page.getByRole('button', { name: advice, exact: true }).click();
    await expect
      .poll(async () => (await outcome(page).isVisible()) || (await hands()) !== before)
      .toBe(true);
  }
  const t = (await outcome(page).textContent())!;
  const n = Number(t.replace(/\D/g, '') || '0');
  return t.startsWith('Tu gagnes') ? n : t.startsWith('Perdu') ? -n : 0;
}

test('blackjack : tutoriel, mise, donne, conseil, solde exact', async ({ page }) => {
  const problems = watchPage(page);
  await enter(page);
  await page.getByRole('link', { name: 'Blackjack' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Blackjack' })).toBeVisible();
  const tuto = page.getByRole('region', { name: 'Tutoriel' });
  await expect(tuto).toContainText('étape 1 sur 5');
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  await tuto.getByRole('button', { name: 'Suivant' }).click();

  await page.getByRole('button', { name: 'Jeton de 100' }).click();
  await page.getByRole('button', { name: /Poser un jeton de 100/ }).click();
  await page.getByRole('button', { name: /Poser un jeton de 100/ }).click();
  await page.getByRole('button', { name: 'Distribuer · 200' }).click();
  await expect(page.getByRole('group', { name: /Main 1/ })).toBeVisible();
  // La carte cachée de la banque n'est pas révélée tant que la main dure.
  if (!(await outcome(page).isVisible())) {
    await expect(page.getByRole('img', { name: 'Carte cachée' })).toBeVisible();
    await page.getByRole('button', { name: 'Conseil' }).click();
    expect(await audit(page)).toEqual([]);
    await expectNoHorizontalScroll(page);
  }
  const net = await playOut(page);
  await expect(tuto).toContainText('étape 5 sur 5');
  await expect(page.getByRole('img', { name: 'Carte cachée' })).toHaveCount(0);
  expect(await chips(page)).toBe(5_000 + net);
  await expect(page.getByTestId('balance')).toHaveText(
    (await page.getByTestId('game-balance').textContent())!,
  );
  await expect(page.getByText(/Dernière partie n° 0/)).toBeVisible();
  await tuto.getByRole('button', { name: 'Terminer' }).click();

  // Rejouer la même mise.
  await page.getByRole('button', { name: 'Rejouer 200' }).click();
  await expect(page.getByRole('button', { name: 'Distribuer · 200' })).toBeEnabled();
  expect(await audit(page)).toEqual([]);
  expect(problems).toEqual([]);
});

test('blackjack : la main en cours survit au rechargement', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await enter(page);
  await page.goto('/jeux/blackjack');
  await page
    .getByRole('region', { name: 'Tutoriel' })
    .getByRole('button', { name: 'Fermer le tutoriel' })
    .click();
  // On redonne jusqu'à obtenir une main qui ne se termine pas d'emblée.
  for (let i = 0; i < 20; i++) {
    await page.getByRole('button', { name: /Poser un jeton de 50/ }).click();
    await page.getByRole('button', { name: 'Distribuer · 50' }).click();
    await expect(page.getByRole('group', { name: /Main 1/ })).toBeVisible();
    if (!(await outcome(page).isVisible())) break;
  }
  const cards = await page
    .getByRole('group', { name: /Main 1/ })
    .getByRole('img')
    .allTextContents();
  const labels = await page
    .getByRole('group', { name: /Main 1/ })
    .getByRole('img')
    .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  expect(cards).toHaveLength(2);
  await page.reload();
  await expect(page.getByRole('group', { name: /Main 1/ })).toBeVisible();
  expect(
    await page
      .getByRole('group', { name: /Main 1/ })
      .getByRole('img')
      .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label'))),
  ).toEqual(labels);
  await expect(page.getByRole('button', { name: 'Distribuer · 0' })).toHaveCount(0);
  await playOut(page);
});

test('blackjack : entraînement gratuit, solde réel intact', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await enter(page);
  await page.goto('/jeux/blackjack');
  await page
    .getByRole('region', { name: 'Tutoriel' })
    .getByRole('button', { name: 'Fermer le tutoriel' })
    .click();
  await page.getByLabel(/Entraînement \(5 parties gratuites\)/).check();
  await expect(page.getByTestId('game-balance')).toHaveText('1 000');
  let fake = 1_000;
  for (let i = 0; i < 5; i++) {
    await page.getByRole('button', { name: 'Jeton de 10', exact: true }).click();
    await page.getByRole('button', { name: /Poser un jeton de 10 / }).click();
    await page.getByRole('button', { name: 'Distribuer · 10' }).click();
    fake += await playOut(page);
    if (i < 4) expect(await chips(page)).toBe(fake);
  }
  await expect(page.getByLabel(/Entraînement \(0 partie/)).toBeDisabled();
  await expect(page.getByTestId('game-balance')).toHaveText('5 000');
});
