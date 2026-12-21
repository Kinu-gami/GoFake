import crypto from 'node:crypto';
import { card, expect, publish, signIn, test, unique } from './fixtures.js';

test('a held message stays private until an administrator approves it, then can be removed', async ({ page, browser }) => {
  const text = unique("I swear I'll kill him if he eats my lunch again");
  await page.goto('/');
  await publish(page, text);
  await expect(page.getByText(/Someone on our team will read this one/)).toBeVisible();
  await page.reload();
  await expect(page.getByRole('article').first()).toBeVisible();
  await expect(card(page, text)).toHaveCount(0);

  const context = await browser.newContext();
  const admin = await context.newPage();
  await signIn(admin, '/admin/messages?status=PENDING_REVIEW');
  const row = admin.getByRole('listitem').filter({ hasText: text });
  await expect(row).toContainText('Threats');
  await row.getByRole('button', { name: 'Approve' }).click();
  await expect(row).toHaveCount(0);
  await page.reload();
  await expect(card(page, text)).toBeVisible();

  await admin.goto('/admin/messages');
  await admin.getByRole('listitem').filter({ hasText: text }).getByRole('button', { name: 'Remove' }).click();
  await expect(admin.getByRole('listitem').filter({ hasText: text })).toContainText('Removed');
  await page.reload();
  await expect(page.getByRole('article').first()).toBeVisible();
  await expect(card(page, text)).toHaveCount(0);

  await admin.goto('/admin/audit');
  await expect(admin.getByRole('cell', { name: 'Set a message to removed' }).first()).toBeVisible();
  await context.close();
});

test('an administrator handles a report', async ({ page }) => {
  const text = unique('Please report me');
  await page.goto('/');
  await publish(page, text);
  await card(page, text).getByRole('button', { name: 'Report this message' }).click();
  await page.getByLabel('Harassment').check();
  await page.getByRole('button', { name: 'Report message' }).click();
  await expect(page.getByText('Thank you. We will take a look.')).toBeVisible();

  await signIn(page, '/admin/reports');
  const report = page.getByRole('listitem').filter({ hasText: text });
  await report.getByRole('button', { name: 'Remove message' }).click();
  await expect(report).toHaveCount(0);
  await page.goto('/');
  await expect(page.getByRole('article').first()).toBeVisible();
  await expect(card(page, text)).toHaveCount(0);
});

test('ads are created, labelled, placed at the set frequency, switched off and deleted', async ({ page, isMobile }) => {
  await signIn(page, '/admin/ads');
  for (const placement of ['feed', 'banner', 'sidebar']) {
    await page.getByRole('button', { name: 'New ad' }).click();
    await page.getByLabel('Placement').selectOption(placement);
    await page.getByLabel('Title').fill(`Tea for ${placement}`);
    await page.getByLabel('Destination URL').fill('https://tea.example/shop');
    await page.getByRole('button', { name: 'Save ad' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await page.getByLabel('Messages between ads').fill('4');
  await page.getByRole('button', { name: 'Save placements' }).click();
  await expect(page.getByText('Placements saved.')).toBeVisible();

  await page.goto('/');
  const banner = page.locator('[data-placement=banner]');
  await expect(banner).toContainText('Sponsored');
  await expect(banner.getByRole('link')).toHaveAttribute('rel', /sponsored/);
  await expect(page.locator('[data-placement=sidebar]')).toBeVisible({ visible: !isMobile });
  const inFeed = page.locator('[data-placement=feed]').first();
  await expect(inFeed).toContainText('Tea for feed');
  const before = await inFeed.evaluate((el) => {
    let count = 0;
    for (let n = el.parentElement.parentElement.previousElementSibling; n; n = n.previousElementSibling) count += n.querySelector('article') ? 1 : 0;
    return count;
  });
  expect(before).toBe(4);

  await page.goto('/admin/ads');
  await page.getByLabel('Banner above the messages').uncheck();
  await page.getByRole('button', { name: 'Save placements' }).click();
  await expect(page.getByText('Placements saved.')).toBeVisible();
  await page.goto('/');
  await expect(inFeed).toBeVisible();
  await expect(banner).toHaveCount(0);

  await page.goto('/admin/ads');
  await page.getByLabel('Banner above the messages').check();
  await page.getByRole('button', { name: 'Save placements' }).click();
  for (const placement of ['feed', 'banner', 'sidebar']) {
    await page.getByRole('button', { name: `Delete Tea for ${placement}` }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete ad' }).click();
    await expect(page.getByRole('button', { name: `Delete Tea for ${placement}` })).toHaveCount(0);
  }
});

test('administration needs a valid sign-in, and signing out ends it', async ({ page }) => {
  expect((await page.request.get('/api/admin/messages')).status()).toBe(401);
  await page.goto('/admin');
  await page.getByLabel('Email').fill('e2e@example.test');
  await page.getByLabel('Password').fill('not the password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toBeVisible();

  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await page.getByRole('link', { name: 'Moderation' }).click();
  await expect(page.getByText('Why messages were flagged')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  expect((await page.request.get('/api/admin/messages')).status()).toBe(401);
});

/** What an authenticator app does with the key. */
function phoneCode(key, stepsAhead = 0) {
  const bits = [...key.replace(/\s/g, '')].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const bytes = Buffer.from(bits.match(/.{8}/g).map((b) => Number.parseInt(b, 2)));
  const step = Buffer.alloc(8);
  step.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + stepsAhead));
  const digest = crypto.createHmac('sha1', bytes).update(step).digest();
  return String((digest.readUInt32BE(digest[19] & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

test('a phone code protects signing in, and can be turned off again', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: 'Add a code from your phone' }).click();
  await page.getByLabel('Your password').fill(process.env.E2E_ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Set up' }).click();
  const qr = page.getByRole('img', { name: /QR code/ });
  await expect(qr).toBeVisible();
  expect(await qr.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  const key = await page.locator('form .font-mono').innerText();
  await page.getByLabel('The 6-digit code').fill(phoneCode(key));
  await page.getByRole('button', { name: 'Turn on' }).click();
  const recovery = page.getByRole('list', { name: 'Recovery codes' }).getByRole('listitem');
  await expect(recovery).toHaveCount(8);
  const spare = await recovery.allInnerTexts();
  await page.getByRole('button', { name: "I've saved them" }).click();
  await expect(page.getByRole('heading', { name: 'Phone codes are on' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();

  await page.getByLabel('Email').fill(process.env.E2E_ADMIN_EMAIL);
  await page.getByLabel('Password').fill(process.env.E2E_ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Code', { exact: true }).fill('not-a-code');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText("That code didn't work");
  await page.getByLabel('Code', { exact: true }).fill(phoneCode(key, 1)); // the current one is used up
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('navigation', { name: 'Administration' })).toBeVisible();

  await page.goto('/admin/security');
  await page.getByLabel('Your password').fill(process.env.E2E_ADMIN_PASSWORD);
  await page.getByLabel('Code from your phone').fill(spare[0]);
  await page.getByRole('button', { name: 'Turn off phone codes' }).click();
  await expect(page.getByRole('button', { name: 'Set up' })).toBeVisible();
});

test('unclear messages can be rejected or accepted without anyone looking', async ({ page, browser }) => {
  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, '/admin/moderation');
  const choose = async (name) => {
    await admin.getByRole('radio', { name }).click();
    await expect(admin.getByRole('radio', { name })).toBeChecked();
    await expect(admin.getByRole('radio', { name })).toBeEnabled();
  };
  try {
    await choose('Reject automatically');
    await page.goto('/');
    await publish(page, unique("I swear I'll kill him if he touches my food"));
    await expect(page.getByRole('alert')).toContainText("couldn't be sure");

    await choose('Accept automatically');
    const text = unique('Have a look at https://some-small-blog.example/post');
    await publish(page, text);
    await expect(card(page, text)).toBeVisible();
    await admin.goto(`/admin/messages?q=${encodeURIComponent(text)}`);
    await expect(admin.getByText('Unclear, decided automatically')).toBeVisible();
  } finally {
    await admin.goto('/admin/moderation');
    await choose('Wait for me');
    await admin.context().close();
  }
});
