import { expect, test, type Page } from '@playwright/test';
import { audit, expectNoHorizontalScroll, watchPage } from './helpers';

const uniq = () => Math.random().toString(36).slice(2, 8);

async function enter(page: Page): Promise<void> {
  await page.goto('/');
  const entry = page.getByRole('region', { name: 'Entrer au casino' });
  await entry.getByLabel('Pseudo (facultatif)').fill(`Cra${uniq()}`);
  await entry.getByLabel(/J’ai 18 ans ou plus/).check();
  await entry.getByRole('button', { name: 'Entrer en invité' }).click();
  await expect(page.getByTestId('balance')).toHaveText('5 000');
}

const chips = async (page: Page) =>
  Number((await page.getByTestId('game-balance').textContent())!.replace(/\s/g, ''));
const num = (s: string) => Number(s.replace(/[^\d,]/g, '').replace(',', '.'));

test('crash : encaisser à la main, solde exact', async ({ page }) => {
  const problems = watchPage(page);
  await enter(page);
  await page.getByRole('link', { name: 'Crash', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Crash' })).toBeVisible();
  const tuto = page.getByRole('region', { name: 'Tutoriel' });
  await expect(tuto).toContainText('étape 1 sur 4');
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  await tuto.getByRole('button', { name: 'Suivant' }).click();

  await page.getByRole('spinbutton', { name: 'Mise' }).fill('100');
  let expected = 5_000;
  const result = page.getByTestId('crash-result');
  const crashes = page.getByRole('list', { name: 'Derniers crashs' }).getByRole('listitem');
  for (let i = 0; i < 3; i++) {
    // Fin de la partie = un crash de plus dans l'historique (le résultat précédent reste affiché jusque-là).
    const ended = i;
    await page.getByRole('button', { name: 'Miser · 100' }).click();
    const cash = page.getByRole('button', { name: /^Encaisser/ });
    // Encaisser dès que possible ; si la courbe s'écrase avant (≈ 1 fois sur 100 à ×1,01), la partie est perdue.
    // Machine chargée : le premier clic peut manquer le bouton, on réessaie jusqu'au résultat.
    await expect(async () => {
      if (await cash.isVisible()) await cash.click({ timeout: 1_000 }).catch(() => undefined);
      await expect(crashes).toHaveCount(ended + 1, { timeout: 1_000 });
      await expect(result).toHaveText(/Encaissé|Perdu/, { timeout: 1_000 });
    }).toPass({ timeout: 20_000 });
    const t = (await result.textContent())!;
    if (t.startsWith('Encaissé')) {
      const m = num(t.split(':')[0]!);
      const won = num(t.split(':')[1]!);
      expect(m).toBeGreaterThanOrEqual(1.01);
      expect(won).toBe(Math.floor(100 * m + 1e-9));
      expected += won - 100;
    } else expected -= 100;
    await expect.poll(() => chips(page)).toBe(expected);
    if (i === 0) await expect(tuto).toContainText('étape 4 sur 4');
    // Le point de crash est révélé à la fin, et toujours au moins égal au multiplicateur encaissé.
    const crash = num(
      (await page
        .getByRole('list', { name: 'Derniers crashs' })
        .getByRole('listitem')
        .first()
        .textContent())!,
    );
    if (t.startsWith('Encaissé')) expect(crash).toBeGreaterThanOrEqual(num(t.split(':')[0]!));
  }
  await expect(
    page.getByRole('list', { name: 'Derniers crashs' }).getByRole('listitem'),
  ).toHaveCount(3);
  await expect(page.getByText(/Dernière partie n° 2/)).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});

test('crash : encaissement automatique, reprise au rechargement, entraînement', async ({
  page,
}) => {
  await enter(page);
  await page.goto('/jeux/crash');
  await page
    .getByRole('region', { name: 'Tutoriel' })
    .getByRole('button', { name: 'Fermer le tutoriel' })
    .click();
  await page.getByLabel('Encaissement automatique').check();
  const target = page.getByLabel('Cible d’encaissement automatique');
  await target.fill('1');
  await expect(page.getByRole('status').filter({ hasText: /de ×1,01 à ×1 000/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Miser/ })).toBeDisabled();
  await target.fill('1,5');
  await page.getByRole('button', { name: 'Miser · 10' }).click();
  await expect(page.getByTestId('crash-result')).toHaveText(/automatique à ×1,50/);
  // Rechargement en pleine partie : la manche reprend et se termine seule.
  await page.reload();
  const result = page.getByTestId('crash-result');
  await expect(result).toHaveText(/Encaissé à ×1,50 : 15 jetons|Perdu/, { timeout: 15_000 });
  const t = (await result.textContent())!;
  await expect.poll(() => chips(page)).toBe(t.startsWith('Encaissé') ? 5_005 : 4_990);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByLabel(/Entraînement \(5 parties gratuites\)/).check();
  await page.getByLabel('Encaissement automatique').check();
  await page.getByLabel('Cible d’encaissement automatique').fill('1,01');
  for (let i = 0; i < 5; i++) {
    await page.getByRole('button', { name: 'Miser · 10' }).click();
    await expect(
      page.getByRole('list', { name: 'Derniers crashs' }).getByRole('listitem'),
    ).toHaveCount(i + 1, { timeout: 10_000 });
  }
  await expect(page.getByLabel(/Entraînement \(0 partie/)).toBeDisabled();
});
