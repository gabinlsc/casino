import { expect, test, type Page } from '@playwright/test';
import { audit, expectNoHorizontalScroll, watchPage } from './helpers';

const uniq = () => Math.random().toString(36).slice(2, 8);
const pid = () =>
  Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join('');

async function profile(page: Page): Promise<string> {
  const name = `Cl${uniq()}`;
  await page
    .context()
    .addCookies([
      { name: 'glsc_sid', value: `e2e_${pid()}_${name}`, domain: 'localhost', path: '/' },
    ]);
  await page.goto('/');
  const notice = page.getByRole('status').filter({ hasText: 'J’ai 18 ans ou plus.' });
  await notice.getByLabel('J’ai 18 ans ou plus.').check();
  await notice.getByRole('button', { name: 'Confirmer' }).click();
  await expect(notice).toBeHidden();
  return name;
}

const header = async (page: Page) =>
  Number((await page.getByTestId('balance').textContent())!.replace(/\s/g, ''));

test('défis et succès, classements : mon rang dans chaque onglet', async ({ page }) => {
  test.setTimeout(90_000);
  const problems = watchPage(page);
  const name = await profile(page);

  // Une vraie partie de dés.
  await page.goto('/jeux/dice');
  await page
    .getByRole('region', { name: 'Tutoriel' })
    .getByRole('button', { name: 'Fermer le tutoriel' })
    .click();
  await page.getByRole('spinbutton', { name: 'Mise' }).fill('10');
  await page.getByRole('button', { name: 'Lancer · 10' }).click();
  await expect(page.getByTestId('dice-result').locator('.sr-only')).toHaveText(/^Tirage /);

  // Défis du jour et succès : « Premiers pas » débloqué, récompense touchée une fois.
  await page
    .getByRole('navigation', { name: 'Principale' })
    .getByRole('link', { name: 'Défis et succès' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Défis et succès' })).toBeVisible();
  await expect(page.getByTestId('challenges').getByRole('listitem')).toHaveCount(3);
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  const first = page
    .getByTestId('achievements')
    .getByRole('listitem')
    .filter({ hasText: 'Premiers pas' });
  const before = await header(page);
  await first.getByRole('button', { name: 'Récupérer' }).click();
  await expect(first).toContainText('Récompense touchée');
  await expect.poll(() => header(page)).toBe(before + 100);
  await expect(page.getByText(/1 sur \d+ débloqués/)).toBeVisible();
  expect(await audit(page)).toEqual([]);

  // Classements : chaque onglet donne mon rang dans cet onglet.
  await page
    .getByRole('navigation', { name: 'Principale' })
    .getByRole('link', { name: 'Classements' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Classements' })).toBeVisible();
  const rank = page.getByTestId('my-rank');
  await expect(rank).toContainText(/Ton rang dans cet onglet : \d+(er|e) sur \d+/);
  await expect(page.getByTestId('board-rows').locator('li[aria-current="true"]')).toContainText(
    name,
  );
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);

  await page.getByRole('tab', { name: 'Semaine' }).click();
  await expect(rank).toContainText(/Ton rang dans cet onglet : \d+(er|e) sur \d+/);
  await page.getByRole('tab', { name: 'Par jeu' }).click();
  await page.getByRole('combobox', { name: 'Jeu' }).selectOption({ label: 'Dés' });
  await expect(rank).toContainText(/Ton rang dans cet onglet/);
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  await page.getByRole('combobox', { name: 'Jeu' }).selectOption({ label: 'Roulette européenne' });
  await expect(rank).toHaveText('Tu n’es pas encore classé dans cet onglet.');
  await page.getByRole('tab', { name: 'Plus gros coup' }).click();
  await page.getByRole('radio', { name: 'Jetons gagnés' }).click();
  await expect(rank).toBeVisible();
  await page.getByRole('tab', { name: 'Sit & Go' }).click();
  await expect(rank).toHaveText('Tu n’es pas encore classé dans cet onglet.');
  await page.getByRole('tab', { name: 'Palmarès' }).click();
  await expect(page.getByText(/Aucune saison terminée|Saison/).first()).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});

test('classements : un invité est invité à créer un profil', async ({ page }) => {
  const problems = watchPage(page);
  await page.goto('/');
  const entry = page.getByRole('region', { name: 'Entrer au casino' });
  await entry.getByLabel(/J’ai 18 ans ou plus/).check();
  await entry.getByRole('button', { name: 'Entrer en invité' }).click();
  await expect(page.getByTestId('balance')).toHaveText('5 000');
  await page.goto('/classements');
  await expect(page.getByText(/Seuls les profils glsc.fr sont classés/)).toBeVisible();
  await expect(page.getByTestId('my-rank')).toContainText(/profils? classés?/);
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});
