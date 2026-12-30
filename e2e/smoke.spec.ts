import { expect, test } from '@playwright/test';
import { audit, expectNoHorizontalScroll, watchPage } from './helpers';

test('l’accueil s’affiche, sans erreur ni violation de CSP, et rappelle que les jetons sont virtuels', async ({
  page,
}) => {
  const problems = watchPage(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Casino', exact: true })).toBeVisible();
  await expect(page.getByText(/aucune valeur/).first()).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});

test('l’API répond derrière le proxy', async ({ request }) => {
  const res = await request.get('/api/health');
  expect(res.ok()).toBe(true);
  expect(await res.json()).toMatchObject({ status: 'ok' });
});
