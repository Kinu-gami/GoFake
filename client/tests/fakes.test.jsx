import { clockTime, dayName } from '../src/utils/time.js';
import { faceFor } from '../src/components/Face.jsx';
import { act, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { expect, it } from 'vitest';
import { Composer } from '../src/components/Composer.jsx';
import { MessageCard } from '../src/components/MessageCard.jsx';
import { LIMITS } from '../src/constants.js';
import Chats from '../src/pages/Chats.jsx';
import ComeBack from '../src/pages/ComeBack.jsx';
import GoFake from '../src/pages/GoFake.jsx';
import Me from '../src/pages/Me.jsx';
import Profile from '../src/pages/Profile.jsx';
import { suggestName } from '../src/utils/names.js';
import { fail, fake, message, show, stubApi } from './helpers.jsx';

const me = fake({ id: 'me', username: 'SirSpoon' });
const wearing = { me: async () => ({ profile: me, unread: 0 }) };
const at = new Date().toISOString();
const chat = (more = {}) => ({ id: 'c1', with: fake(), state: 'OPEN', last: { text: 'Ahoy', mine: false, at }, unread: false, ...more });
const inApp = (
  <Routes>
    <Route path="/go-fake" element={<GoFake />} />
    <Route path="/u/:username" element={<Profile />} />
    <Route path="/chats" element={<p>The list</p>} />
    <Route path="/chats/:id" element={<Chats />} />
    <Route path="/" element={<p>The feed</p>} />
  </Routes>
);

it('suggests names that the server accepts', () => {
  let last;
  for (let i = 0; i < 2000; i += 1) {
    const name = suggestName(last);
    expect(name).toMatch(/^[A-Za-z]+$/);
    expect(name.length).toBeGreaterThanOrEqual(LIMITS.USERNAME_MIN);
    expect(name.length).toBeLessThanOrEqual(LIMITS.USERNAME_MAX);
    expect(name).not.toBe(last);
    last = name;
  }
});

it('makes a fake, keeps it when the name is taken, and shows the code once', async () => {
  const { goFake } = stubApi({ goFake: async (f) => ({ profile: fake(f), code: 'AAAAA-BBBBB-CCCCC-DDDDD' }) });
  goFake.mockRejectedValueOnce(fail('USERNAME_TAKEN', 'Someone already goes by that name.'));
  const { user } = show(inApp, '/go-fake');
  const name = await screen.findByLabelText('Name');
  await user.clear(name);
  await user.type(name, 'Lady Lemon');
  expect(name).toHaveValue('Lady_Lemon');
  const submit = screen.getByRole('button', { name: 'Go fake' });
  expect(submit).toBeDisabled();
  await user.click(screen.getByRole('checkbox'));
  expect(submit).toBeDisabled();
  await user.type(screen.getByLabelText('Password'), 'three wet spoons');
  await user.click(submit);
  expect(await screen.findByRole('alert')).toHaveTextContent('already goes by that name');
  expect(name).toHaveValue('Lady_Lemon');
  await user.click(submit);
  expect(await screen.findByText('AAAAA-BBBBB-CCCCC-DDDDD')).toBeInTheDocument();
  expect(goFake.mock.calls[1][0]).toMatchObject({ username: 'Lady_Lemon', password: 'three wet spoons', adult: true, avatar: { color: expect.any(Number) } });
  await user.click(screen.getByRole('button', { name: 'I saved it' }));
  expect(screen.getByText('The feed')).toBeInTheDocument();
});

it('posts as the fake, without asking for a name', async () => {
  const { publish } = stubApi(wearing);
  const { user } = show(<Composer onAdd={() => {}} />);
  expect(await screen.findByText('SirSpoon')).toBeInTheDocument();
  expect(screen.queryByLabelText(/display name/i)).toBeNull();
  await user.type(screen.getByLabelText('Your message'), 'Hi');
  await user.click(screen.getByRole('button', { name: 'Publish' }));
  await waitFor(() => expect(publish).toHaveBeenCalled());
});

it('links a message to its fake, and not one from nobody', () => {
  stubApi();
  show(<><MessageCard message={message({ displayName: 'Noodle', author: fake({ username: 'Noodle' }) })} /><MessageCard message={message({ displayName: 'Guest', author: null })} /></>);
  expect(screen.getByRole('link', { name: 'Noodle' })).toHaveAttribute('href', '/u/Noodle');
  expect(screen.queryByRole('link', { name: 'Guest' })).toBeNull();
});

it('follows from a profile, and sends visitors without a fake to make one', async () => {
  let person = { ...fake(), followers: 1, following: 0, isMe: false, iFollow: false, followsMe: true, iBlocked: false, chatId: null };
  const { follow } = stubApi({ ...wearing, person: async () => person, follow: async () => (person = { ...person, iFollow: true, followers: 2 }) });
  const first = show(inApp, '/u/CaptainNoodle');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Follow back CaptainNoodle' })).toBeEnabled());
  await act(async () => {});
  await first.user.click(screen.getByRole('button', { name: 'Follow back CaptainNoodle' }));
  expect(await screen.findByRole('button', { name: 'Following CaptainNoodle' })).toBeInTheDocument();
  expect(follow).toHaveBeenCalledWith('CaptainNoodle', true);
  first.unmount();

  stubApi({ person: async () => person });
  const { user } = show(inApp, '/u/CaptainNoodle');
  await user.click(await screen.findByRole('button', { name: 'Say hi' }));
  expect(await screen.findByRole('heading', { name: 'Who are you today?' })).toBeInTheDocument();
});

it('talks in an open chat, keeps refused text, and never sends twice', async () => {
  let messages = [{ id: 'm1', text: 'Ahoy', mine: false, at }];
  const { say, readChat } = stubApi({
    ...wearing,
    chats: async () => [chat()],
    chat: async () => ({ chat: chat({ unread: true }), items: messages, nextCursor: null }),
    readChat: async () => {},
    say: async (_id, { text }) => {
      const sent = { id: `m${messages.length + 1}`, text, mine: true, at };
      messages = [...messages, sent];
      return { message: sent, support: false };
    },
  });
  say.mockRejectedValueOnce(fail('NETWORK', 'Offline'));
  const { user } = show(inApp, '/chats/c1');
  const log = await screen.findByRole('log');
  expect(log).toHaveTextContent('Ahoy');
  await waitFor(() => expect(readChat).toHaveBeenCalledWith('c1'));
  const field = screen.getByLabelText('Message');
  await user.type(field, 'Hello{Shift>}{Enter}{/Shift}there{Enter}');
  expect(await screen.findByRole('alert')).toHaveTextContent('Offline');
  expect(field).toHaveValue('Hello\nthere');
  await user.click(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() => expect(field).toHaveValue(''));
  expect(within(log).getAllByText(/Hello/)).toHaveLength(1);
  expect(say.mock.calls[1][1]).toEqual(say.mock.calls[0][1]);
});

it('asks before a chat starts', async () => {
  let state = 'ASKED_ME';
  const { acceptChat } = stubApi({
    ...wearing,
    chats: async () => [chat({ state })],
    chat: async () => ({ chat: chat({ state }), items: [{ id: 'm1', text: 'Ahoy', mine: false, at }], nextCursor: null }),
    acceptChat: async () => { state = 'OPEN'; },
  });
  const { user } = show(inApp, '/chats/c1');
  expect(await screen.findByText('CaptainNoodle wants to chat with you.')).toBeInTheDocument();
  expect(screen.queryByLabelText('Message')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Accept' }));
  expect(await screen.findByLabelText('Message')).toBeInTheDocument();
  expect(acceptChat).toHaveBeenCalledWith('c1');
});

it('comes back with a password, or with the code and then a new password', async () => {
  const { comeBack, setPassword } = stubApi({
    blocked: async () => [],
    comeBack: async () => ({ profile: { ...me, hasPassword: true } }),
    setPassword: async () => {},
  });
  comeBack.mockRejectedValueOnce(fail('WRONG_PASSWORD', "That name and password don't go together."));
  const { user } = show(<Routes><Route path="/come-back" element={<ComeBack />} /><Route path="/me" element={<Me />} /></Routes>, '/come-back');
  await user.type(screen.getByLabelText('Name'), 'SirSpoon');
  await user.type(screen.getByLabelText('Password'), 'wrong{Enter}');
  expect(await screen.findByRole('alert')).toHaveTextContent("don't go together");
  expect(comeBack).toHaveBeenLastCalledWith({ username: 'SirSpoon', password: 'wrong' });
  await user.click(screen.getByRole('button', { name: /Forgot your password/ }));
  expect(screen.queryByRole('alert')).toBeNull();
  stubApi({ ...wearing, me: async () => ({ profile: { ...me, hasPassword: true }, unread: 0, news: 0 }), blocked: async () => [] });
  await user.type(screen.getByLabelText('Your secret code'), 'AAAAA-BBBBB{Enter}');
  const field = await screen.findByLabelText('New password');
  expect(comeBack).toHaveBeenLastCalledWith({ code: 'AAAAA-BBBBB' });
  await user.type(field, 'short');
  expect(screen.getByRole('button', { name: 'Save password' })).toBeDisabled();
  await user.type(field, ' wet spoons{Enter}');
  expect(await screen.findByText('Password saved.')).toBeInTheDocument();
  expect(setPassword).toHaveBeenCalledWith('short wet spoons');
});

it('warns before signing out of a fake without a password', async () => {
  const { signOut } = stubApi({ me: async () => ({ profile: { ...me, hasPassword: false }, unread: 0, news: 0 }), blocked: async () => [], signOut: async () => {} });
  const { user } = show(<Me />);
  expect(await screen.findByText(/has no password yet/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Sign out' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Add a password first.');
  expect(signOut).not.toHaveBeenCalled();
});

it('draws the same face for the same anonymous message, and different ones for others', () => {
  expect(faceFor('m1')).toEqual(faceFor('m1'));
  const faces = new Set(['m1', 'm2', 'm3', 'm4', 'm5', 'm6'].map((id) => JSON.stringify(faceFor(id))));
  expect(faces.size).toBeGreaterThan(3);
  for (const value of Object.values(faceFor('anything'))) expect(Number.isInteger(value)).toBe(true);
});

it('deletes a chat from the list, only after asking', async () => {
  let chats = [chat(), chat({ id: 'c2', state: 'ASKED_ME', with: fake({ username: 'LadyLemon' }) })];
  const { deleteChat } = stubApi({
    me: async () => ({ profile: fake({ id: 'me', username: 'SirSpoon' }), unread: 0, news: 0 }),
    surpriseStatus: async () => ({ around: 0, waiting: 0, inLine: null }),
    chats: async () => chats,
    deleteChat: async (id) => { chats = chats.filter((c) => c.id !== id); },
  });
  const { user } = show(<Chats />, '/chats');
  await user.click(await screen.findByRole('button', { name: 'Delete chat with LadyLemon' }));
  expect(screen.getByText(/turns down their request/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(deleteChat).not.toHaveBeenCalled();

  await user.click(screen.getByRole('button', { name: 'Delete chat with LadyLemon' }));
  await user.click(screen.getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(screen.queryByText('LadyLemon')).toBeNull());
  expect(deleteChat).toHaveBeenCalledExactlyOnceWith('c2');
  expect(screen.getByRole('button', { name: 'Delete chat with CaptainNoodle' })).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('shows when each message was sent, under the day it was sent', async () => {
  const daysAgo = (n, hour) => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(hour, 5, 0, 0); return d.toISOString(); };
  const items = [
    { id: 'm1', text: 'Ahoy', mine: false, at: daysAgo(1, 9) },
    { id: 'm2', text: 'Morning', mine: true, at: daysAgo(1, 10) },
    { id: 'm3', text: 'Still here?', mine: false, at: daysAgo(0, 0) },
  ];
  stubApi({ ...wearing, chats: async () => [chat()], chat: async () => ({ chat: chat(), items, nextCursor: null }), readChat: async () => {} });
  show(inApp, '/chats/c1');
  const log = await screen.findByRole('log');
  for (const { at: sent } of items) expect(within(log).getByText(clockTime(sent))).toHaveAttribute('dateTime', sent);
  expect(within(log).getAllByText('Yesterday')).toHaveLength(1);
  expect(within(log).getAllByText('Today')).toHaveLength(1);
});

it('always writes am or pm', () => {
  expect(clockTime(new Date(2026, 0, 1, 0, 5))).toMatch(/^12:05\sam$/);
  expect(clockTime(new Date(2026, 0, 1, 16, 2))).toMatch(/^4:02\spm$/);
});

it('names days by the calendar, not by 24 hours', () => {
  const now = new Date(2026, 0, 1, 0, 10).getTime();
  expect(dayName(new Date(2026, 0, 1, 0, 1), now)).toBe('Today');
  expect(dayName(new Date(2025, 11, 31, 23, 59), now)).toBe('Yesterday');
  expect(dayName(new Date(2025, 11, 30, 23, 59), now)).toBe('Tue, Dec 30, 2025');
});

it('has sleepy eyes on my own messages that open once they are read', async () => {
  const items = [
    { id: 'm1', text: 'Ahoy', mine: false, at },
    { id: 'm2', text: 'Hello', mine: true, at, seen: true },
    { id: 'm3', text: 'Anyone?', mine: true, at, seen: false },
  ];
  stubApi({ ...wearing, chats: async () => [chat()], chat: async () => ({ chat: chat(), items, nextCursor: null }), readChat: async () => {} });
  show(inApp, '/chats/c1');
  const log = await screen.findByRole('log');
  expect(within(log).getAllByRole('img').map((eyes) => eyes.getAttribute('aria-label'))).toEqual(['Seen', 'Sent']);
});
