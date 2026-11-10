import { expect, test } from '@playwright/test';

test('the claim composer leads the home layout at desktop and phone widths', async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.goto('/');

  const composer = page.getByRole('group', { name: 'Check tools' });
  const capture = page.getByRole('region', { name: 'Capture', exact: true });
  await expect(composer).toBeVisible();
  await expect(capture).toBeVisible();

  const desktopComposer = await composer.boundingBox();
  const desktopCapture = await capture.boundingBox();
  expect(desktopComposer.x + desktopComposer.width).toBeLessThan(desktopCapture.x);
  expect(desktopComposer.y).toBeCloseTo(desktopCapture.y, 0);

  await page.setViewportSize({ width: 360, height: 800 });
  const phoneComposer = await composer.boundingBox();
  const phoneCapture = await capture.boundingBox();
  expect(phoneComposer.y + phoneComposer.height).toBeLessThan(phoneCapture.y);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('the home attach action opens the uploader when a source already exists', async ({ page }) => {
  await page.route('**/api/documents', (route) => route.fulfill({
    json: { mode: 'demo', documents: [{ id: 'source-one', kind: 'excerpt', title: 'Saved excerpt', claims: [] }] },
  }));
  await page.goto('/');
  await expect(page.getByRole('button', { name: /Workspace Library 1/ })).toBeVisible();

  await page.getByRole('button', { name: /attach file/i }).click();

  await expect(page.getByRole('button', { name: /upload a file/i })).toBeVisible();
});

test('verification actions are visible on the first screen of a phone in light mode', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');

  const ink = await page.locator('body').evaluate((body) => getComputedStyle(body).color);
  await expect.soft(page.getByRole('button', { name: 'New Verification' })).toHaveCSS('color', ink);
  await expect.soft(page.getByRole('button', { name: 'Verify claim', exact: true })).toBeInViewport({ ratio: 1 });
});
