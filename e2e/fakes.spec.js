import zlib from 'node:zlib';
import { card, expect, goFake, PASSWORD, publish, signIn, test, unique } from './fixtures.js';

const person = (page, name) => page.getByRole('listitem').filter({ hasText: name });

/** A plain 60 × 40 picture, made here so that the tests need no file. */
const PNG = (() => {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [size, check] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    check.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([size, body, check]);
  };
  const header = Buffer.from([0, 0, 0, 60, 0, 0, 0, 40, 8, 2, 0, 0, 0]);
  const pixels = zlib.deflateSync(Buffer.alloc(40 * (1 + 60 * 3), 90).map((v, i) => (i % 181 ? v : 0)));
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', pixels), chunk('IEND', Buffer.alloc(0))]);
})();

/** Two people in two browsers, each wearing a fake. */
async function two(browser, page) {
  const other = await (await browser.newContext()).newPage();
  const [me, them] = [await goFake(page), await goFake(other)];
  return { other, me, them };
}

test('make a fake, get suggestions, and come back to it with the code', async ({ page, browser }) => {
  test.slow(); // many steps, in several browsers
  await page.goto('/');
  await page.getByRole('link', { name: 'Make my fake' }).click();
  const name = page.getByLabel('Name', { exact: true });
  const first = await name.inputValue();
  expect(first).toMatch(/^\w{3,24}$/);
  await page.getByRole('button', { name: 'Suggest a name' }).click();
  expect(await name.inputValue()).not.toBe(first);
  await page.getByRole('button', { name: 'Next eyes' }).click();
  await page.getByRole('button', { name: 'Purple' }).click();

  const submit = page.locator('form').getByRole('button', { name: 'Go fake' });
  await expect(submit).toBeDisabled(); // until they say they are an adult
  const mine = unique('Spoon').replace(' ', '_');
  await name.fill(mine);
  await page.getByRole('checkbox').check();
  await expect(submit).toBeDisabled(); // and have chosen a password
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await submit.click();
  const code = await page.getByTestId('secret-code').textContent();
  await page.getByRole('button', { name: 'I saved it' }).click();
  await publish(page, unique('I am the king of toast'));
  await expect(page.getByRole('article').first()).toContainText(mine);

  const phone = await (await browser.newContext()).newPage();
  await phone.goto('/come-back');
  await phone.getByLabel('Name').fill(mine.toLowerCase());
  await phone.getByLabel('Password', { exact: true }).fill('not the right one');
  await phone.getByRole('button', { name: 'Put my mask on' }).click();
  await expect(phone.getByRole('alert')).toContainText("don't go together");
  await phone.getByRole('button', { name: /Forgot your password/ }).click();
  await phone.getByLabel('Your secret code').fill('WRONG-WRONG-WRONG-WRONG');
  await phone.getByRole('button', { name: 'Put my mask on' }).click();
  await expect(phone.getByRole('alert')).toContainText("doesn't open any fake");
  await phone.getByLabel('Your secret code').fill(code.toLowerCase());
  await phone.getByRole('button', { name: 'Put my mask on' }).click();
  // The code leads to picking a new password, which then works by itself.
  await phone.getByLabel('New password').fill('a brand new goose');
  await phone.getByRole('button', { name: 'Save password' }).click();
  await expect(phone.getByText('Password saved.')).toBeVisible();
  await phone.getByRole('button', { name: 'Sign out' }).click();
  await phone.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click();
  await expect(phone.getByRole('heading', { name: /Real is boring/ })).toBeVisible();
  await phone.goto('/come-back');
  await phone.getByLabel('Name').fill(mine);
  await phone.getByLabel('Password', { exact: true }).fill('a brand new goose');
  await phone.getByRole('button', { name: 'Put my mask on' }).click();
  await expect(phone.getByRole('button', { name: 'Following' })).toBeVisible();
  await phone.goto(`/u/${mine}`);
  await expect(phone.getByRole('link', { name: 'Change my fake' })).toBeVisible();
  await phone.context().close();
});

test('change a fake, and delete it with everything it said', async ({ page }) => {
  const me = await goFake(page);
  const text = unique('Nobody will remember this');
  await page.goto('/');
  await publish(page, text);
  await card(page, text).getByRole('link', { name: me }).click();
  await page.getByRole('link', { name: 'Change my fake' }).click();
  await page.getByRole('textbox', { name: 'Description' }).fill('Now with extra cheese.');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page).toHaveURL(new RegExp(`/u/${me}$`));
  await expect(page.getByText('Now with extra cheese.')).toBeVisible();
  await expect(card(page, text)).toBeVisible();

  await page.goto('/me');
  await page.getByRole('button', { name: 'Delete this fake' }).click();
  await page.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page.getByRole('heading', { name: /Real is boring/ })).toBeVisible();
  await expect(page.getByRole('article').first()).toBeVisible();
  await expect(card(page, text)).toHaveCount(0);
  await page.goto(`/u/${me}`);
  await expect(page.getByRole('heading', { name: 'Nobody by that name' })).toBeVisible();
});

test('find someone, follow them, and read only what they say', async ({ page, browser }) => {
  const { other, me, them } = await two(browser, page);
  const text = unique('Fresh from the moon');
  await other.goto('/');
  await publish(other, text);
  await expect(card(other, text)).toBeVisible();

  await page.goto('/people');
  await page.getByLabel('Search by name').fill(them);
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(1);
  await person(page, them).getByRole('button', { name: `Follow ${them}` }).click();
  await expect(person(page, them).getByRole('button', { name: `Following ${them}` })).toBeVisible();
  await page.goto('/');
  await page.getByRole('button', { name: 'Following' }).click();
  await expect(card(page, text)).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(1);

  await other.goto(`/u/${them}`);
  await other.getByRole('button', { name: '1 follower' }).click();
  await other.getByRole('dialog').getByRole('link', { name: me }).click();
  await expect(other.getByRole('button', { name: `Follow back ${me}` })).toBeVisible();
  await other.context().close();
});

test('someone without a fake is taken to make one, and then back', async ({ page, browser }) => {
  const other = await (await browser.newContext()).newPage();
  const them = await goFake(other);
  await page.goto(`/u/${them}`);
  await page.getByRole('button', { name: 'Say hi' }).click();
  await expect(page.getByRole('heading', { name: 'Who are you today?' })).toBeVisible();
  await goFake(page, { here: true });
  await expect(page).toHaveURL(new RegExp(`/u/${them}$`));
  await other.context().close();
});

test('chat with someone: they accept, both talk, and rules apply', async ({ page, browser }) => {
  const { other, me, them } = await two(browser, page);
  await page.goto(`/u/${them}`);
  await page.getByRole('button', { name: 'Say hi' }).click();
  await page.getByLabel('Your first message').fill('Ahoy, is this the castle?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText(`You can write more once ${them} accepts.`)).toBeVisible();

  await other.goto('/chats');
  await other.getByRole('link', { name: me }).click();
  await other.getByRole('button', { name: 'Accept' }).click();
  await other.getByLabel('Message', { exact: true }).fill('It is. Wipe your feet.');
  await other.getByRole('button', { name: 'Send' }).click();

  const log = page.getByRole('log');
  await expect(log).toContainText('It is. Wipe your feet.', { timeout: 10_000 }); // without a refresh
  await page.getByLabel('Message', { exact: true }).fill('Can you send me some money?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('alert')).toContainText("aren't allowed in chats");
  await page.getByLabel('Message', { exact: true }).fill('My horse is wet.');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(other.getByRole('log')).toContainText('My horse is wet.', { timeout: 10_000 });

  await expect(log.getByRole('img', { name: 'Seen' })).toHaveCount(2, { timeout: 10_000 }); // both of mine

  // Deleting from the list removes it for one side only.
  await page.goto('/chats');
  await page.getByRole('button', { name: `Delete chat with ${them}` }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('No chats yet.')).toBeVisible();
  await expect(other.getByRole('log')).toContainText('My horse is wet.');

  await other.getByRole('button', { name: `Block ${me}` }).click();
  await other.getByRole('dialog').getByRole('button', { name: 'Block', exact: true }).click();
  await expect(other.getByText('No chats yet.')).toBeVisible();
  await page.goto(`/u/${them}`);
  await expect(page.getByRole('heading', { name: 'Nobody by that name' })).toBeVisible();
  await other.context().close();
});

test('a photo takes the place of the drawn face, and can be removed', async ({ page }) => {
  const me = await goFake(page);
  const photo = page.getByRole('main').locator('img');
  await page.goto('/me');
  await page.getByTestId('face-file').setInputFiles({ name: 'potato.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByRole('heading', { name: 'Your photo' })).toBeVisible();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page).toHaveURL(new RegExp(`/u/${me}$`));
  await expect(photo).toHaveAttribute('src', /\/api\/faces\/\w+$/);
  await expect.poll(() => photo.evaluate((img) => img.naturalWidth)).toBe(400);

  await page.goto('/me');
  await page.getByRole('button', { name: 'Use my drawn face' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page).toHaveURL(new RegExp(`/u/${me}$`));
  await expect(page.getByRole('heading', { name: me, exact: true })).toBeVisible();
  await expect(photo).toHaveCount(0);
});

test('answer the question of the day, and read what others answered', async ({ page, browser }) => {
  await goFake(page);
  await page.goto('/');
  const strip = page.getByRole('region', { name: 'Question of the day' });
  const question = await strip.getByRole('paragraph').textContent();
  const text = unique('I would rather not say');
  await strip.getByRole('button', { name: 'Answer' }).click();
  await publish(page, text);
  await expect(card(page, text)).toContainText(question);
  const plain = unique('Nothing to do with it');
  await publish(page, plain);
  await expect(card(page, plain)).not.toContainText(question);

  const other = await (await browser.newContext()).newPage();
  await other.goto('/');
  await other.getByRole('link', { name: /^\d+ answers?$/ }).click();
  await expect(other.getByRole('heading', { name: question })).toBeVisible();
  await expect(card(other, text)).toBeVisible();
  await expect(card(other, plain)).toHaveCount(0);
  await other.context().close();
});

test('two truths and a lie: guess, and the author hears about it', async ({ page, browser }) => {
  const { other, them } = await two(browser, page);
  const claims = ['I have met a ghost', 'I own nine spoons', 'I was born on a boat'].map(unique);
  await other.goto('/');
  await other.getByRole('button', { name: 'Two truths and a lie' }).click();
  for (const [i, claim] of claims.entries()) await other.getByLabel(`Claim ${i + 1}`, { exact: true }).fill(claim);
  await expect(other.getByRole('button', { name: 'Publish' })).toBeDisabled(); // until the lie is marked
  await other.getByText('Lie', { exact: true }).nth(1).click();
  await other.getByRole('button', { name: 'Publish' }).click();
  await expect(card(other, claims[0])).toContainText('The lie');

  await page.goto(`/u/${them}`);
  const game = card(page, claims[0]);
  await expect(game).toContainText('Which one is the lie?');
  await expect(game).not.toContainText('The lie');
  await game.getByRole('button', { name: claims[1] }).click();
  await expect(game).toContainText('You saw right through it.');
  await game.getByRole('button', { name: /^Love/ }).click();

  await expect(other.getByRole('link', { name: "What's new, 2" })).toBeVisible({ timeout: 20_000 }); // without a refresh
  await other.getByRole('link', { name: "What's new, 2" }).click();
  await other.getByRole('link', { name: /guessed which one is your lie/ }).click();
  await expect(card(other, claims[0])).toContainText('100%');
  await expect(other.getByRole('link', { name: "What's new", exact: true })).toBeVisible();
  await other.context().close();
});

test('whoever waits in line meets the next one, and an invite link opens a chat', async ({ page, browser }) => {
  test.slow(); // many steps, in several browsers
  const { other, me, them } = await two(browser, page);
  await page.goto('/chats');
  await page.getByRole('button', { name: 'Surprise me' }).click();
  await expect(page.getByText("Nobody's free right now, so you're in line.")).toBeVisible();
  await page.getByRole('button', { name: 'OK' }).click();
  await expect(page.getByText("You're in line.")).toBeVisible();

  await other.goto('/chats');
  await expect(other.getByText(/1 fake waiting for a surprise chat/)).toBeVisible();
  await other.getByRole('button', { name: 'Surprise me' }).click();
  await expect(other.getByRole('heading', { name: me })).toBeVisible({ timeout: 25_000 });
  await page.reload();
  await expect(page.getByRole('main').getByRole('link', { name: new RegExp(them) })).toBeVisible();

  const friend = await (await browser.newContext()).newPage();
  await page.getByRole('button', { name: 'Fake-chat a friend' }).click();
  const field = page.getByLabel('Your invite link');
  await expect(field).toHaveValue(/\/i\/[\w-]{20,}$/);
  await friend.goto(await field.inputValue());
  await expect(friend.getByRole('heading', { name: `${me} wants to fake-chat with you` })).toBeVisible();
  await friend.getByRole('link', { name: 'Make my fake' }).click();
  const pal = await goFake(friend, { here: true });
  await friend.getByRole('button', { name: 'Start chatting' }).click();
  await friend.getByLabel('Message', { exact: true }).fill('Guess who');
  await friend.getByRole('button', { name: 'Send' }).click();
  await page.keyboard.press('Escape');
  await page.goto('/chats');
  await page.getByRole('link', { name: new RegExp(pal) }).click();
  await expect(page.getByRole('log')).toContainText('Guess who');
  for (const browserPage of [other, friend]) await browserPage.context().close();
});

test('a surprise chat joins two who are both looking', async ({ page, browser }) => {
  const { other, me, them } = await two(browser, page);
  for (const browserPage of [page, other]) {
    await browserPage.goto('/chats');
    await browserPage.getByRole('button', { name: 'Surprise me' }).click();
  }
  await expect(page.getByRole('heading', { name: them })).toBeVisible({ timeout: 15_000 });
  await expect(other.getByRole('heading', { name: me })).toBeVisible({ timeout: 15_000 });
  await page.getByLabel('Message', { exact: true }).fill('Are you the goose?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(other.getByRole('log')).toContainText('Are you the goose?', { timeout: 10_000 });
  await other.context().close();
});

test('vote for the fake of the week', async ({ page, browser }) => {
  const { other, them } = await two(browser, page);
  await page.goto(`/u/${them}`);
  await page.getByRole('button', { name: 'Vote' }).click();
  await expect(page.getByRole('button', { name: 'Voted' })).toBeVisible();
  await page.goto('/people');
  await expect(page.getByRole('region', { name: 'Fake of the week' })).toContainText(them);
  await other.context().close();
});

test('a reported fake can be banned, and what it said is gone', async ({ page, browser }) => {
  const { other, them } = await two(browser, page);
  const text = unique('Trust me, I am a prince');
  await other.goto('/');
  await publish(other, text);
  await page.goto(`/u/${them}`);
  await page.getByRole('button', { name: `Report ${them}` }).click();
  await page.getByLabel('Pretends to be a real person').check();
  await page.getByRole('dialog').getByRole('button', { name: 'Report' }).click();
  await expect(page.getByText('Thank you. We will take a look.')).toBeVisible();

  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, '/admin/fakes/reported');
  const report = admin.getByRole('listitem').filter({ hasText: them });
  await expect(report).toContainText('Pretends to be a real person');
  await report.getByRole('button', { name: /^Ban/ }).click();
  await expect(report).toHaveCount(0);
  await page.goto('/');
  await expect(page.getByRole('article').first()).toBeVisible();
  await expect(card(page, text)).toHaveCount(0);
  for (const browserPage of [other, admin]) await browserPage.context().close();
});

test('an administrator finds someone in the list, reads their messages, bans them and lets them back', async ({ page, browser }) => {
  const me = await goFake(page);
  const text = unique('I invented the spoon');
  await page.goto('/');
  await publish(page, text);
  await expect(card(page, text)).toBeVisible();

  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, '/admin/fakes');
  await admin.getByLabel('Search people').fill(me);
  await admin.getByLabel('Search people').press('Enter');
  const row = admin.getByRole('main').getByRole('listitem').filter({ hasText: me });
  await expect(admin.getByRole('main').getByRole('listitem')).toHaveCount(1);
  expect(await admin.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await row.getByRole('link', { name: '1 message' }).click();
  await expect(admin.getByRole('main').getByRole('listitem')).toHaveCount(1);
  await expect(admin.getByRole('main').getByRole('listitem')).toContainText(text);

  await admin.goto('/admin/fakes');
  await row.getByRole('button', { name: 'Ban' }).click();
  await admin.getByRole('dialog').getByRole('button', { name: 'Ban', exact: true }).click();
  await expect(row).toContainText('Banned');
  await page.goto(`/u/${me}`);
  await expect(page.getByRole('heading', { name: 'Nobody by that name' })).toBeVisible();
  await row.getByRole('button', { name: 'Unban' }).click();
  await expect(row.getByRole('button', { name: 'Ban', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: me, exact: true })).toBeVisible();
  await admin.context().close();
});

test('edit and delete what I said, and nobody else can', async ({ page, browser }) => {
  test.slow();
  await goFake(page);
  await page.goto('/');
  const text = unique('I own nine spoons');
  await publish(page, text);
  await card(page, text).getByRole('button', { name: 'Edit your message' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Your message').fill('Call me on +1 415 555 0132');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  const changed = unique('I own ten spoons');
  await dialog.getByLabel('Your message').fill(changed);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(card(page, changed)).toContainText('edited');

  const other = await (await browser.newContext()).newPage();
  await other.goto('/');
  await expect(card(other, changed)).toContainText('edited');
  await expect(card(other, changed).getByRole('button', { name: 'Report this message' })).toBeVisible();
  await expect(card(other, changed).getByRole('button', { name: 'Delete your message' })).toHaveCount(0);
  await expect(card(other, text)).toHaveCount(0);

  await card(page, changed).getByRole('button', { name: /^Comments/ }).click();
  await card(page, changed).getByLabel('Your comment').fill('Eleven, actually');
  await card(page, changed).getByRole('button', { name: 'Comment', exact: true }).click();
  await card(page, changed).getByRole('button', { name: 'Delete your comment' }).click();
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('Eleven, actually')).toHaveCount(0);

  await card(page, changed).getByRole('button', { name: 'Delete your message' }).click();
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(card(page, changed)).toHaveCount(0);
  await expect(card(other, changed)).toHaveCount(0, { timeout: 20_000 }); // by itself
  await page.reload();
  await expect(page.getByRole('article').first()).toBeVisible();
  await expect(card(page, changed)).toHaveCount(0);
  await other.context().close();
});
