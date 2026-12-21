import { box, card, expect, publish, test, unique } from './fixtures.js';

test('write, add an emoji and a GIF, publish, refresh, react and report', async ({ page }) => {
  const text = unique('I have never been outside');
  await page.goto('/');

  await box(page).fill(text);
  await box(page).press('Home');
  await page.getByRole('button', { name: 'Add emoji' }).click();
  const emoji = page.getByRole('dialog', { name: 'Emoji' });
  await emoji.getByPlaceholder('Search emoji').fill('sunflower');
  await emoji.getByRole('gridcell', { name: 'sunflower' }).click();
  await expect(box(page)).toHaveValue(`🌻${text}`);

  await page.getByRole('button', { name: 'Add GIF' }).click();
  await page.getByLabel('Search GIFs').fill('hug');
  await page.getByRole('button', { name: 'hug2 GIF' }).click();
  await expect(page.getByRole('button', { name: 'Remove GIF' })).toBeVisible();

  await page.getByLabel('Display name (optional)').fill('night owl');
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText('Published. Your message is in the feed.')).toBeVisible();
  await expect(page.getByRole('article').first()).toContainText(text);

  await page.reload();
  const mine = card(page, text);
  await expect(mine).toContainText('night owl');
  await expect(mine.getByRole('img', { name: 'hug2 GIF' })).toBeVisible();

  await mine.getByRole('button', { name: 'Love, 0' }).click();
  await expect(mine.getByRole('button', { name: 'Love, 1' })).toHaveAttribute('aria-pressed', 'true');
  await mine.getByRole('button', { name: 'Support, 0' }).click();
  await expect(mine.getByRole('button', { name: 'Love, 0' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.reload();
  await expect(card(page, text).getByRole('button', { name: 'Support, 1' })).toHaveAttribute('aria-pressed', 'true');
  await card(page, text).getByRole('button', { name: 'Support, 1' }).click();
  await expect(card(page, text).getByRole('button', { name: 'Support, 0' })).toBeVisible();

  await card(page, text).getByRole('button', { name: 'Report this message' }).click();
  await page.getByLabel('Spam').check();
  await page.getByRole('button', { name: 'Report message' }).click();
  await expect(page.getByText('Thank you. We will take a look.')).toBeVisible();
});

test('a GIF can be published on its own, and removed before publishing', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Publish' })).toBeDisabled();
  for (const remove of [true, false]) {
    await page.getByRole('button', { name: 'Add GIF' }).click();
    await page.getByLabel('Search GIFs').fill('dance');
    await page.getByRole('button', { name: 'dance1 GIF' }).click();
    if (remove) await page.getByRole('button', { name: 'Remove GIF' }).click();
  }
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByRole('article').first().getByRole('img', { name: 'dance1 GIF' })).toBeVisible();
});

test('a message of any length is published, and opened in full from the feed', async ({ page }) => {
  const start = unique('It is a long story');
  // Different words throughout: the same sentence over and over would be refused as spam.
  const word = (n) => [...String(n)].map((digit) => 'aeiouydrst'[digit]).join('');
  const story = Array.from({ length: 9000 }, (_, n) => word(n * 7 + 1000)).join(' ');
  await page.goto('/');
  await publish(page, `${start}. ${story}\nThat is the end of it.`);
  await expect(page.getByText('Published. Your message is in the feed.')).toBeVisible();
  await page.reload();
  const mine = card(page, start);
  await expect(mine).not.toContainText('That is the end of it.');
  await mine.getByRole('button', { name: 'Read more' }).click();
  await expect(mine).toContainText('That is the end of it.');
  await mine.getByRole('button', { name: 'Show less' }).click();
  await expect(mine).not.toContainText('That is the end of it.');
});

test('spam is refused and the text is kept for editing', async ({ page }) => {
  await page.goto('/');
  const spam = 'Buy now! Special offer, free followers, 50% off with promo code WIN';
  await publish(page, spam);
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(box(page)).toHaveValue(spam);
  await expect(card(page, 'free followers')).toHaveCount(0);
});

test('a message about self-harm is published along with helplines', async ({ page }) => {
  await page.goto('/');
  const text = unique("Some days I don't want to live, and I've never told anyone");
  await publish(page, text);
  await expect(card(page, text)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Support' }).getByRole('link', { name: 'findahelpline.com' })).toBeVisible();
});

test('a lost connection keeps the message, and retrying publishes it once', async ({ page }) => {
  const text = unique('Sent from a tunnel');
  await page.goto('/');
  let dropped = false;
  await page.route('**/api/messages', async (route) => {
    if (route.request().method() !== 'POST' || dropped) return route.continue();
    dropped = true;
    await route.fetch(); // the server receives it, but the answer is lost
    return route.abort('connectionreset');
  });
  await publish(page, text);
  await expect(page.getByRole('alert')).toContainText('reach the server');
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(card(page, text)).toHaveCount(1);
  await page.reload();
  await expect(card(page, text)).toHaveCount(1);
});

test('written HTML is shown as text', async ({ page }) => {
  const text = unique('<img src=x onerror="window.hacked=1"><b>bold</b>');
  await page.goto('/');
  await publish(page, text);
  await expect(card(page, text)).toBeVisible();
  expect(await page.evaluate(() => window.hacked)).toBeUndefined();
});

test('scrolling loads the whole feed', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('article').first()).toBeVisible();
  await expect(async () => {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(page.getByText("You've read everything.")).toBeVisible({ timeout: 500 });
  }).toPass();
  await expect(card(page, 'An older thought, number 44.')).toBeVisible();
});

test('every page opens, fits the screen and has one main heading', async ({ page }) => {
  for (const path of ['/', '/go-fake', '/come-back', '/people', '/about', '/guidelines', '/privacy', '/terms', '/nowhere', '/admin']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(0);
  }
});

test('links move between pages, and back', async ({ page }) => {
  await page.goto('/');
  for (const [link, heading] of [['Rules', 'The rules'], ['About', 'About GoFake'], ['Privacy', 'Privacy policy'], ['Terms', 'Terms of service']]) {
    await page.getByRole('link', { name: link, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  }
  await page.getByRole('link', { name: 'GoFake home' }).click();
  await expect(page.getByRole('article').first()).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'Terms of service' })).toBeVisible();
});

test('the theme follows the device until it is changed, and is remembered', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  expect(await theme()).toBe('night');
  await page.getByRole('button', { name: 'Change to day' }).click();
  await expect.poll(theme).toBe('day');
  await page.reload();
  expect(await theme()).toBe('day');
});
