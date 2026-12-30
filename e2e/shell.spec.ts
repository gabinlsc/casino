import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { audit, expectNoHorizontalScroll, watchPage } from './helpers';

/** Requête SQL sur la base des tests de bout en bout (pour simuler une heure de jeu). */
function sql(query: string): void {
  execFileSync('psql', [process.env.E2E_DATABASE_URL!, '-qc', query]);
}

const uniq = () => Math.random().toString(36).slice(2, 8);

async function enter(page: Page, name: string): Promise<void> {
  await page.goto('/');
  const entry = page.getByRole('region', { name: 'Entrer au casino' });
  await entry.getByLabel('Pseudo (facultatif)').fill(name);
  await expect(entry.getByRole('button', { name: 'Entrer en invité' })).toBeDisabled();
  await entry.getByLabel(/J’ai 18 ans ou plus/).check();
  await entry.getByRole('button', { name: 'Entrer en invité' }).click();
  await expect(page.getByRole('heading', { name: `Salut ${name} !` })).toBeVisible();
}

test('entrée en invité, solde, bonus du jour, portefeuille', async ({ page }) => {
  const problems = watchPage(page);
  await page.goto('/');
  await expect(page.getByText('Jetons virtuels · aucun gain réel · 18 ans et plus')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Machines à sous' })).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);

  const name = `Inv${uniq()}`;
  await enter(page, name);
  await expect(page.getByTestId('balance')).toHaveText('5 000');
  await page.getByRole('button', { name: 'Bonus du jour : +1 000' }).click();
  await expect(page.getByTestId('balance')).toHaveText('6 000');
  await expect(
    page.getByRole('status').filter({ hasText: 'Bonus du jour : +1 000 jetons' }),
  ).toBeVisible();

  await page.getByRole('button', { name: /Ouvrir le portefeuille/ }).click();
  const wallet = page.getByRole('dialog', { name: 'Portefeuille' });
  await expect(wallet.getByRole('button', { name: 'Déjà récupéré aujourd’hui' })).toBeDisabled();
  await expect(wallet.getByText('Jetons de bienvenue')).toBeVisible();
  await expect(wallet.getByText('+1 000')).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);

  // Une seule fenêtre à la fois, Échap ferme.
  await page.keyboard.press('Escape');
  await expect(wallet).toBeHidden();
  await page.getByRole('button', { name: `Mon compte (${name})` }).click();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.getByRole('dialog').getByRole('button', { name: 'Équité : mes graines' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(page.getByRole('dialog', { name: 'Équité prouvable' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // La session survit au rechargement.
  await page.reload();
  await expect(page.getByTestId('balance')).toHaveText('6 000');
  expect(problems).toEqual([]);
});

test('jeu responsable : limite, pause irrévocable, bonus bloqués', async ({ page }) => {
  const problems = watchPage(page);
  await enter(page, `Resp${uniq()}`);
  await page.getByRole('button', { name: 'Jeu responsable' }).click();
  const panel = page.getByRole('dialog', { name: 'Jeu responsable' });
  await panel.getByLabel('Temps de jeu maximum par jour').selectOption('30');
  await expect(page.getByRole('status').filter({ hasText: 'Limite enregistrée.' })).toBeVisible();
  // Assouplir : différé de 24 h.
  await panel.getByLabel('Temps de jeu maximum par jour').selectOption('');
  await expect(panel.getByText(/Changement prévu le .* aucune limite/)).toBeVisible();
  await expect(panel.getByLabel('Temps de jeu maximum par jour')).toHaveValue('30');
  expect(await audit(page)).toEqual([]);

  await panel.getByRole('button', { name: '24 heures' }).click();
  await expect(panel.getByText('La pause ne peut pas être annulée.')).toBeVisible();
  await panel.getByRole('button', { name: 'Confirmer' }).click();
  await expect(panel.getByText(/Pause en cours jusqu’au/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(
    page.getByRole('status').filter({ hasText: /Pause en cours jusqu’au/ }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /Bonus du jour/ })).toBeDisabled();
  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});

test('rappel à chaque heure de jeu', async ({ page }) => {
  const name = `Heure${uniq()}`;
  await enter(page, name);
  sql(
    `INSERT INTO play_time (user_id, day, seconds, last_at)
     SELECT id, (now() AT TIME ZONE 'Europe/Paris')::date, 3700, now() FROM users WHERE display_name = '${name}'`,
  );
  await page.reload();
  const reminder = page.getByRole('dialog', { name: 'Petit rappel' });
  await expect(reminder.getByText('Tu joues depuis 1 h 01 aujourd’hui.')).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await reminder.getByRole('button', { name: 'Continuer' }).click();
  await expect(reminder).toBeHidden();
  // Une fois par heure : pas de nouveau rappel au rechargement.
  await page.reload();
  await expect(page.getByTestId('balance')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('compte : pseudo, graines, export, suppression', async ({ page }) => {
  const problems = watchPage(page);
  const name = `Cpt${uniq()}`;
  await enter(page, name);
  await page.getByRole('button', { name: `Mon compte (${name})` }).click();
  const account = page.getByRole('dialog', { name: 'Mon compte' });
  expect(await audit(page)).toEqual([]);

  // Pseudo réservé à un profil glsc.fr : refusé.
  await account.getByLabel('Pseudo').fill('ReserveX');
  await account.getByRole('button', { name: 'Changer de pseudo' }).click();
  await expect(page.getByRole('alert').filter({ hasText: /appartient à un profil/ })).toBeVisible();
  const renamed = `${name}b`;
  await account.getByLabel('Pseudo').fill(renamed);
  await account.getByRole('button', { name: 'Changer de pseudo' }).click();
  await expect(page.getByRole('button', { name: `Mon compte (${renamed})` })).toBeVisible();

  // Graines : rotation, l'ancienne est révélée et vérifiable.
  await account.getByRole('button', { name: 'Équité : mes graines' }).click();
  const fair = page.getByRole('dialog', { name: 'Équité prouvable' });
  const hash = await fair.getByTestId('server-hash').textContent();
  await fair.getByLabel('Ma graine client').fill('ma-graine-e2e');
  await fair.getByRole('button', { name: /Changer de graine/ }).click();
  await expect(fair.getByText('ma-graine-e2e', { exact: true })).toBeHidden();
  await expect(fair.getByTestId('server-hash')).not.toHaveText(hash!);
  await fair.getByRole('link', { name: 'Vérifier', exact: true }).click();
  await expect(page.getByText('✓ La graine correspond à l’empreinte publiée')).toBeVisible();

  // Export RGPD.
  await page.getByRole('button', { name: `Mon compte (${renamed})` }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Télécharger mes données' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('casino-mes-donnees.json');
  const data = JSON.parse(readFileSync(await download.path(), 'utf8')) as {
    user: { display_name: string };
    fairSeeds: unknown[];
  };
  expect(data.fairSeeds).toHaveLength(2);

  // Suppression : il faut taper son pseudo.
  const dialog = page.getByRole('dialog', { name: 'Mon compte' });
  await dialog.getByRole('button', { name: 'Supprimer mon compte' }).click();
  const confirm = dialog.getByRole('button', { name: 'Supprimer définitivement' });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel('Ton pseudo').fill(renamed);
  await confirm.click();
  await expect(page.getByRole('status').filter({ hasText: 'Compte supprimé' })).toBeVisible();
  await expect(page.getByTestId('balance')).toHaveCount(0);
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Entrer au casino' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('profil glsc.fr : reconnu automatiquement, majorité à confirmer', async ({
  page,
  context,
}) => {
  const problems = watchPage(page);
  const pid = Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join(
    '',
  );
  const name = `Prof${uniq()}`;
  await context.addCookies([
    { name: 'glsc_sid', value: `e2e_${pid}_${name}`, domain: 'localhost', path: '/' },
  ]);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: `Salut ${name} !` })).toBeVisible();
  const notice = page.getByRole('status').filter({ hasText: 'J’ai 18 ans ou plus.' });
  await expect(notice).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await notice.getByLabel('J’ai 18 ans ou plus.').check();
  await notice.getByRole('button', { name: 'Confirmer' }).click();
  await expect(notice).toBeHidden();
  await page.getByRole('button', { name: `Mon compte (${name})` }).click();
  await expect(page.getByRole('dialog').getByText(/^Profil glsc\.fr/)).toBeVisible();
  await expect(page.getByRole('dialog').getByLabel('Pseudo')).toHaveCount(0);
  expect(problems).toEqual([]);
});

for (const [path, heading] of [
  ['/regles', 'Règles du casino'],
  ['/jeu-responsable', 'Jeu responsable'],
  ['/confidentialite', 'Confidentialité'],
  ['/mentions-legales', 'Mentions légales'],
] as const) {
  test(`page ${path}`, async ({ page }) => {
    const problems = watchPage(page);
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    await expect(page.getByText(/aucune valeur/).first()).toBeVisible();
    expect(await audit(page)).toEqual([]);
    await expectNoHorizontalScroll(page);
    expect(problems).toEqual([]);
  });
}

test('page introuvable : le croupier ramène aux jeux', async ({ page }) => {
  const res = await page.goto('/table-inconnue');
  expect(res!.status()).toBe(404);
  await expect(page).toHaveTitle('Page introuvable · Casino');
  await expect(page.getByRole('heading', { level: 1, name: 'Pas de table ici' })).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  await page.getByRole('link', { name: 'Voir les jeux' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Casino' })).toBeVisible();
});
