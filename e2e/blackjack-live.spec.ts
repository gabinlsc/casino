import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { audit, expectNoHorizontalScroll, watchPage } from './helpers';

const uniq = () => Math.random().toString(36).slice(2, 8);
const pid = () =>
  Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join('');

async function asProfile(page: Page, context: BrowserContext): Promise<string> {
  const name = `Bj${uniq()}`;
  await context.addCookies([
    { name: 'glsc_sid', value: `e2e_${pid()}_${name}`, domain: 'localhost', path: '/' },
  ]);
  await page.goto('/');
  const notice = page.getByRole('status').filter({ hasText: 'J’ai 18 ans ou plus.' });
  await notice.getByLabel('J’ai 18 ans ou plus.').check();
  await notice.getByRole('button', { name: 'Confirmer' }).click();
  await expect(notice).toBeHidden();
  return name;
}

const balance = async (page: Page) =>
  Number((await page.getByTestId('game-balance').textContent())!.replace(/\s/g, ''));

test('blackjack en direct : s’asseoir, jouer son tour, être payé', async ({ page, context }) => {
  test.setTimeout(150_000);
  const problems = watchPage(page);
  const name = await asProfile(page, context);
  await page.goto('/jeux/blackjack-live');
  await expect(page.getByRole('heading', { level: 1, name: 'Blackjack en direct' })).toBeVisible();
  await page
    .getByRole('region', { name: 'Tutoriel' })
    .getByRole('button', { name: 'Fermer le tutoriel' })
    .click();
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);

  // Attendre l'ouverture des mises avec assez de temps.
  const status = page.getByTestId('live-status');
  await expect
    .poll(
      async () => {
        const t = (await status.textContent()) ?? '';
        if (/en attente d’un joueur/.test(t)) return 99;
        const m = /Mises ouvertes : (\d+) s/.exec(t);
        return m ? Number(m[1]) : 0;
      },
      { timeout: 90_000, intervals: [250] },
    )
    .toBeGreaterThanOrEqual(6);
  const before = await balance(page);
  await page.getByRole('button', { name: 'Jeton de 100' }).click();
  await page.getByRole('button', { name: /^Poser un jeton/ }).click();
  await page.getByRole('button', { name: 'S’asseoir · 100' }).first().click();
  const seat = page.getByRole('listitem', { name: new RegExp(`${name} \\(toi\\)`) });
  await expect(seat).toBeVisible();
  await expect.poll(() => balance(page)).toBe(before - 100);
  expect(await audit(page)).toEqual([]);

  // Son tour : rester. Sinon (blackjack, banque à blackjack) la manche se termine seule.
  await expect(status).toHaveText(/À toi de jouer|terminée/, { timeout: 60_000 });
  if (/À toi de jouer/.test((await status.textContent())!)) {
    await expect(page.getByRole('button', { name: 'Rester' })).toBeEnabled();
    await page.getByRole('button', { name: 'Rester' }).click();
  }
  await expect(status).toHaveText('Manche terminée', { timeout: 60_000 });
  const result = page.locator('[aria-live="polite"] p').filter({ hasText: /gagnes|rendue|Perdu/ });
  await expect(result).toBeVisible();
  const text = (await result.textContent())!;
  const delta = /gagnes ([\d\s ]+)/.exec(text)
    ? Number(/gagnes ([\d\s ]+)/.exec(text)![1]!.replace(/\D/g, ''))
    : /rendue/.test(text)
      ? 0
      : -Number(/Perdu ([\d\s ]+)/.exec(text)![1]!.replace(/\D/g, ''));
  await expect.poll(() => balance(page)).toBe(before + delta);
  await expect(seat.getByText(/Gagné|Perdu|Égalité|Sauté|Blackjack/).first()).toBeVisible();
  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});

test('blackjack en direct : un invité regarde sans s’asseoir', async ({ page }) => {
  const problems = watchPage(page);
  await page.goto('/');
  const entry = page.getByRole('region', { name: 'Entrer au casino' });
  await entry.getByLabel(/J’ai 18 ans ou plus/).check();
  await entry.getByRole('button', { name: 'Entrer en invité' }).click();
  await expect(page.getByTestId('balance')).toHaveText('5 000');
  await page.goto('/jeux/blackjack-live');
  await page.getByRole('button', { name: 'Fermer le tutoriel' }).click();
  await expect(page.getByText(/réservées aux profils glsc\.fr/)).toBeVisible();
  await expect(page.getByRole('list', { name: 'Places' }).getByRole('listitem')).toHaveCount(5);
  await expect(page.getByRole('button', { name: /S’asseoir/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Poser un jeton/ })).toHaveCount(0);
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});
