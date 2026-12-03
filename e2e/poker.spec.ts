import { expect, test, type Browser, type Page } from '@playwright/test';
import { audit, expectNoHorizontalScroll, watchPage } from './helpers';

const uniq = () => Math.random().toString(36).slice(2, 8);
const pid = () =>
  Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join('');

async function profilePage(browser: Browser, page?: Page): Promise<Page> {
  let p = page;
  if (!p) {
    // Second joueur : un autre navigateur, mêmes réglages que le projet (taille d'écran, langue…).
    const use = { ...test.info().project.use };
    delete use.defaultBrowserType;
    // Autre connexion (adresse documentaire) : deux comptes d'une même connexion ne jouent pas à la même table.
    p = await (
      await browser.newContext({
        ...use,
        extraHTTPHeaders: { 'X-Forwarded-For': `203.0.113.${1 + Math.floor(Math.random() * 250)}` },
      })
    ).newPage();
  }
  const name = `Pk${uniq()}`;
  await p
    .context()
    .addCookies([
      { name: 'glsc_sid', value: `e2e_${pid()}_${name}`, domain: 'localhost', path: '/' },
    ]);
  await p.goto('/');
  const notice = p.getByRole('status').filter({ hasText: 'J’ai 18 ans ou plus.' });
  await notice.getByLabel('J’ai 18 ans ou plus.').check();
  await notice.getByRole('button', { name: 'Confirmer' }).click();
  await expect(notice).toBeHidden();
  return p;
}

const balance = async (page: Page) =>
  Number((await page.getByTestId('game-balance').textContent())!.replace(/\s/g, ''));

const closeTutorial = (page: Page) =>
  page
    .getByRole('region', { name: 'Tutoriel' })
    .getByRole('button', { name: 'Fermer le tutoriel' })
    .click();

/** Joue (parole ou suivre) quand c'est son tour. */
async function playIfTurn(page: Page): Promise<void> {
  const group = page.getByRole('group', { name: 'Tes décisions' });
  if (!(await group.count())) return;
  const check = group.getByRole('button', { name: 'Parole' });
  const target = (await check.count())
    ? check
    : group.getByRole('button', { name: /^(Suivre|Tapis)/ }).first();
  await target.click({ timeout: 2_000 }).catch(() => undefined);
}

test('poker : deux profils s’assoient, jouent une main et se lèvent, jetons conservés', async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const problems = watchPage(page);
  // Une table par projet : les deux projets tournent en parallèle.
  const table = test.info().project.name === 'telephone' ? 'Table 50/100' : 'Table 10/20';
  const a = await profilePage(browser, page);
  const b = await profilePage(browser);
  for (const p of [a, b]) {
    await p.goto('/jeux/poker-cash');
    await expect(p.getByRole('heading', { level: 1, name: 'Poker — tables' })).toBeVisible();
    await closeTutorial(p);
    await p.getByRole('tab', { name: new RegExp(table) }).click();
  }
  expect(await audit(a)).toEqual([]);
  await expectNoHorizontalScroll(a);
  const before = (await balance(a)) + (await balance(b));

  for (const p of [a, b]) {
    await expect(p.getByRole('button', { name: /^S’asseoir à la place/ }).first()).toBeEnabled({
      timeout: 15_000,
    });
    await p
      .getByRole('button', { name: /^S’asseoir à la place/ })
      .first()
      .click();
    await expect(p.getByRole('listitem', { name: /\(toi\)/ })).toBeVisible();
  }
  // Mes cartes sont visibles de moi seul ; les autres sont de dos.
  await expect(a.getByTestId('live-status')).toHaveText(/réfléchit|À toi de jouer/, {
    timeout: 30_000,
  });
  expect(await audit(a)).toEqual([]);
  await expectNoHorizontalScroll(a);

  // Jouer jusqu'à la fin d'une main (le lien de vérification apparaît alors, et reste).
  const verify = a.getByRole('link', { name: /Vérifier la main n° \d+/ });
  await expect
    .poll(
      async () => {
        await playIfTurn(a);
        await playIfTurn(b);
        return verify.count();
      },
      { timeout: 120_000, intervals: [300] },
    )
    .toBeGreaterThan(0);
  await expect(a.getByRole('link', { name: /Vérifier la main n° \d+/ })).toBeVisible();
  expect(await audit(a)).toEqual([]);

  // Se lever (tout de suite, ou à la fin d'une main commencée entre-temps).
  for (const p of [a, b]) await p.getByRole('button', { name: /Se lever|Partir après/ }).click();
  await expect
    .poll(
      async () => {
        await playIfTurn(a);
        await playIfTurn(b);
        return (await balance(a)) + (await balance(b));
      },
      { timeout: 60_000, intervals: [500] },
    )
    .toBe(before);
  expect(problems).toEqual([]);
});

test('poker : entraînement contre les robots, salle du Sit & Go', async ({ page }) => {
  test.setTimeout(120_000);
  const problems = watchPage(page);
  await profilePage(page.context().browser()!, page);
  await page.goto('/jeux/poker-cash');
  await closeTutorial(page);
  await page.getByLabel(/Entraînement \(5 parties gratuites\)/).check();
  await page.getByRole('button', { name: 'Distribuer' }).click();
  await expect(page.getByLabel(/Entraînement \(4 parties/)).toBeChecked();
  await expect
    .poll(
      async () => {
        const check = page.getByRole('button', { name: 'Parole' });
        if (await check.isVisible().catch(() => false)) await check.click().catch(() => undefined);
        else {
          const call = page.getByRole('button', { name: /^(Suivre|Tapis \d)/ }).first();
          if (await call.isVisible().catch(() => false)) await call.click().catch(() => undefined);
        }
        return page.getByRole('button', { name: 'Main suivante' }).isVisible();
      },
      { timeout: 60_000, intervals: [300] },
    )
    .toBe(true);
  await expect(page.getByText(/Tu gagnes|Perdu|Main nulle/)).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);

  // Sit & Go : inscription puis désinscription, inscription rendue.
  await page.goto('/jeux/poker-sng');
  await closeTutorial(page);
  const before = await balance(page);
  await page.getByRole('button', { name: /M’inscrire/ }).click();
  await expect.poll(() => balance(page)).toBe(before - 500);
  await expect(page.getByTestId('sng-status')).toContainText(/inscrits? sur 6/);
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  await page.getByRole('button', { name: /Me désinscrire/ }).click();
  await expect.poll(() => balance(page)).toBe(before);
  expect(problems).toEqual([]);
});
