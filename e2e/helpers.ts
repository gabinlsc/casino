import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/** Suit les violations de CSP et les erreurs JavaScript de la page : chaque test les vérifie à la fin. */
export function watchPage(page: Page) {
  const problems: string[] = [];
  page.on('console', (m) => {
    if (/Content Security Policy|Refused to/i.test(m.text())) problems.push(`CSP : ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`JS : ${e.message}`));
  return problems;
}

/** Accessibilité (axe-core, WCAG 2.1 A et AA) : liste des violations graves ou critiques. */
export async function audit(page: Page): Promise<string[]> {
  // Une fenêtre qui apparaît en fondu fausserait les contrastes : on attend la fin des animations.
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)));
  const res = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return res.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map(
      (v) =>
        `${v.id} (${v.impact}) : ${v.nodes
          .map((n) => n.target.join(' '))
          .slice(0, 3)
          .join(' | ')}`,
    );
}

/** Aucun défilement horizontal (téléphone). */
export async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const width = page.viewportSize()!.width;
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    width,
  );
}
