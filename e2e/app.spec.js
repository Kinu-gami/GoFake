import { expect, test } from './fixtures.js';

test('can be installed as an app, and says so when there is no internet', async ({ page, context }) => {
  await page.goto('/');
  const { icons, ...app } = await page.evaluate(() => fetch(document.querySelector('link[rel=manifest]').href).then((r) => r.json()));
  expect(app).toMatchObject({ name: 'GoFake', display: 'standalone', start_url: '/' });
  for (const { src, sizes } of icons) {
    const size = await page.evaluate(async (url) => { const img = new Image(); img.src = url; await img.decode(); return `${img.naturalWidth}x${img.naturalHeight}`; }, src);
    expect(size).toBe(sizes);
  }

  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // from here on, the worker is in charge
  await expect(page.getByRole('heading', { name: 'What the fakes are saying' })).toBeVisible();
  const stored = await page.evaluate(async () => { const all = []; for (const name of await caches.keys()) for (const r of await (await caches.open(name)).keys()) all.push(new URL(r.url).pathname); return all; });
  expect(stored).toEqual(['/offline.html']); // never a page, a chat or a picture

  await context.setOffline(true);
  await page.goto('/people').catch(() => {});
  await expect(page.getByRole('heading', { name: 'Your internet went undercover.' })).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-offline.png` });
  await context.setOffline(false);
  await expect(page.getByRole('heading', { name: 'People', exact: true })).toBeVisible({ timeout: 10_000 }); // by itself
  await expect(page).toHaveURL(/\/people$/);
});
