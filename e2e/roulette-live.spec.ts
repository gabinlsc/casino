import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { audit, expectNoHorizontalScroll, watchPage } from './helpers';

const uniq = () => Math.random().toString(36).slice(2, 8);
const pid = () =>
  Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join('');

async function asProfile(page: Page, context: BrowserContext): Promise<string> {
  const name = `Live${uniq()}`;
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

/** Attend une phase de mises avec assez de temps pour miser. */
async function waitForBetting(page: Page, seconds = 6): Promise<void> {
  await expect
    .poll(
      async () => {
        const m = /Faites vos jeux : (\d+) s/.exec(
          (await page.getByTestId('live-status').textContent()) ?? '',
        );
        return m ? Number(m[1]) : 0;
      },
      { timeout: 45_000, intervals: [250] },
    )
    .toBeGreaterThanOrEqual(seconds);
}

test('roulette en direct : un profil mise, la bille s’arrête, le solde suit ; le salon', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const problems = watchPage(page);
  const name = await asProfile(page, context);
  await page.goto('/jeux/roulette-live');
  await expect(page.getByRole('heading', { level: 1, name: 'Roulette en direct' })).toBeVisible();
  const tuto = page.getByRole('region', { name: 'Tutoriel' });
  await expect(tuto).toContainText('étape 1 sur 4');
  await tuto.getByRole('button', { name: 'Fermer le tutoriel' }).click();
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);

  await waitForBetting(page);
  const before = await balance(page);
  await page.getByRole('button', { name: 'Jeton de 100' }).click();
  await page.getByRole('button', { name: 'Rouge', exact: true }).click();
  await page.getByRole('button', { name: 'Miser · 100' }).click();
  await expect(page.getByTestId('live-placed')).toHaveText('Misé ce tour : 100');
  await expect.poll(() => balance(page)).toBe(before - 100);
  await expect(page.getByRole('listitem').filter({ hasText: `${name} · 100` })).toBeVisible();

  // Salon : le message s'affiche (diffusé par le serveur).
  await page.getByLabel('Message', { exact: true }).fill(`Bonjour ${name}`);
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.getByRole('log').getByText(`Bonjour ${name}`)).toBeVisible();

  await expect(page.getByTestId('live-status')).toContainText('Rien ne va plus', {
    timeout: 30_000,
  });
  const status = page.getByTestId('live-status').filter({ hasText: /^\d+ (rouge|noir|vert)$/ });
  await expect(status).toBeVisible({ timeout: 15_000 });
  const n = Number(/^(\d+)/.exec((await status.textContent())!)![1]);
  const red = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
  const payout = red.has(n) ? 200 : 0;
  await expect(
    page.locator('[aria-live="polite"] p').filter({ hasText: /gagné|perdu/ }),
  ).toHaveText(payout ? 'gagné 200 (+100)' : 'perdu');
  await expect.poll(() => balance(page)).toBe(before - 100 + payout);
  // La manche jouée se vérifie : lien vers la page Vérifier, numéro identique.
  const verify = page.getByRole('link', { name: /^Vérifier la manche n° \d+$/ });
  await verify.click();
  await expect(page.getByText('✓ La graine correspond')).toBeVisible();
  await expect(page.locator('dd').filter({ hasText: new RegExp(`^${n} \\(`) })).toBeVisible();
  expect(problems).toEqual([]);
});

test('roulette en direct : un invité regarde, sans miser ni écrire', async ({ page }) => {
  const problems = watchPage(page);
  await page.goto('/');
  const entry = page.getByRole('region', { name: 'Entrer au casino' });
  await entry.getByLabel(/J’ai 18 ans ou plus/).check();
  await entry.getByRole('button', { name: 'Entrer en invité' }).click();
  await expect(page.getByTestId('balance')).toHaveText('5 000');
  await page.goto('/jeux/roulette-live');
  await page.getByRole('button', { name: 'Fermer le tutoriel' }).click();
  await expect(page.getByText(/réservées aux profils glsc\.fr/)).toBeVisible();
  await expect(page.getByTestId('live-status')).toHaveText(/Faites vos jeux|Rien ne va plus|\d+ /);
  await expect(page.getByRole('button', { name: 'Plein 17 noir' })).toBeDisabled();
  await expect(page.getByRole('button', { name: /^Miser/ })).toBeDisabled();
  await expect(page.getByLabel('Message', { exact: true })).toHaveCount(0);
  await expect(page.getByText(/salon est réservé aux profils/)).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});
