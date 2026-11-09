import { test, expect } from '@playwright/test';

test('denied camera falls back to a file and opens the recovered private capture', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: async () => { throw new DOMException('Denied', 'NotAllowedError'); },
    });
  });
  const id = 'capture-test-document';
  const claim = { id: 'claim-test', text: 'Earth orbits the Sun.', status: 'verified', verdict: 'Supported' };
  const document = { id, capture: true, kind: 'image', title: 'Camera photo', claims: [claim],
    contentPages: [{ page: 1, text: 'Visible text: Earth orbits the Sun.' }] };
  await page.route('**/api/auth', (route) => route.fulfill({ json: { user: 'alice', authEnabled: true, captureEnabled: true } }));
  await page.route('**/api/captures?kind=image', (route) => route.fulfill({ status: 202, json: { id: 'job-one', status: 'queued' } }));
  await page.route('**/api/captures/job-one', (route) => route.fulfill({ json: { id: 'job-one', status: 'ready', documentId: id } }));
  await page.route(`**/api/documents/${id}`, (route) => route.fulfill({ json: { document } }));
  await page.route(`**/api/captures/${id}/ask`, (route) => route.fulfill({ json: { kind: 'quote', excerpts: document.contentPages } }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Take photo' }).click();
  await expect(page.getByText('We could not open your camera or mic.', { exact: false })).toBeVisible();
  await page.getByLabel('Choose a file').setInputFiles({
    name: 'sign.png',
    mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64'),
  });
  await expect(page.getByAltText('Capture preview')).toBeVisible();
  await page.getByRole('button', { name: 'Submit capture' }).click();
  await expect(page.getByRole('button', { name: 'Open capture and ask' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Open capture and ask' }).click();
  const questions = page.getByRole('region', { name: 'Ask about this capture' });
  await questions.getByLabel('Ask about this capture').fill('What does the sign say?');
  await questions.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(questions.getByRole('blockquote')).toContainText('Earth orbits the Sun.');
});
