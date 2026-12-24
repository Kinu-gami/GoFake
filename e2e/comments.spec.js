import { card, expect, publish, signIn, test, unique } from './fixtures.js';

// A 2×2 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==', 'base64');

test('comments appear for someone else without a refresh, and can be liked and reported', async ({ page, browser }) => {
  test.slow(); // waits for the live feed more than once
  const other = await (await browser.newContext()).newPage();
  await other.goto('/');
  await expect(other.getByRole('heading', { name: 'What the fakes are saying' })).toBeVisible();
  await page.goto('/');
  const text = unique('Does anyone else feel like this');
  await publish(page, text);
  await expect(card(other, text)).toBeVisible({ timeout: 20_000 });

  await card(other, text).getByRole('button', { name: 'Comments, 0' }).click();
  await card(other, text).getByLabel('Your comment').fill('You are not the only one.');
  await card(other, text).getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(card(other, text).getByRole('listitem')).toContainText('You are not the only one.');

  await expect(card(page, text).getByRole('button', { name: 'Comments, 1' })).toBeVisible({ timeout: 20_000 });
  await card(page, text).getByRole('button', { name: 'Comments, 1' }).click();
  await card(page, text).getByRole('button', { name: 'Like this comment, 0' }).click();
  await expect(card(page, text).getByRole('button', { name: 'Like this comment, 1', pressed: true })).toBeVisible();
  await expect(card(other, text).getByRole('button', { name: 'Like this comment, 1', pressed: false })).toBeVisible({ timeout: 20_000 });
  await page.reload(); // it is remembered
  await card(page, text).getByRole('button', { name: 'Comments, 1' }).click();
  await expect(card(page, text).getByRole('button', { name: 'Like this comment, 1', pressed: true })).toBeVisible();
  await card(page, text).getByRole('button', { name: 'Report this comment' }).click();
  await page.getByLabel('Spam').check();
  await page.getByRole('button', { name: 'Report message' }).click();
  await expect(page.getByText('Thank you. We will take a look.')).toBeVisible();
  await other.context().close();
});

test('an uploaded photo waits for an administrator, then shows to everyone', async ({ page, browser }) => {
  const text = unique('The view this morning');
  await page.goto('/');
  await page.getByTestId('photo-file').setInputFiles({ name: 'view.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByAltText('The photo you added')).toBeVisible();
  await publish(page, text);
  await expect(page.getByText(/Someone on our team will read this one/)).toBeVisible();

  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, '/admin/messages?status=PENDING_REVIEW');
  const row = admin.getByRole('listitem').filter({ hasText: text });
  const held = row.getByRole('img', { name: /Attached photo/ });
  await held.scrollIntoViewIfNeeded();
  await expect.poll(() => held.evaluate((img) => img.naturalWidth)).toBe(2);
  await row.getByRole('button', { name: 'Approve' }).click();
  await admin.context().close();

  const shown = card(page, text).getByRole('img', { name: /Photo shared by/ });
  await expect(shown).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => shown.evaluate((img) => img.naturalWidth)).toBe(2);
});

test('a photo taken with the camera can be added to a message', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Use camera' }).click();
  const camera = page.getByRole('dialog', { name: 'Take a photo' });
  await camera.getByRole('button', { name: 'Take photo' }).click();
  await camera.getByRole('button', { name: 'Take another' }).click();
  await camera.getByRole('button', { name: 'Take photo' }).click();
  await expect.poll(() => camera.getByAltText('The photo you took').evaluate((img) => img.naturalWidth)).toBeGreaterThan(300);
  await camera.getByRole('button', { name: 'Use this photo' }).click();
  await expect(page.getByAltText('The photo you added')).toBeVisible();
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText(/Someone on our team will read this one/)).toBeVisible();
});
