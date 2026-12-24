import { test as base, expect } from '@playwright/test';

// A 1×1 GIF, so that no test depends on GIPHY's media servers.
const PIXEL = Buffer.from('R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==', 'base64');

export const test = base.extend({
  page: async ({ page }, use) => {
    const problems = [];
    page.on('pageerror', (err) => problems.push(err.message));
    await page.route('https://*.giphy.com/**', (route) => route.fulfill({ contentType: 'image/gif', body: PIXEL }));
    await use(page);
    expect(problems, 'no uncaught errors in the page').toEqual([]);
  },
});
export { expect };

export const PASSWORD = 'three wet spoons';
export const unique = (text) => `${text} ${Math.random().toString(36).slice(2, 8)}`;
export const box = (page) => page.getByRole('textbox', { name: 'Your message' });
export const card = (page, text) => page.getByRole('article').filter({ hasText: text });

export async function publish(page, text) {
  await box(page).fill(text);
  await page.getByRole('button', { name: 'Publish' }).click();
}

/** Makes a fake with a name nobody has, and returns the name. `here` means the form is already open. */
export async function goFake(page, { here = false } = {}) {
  const name = `Fake_${Math.random().toString(36).slice(2, 10)}`;
  if (!here) await page.goto('/go-fake');
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('checkbox').check();
  await page.locator('form').getByRole('button', { name: 'Go fake' }).click();
  await page.getByRole('button', { name: 'I saved it' }).click();
  return name;
}

export async function signIn(page, path = '/admin') {
  await page.goto(path);
  await page.getByLabel('Email').fill(process.env.E2E_ADMIN_EMAIL);
  await page.getByLabel('Password').fill(process.env.E2E_ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('navigation', { name: 'Administration' })).toBeVisible();
}
