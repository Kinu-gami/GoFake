import { screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { expect, it } from 'vitest';
import { Composer } from '../src/components/Composer.jsx';
import { Portrait } from '../src/components/Portrait.jsx';
import Chats from '../src/pages/Chats.jsx';
import GoFake from '../src/pages/GoFake.jsx';
import Home from '../src/pages/Home.jsx';
import Invite from '../src/pages/Invite.jsx';
import Me from '../src/pages/Me.jsx';
import Message from '../src/pages/Message.jsx';
import News from '../src/pages/News.jsx';
import People from '../src/pages/People.jsx';
import { fail, fake, message, show, stubApi } from './helpers.jsx';

const me = fake({ id: 'me', username: 'SirSpoon' });
const wearing = { me: async () => ({ profile: me, unread: 0, news: 0 }) };
const question = { day: '2026-12-19', text: 'Why are you banned from the zoo?', answers: 2, isToday: true };
const CLAIMS = ['I met a ghost', 'I own nine spoons', 'I was born on a boat'];
const asked = { claims: CLAIMS, guesses: 3, myGuess: null, lie: null, counts: null };

it('shows a photo, and the drawn face when it does not load', () => {
  stubApi();
  const { container } = show(<Portrait fake={fake({ photo: 'abc', crowned: true })} />);
  const img = container.querySelector('img');
  expect(img).toHaveAttribute('src', '/api/faces/abc');
  expect(screen.getByText('Fake of the week.')).toBeInTheDocument();
  img.dispatchEvent(new Event('error'));
  return waitFor(() => {
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('svg[viewBox="0 0 100 100"]')).not.toBeNull();
  });
});

it('leaves the photo alone unless it was changed, and can remove it', async () => {
  const worn = { ...me, photo: 'abc' };
  const { changeFake } = stubApi({
    me: async () => ({ profile: worn, unread: 0, news: 0 }),
    config: async () => ({ gifsEnabled: false, captchaSiteKey: null, facePhotos: true }),
    blocked: async () => [],
    changeFake: async () => { throw fail('PROFILE_REJECTED', 'No.'); }, // stays on the form
  });
  const { user } = show(<Me />);
  await user.click(await screen.findByRole('button', { name: 'Save' }));
  await waitFor(() => expect(changeFake).toHaveBeenCalledTimes(1));
  expect(changeFake.mock.calls[0][0]).not.toHaveProperty('photo');
  await user.click(screen.getByRole('button', { name: 'Use my drawn face' }));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(changeFake).toHaveBeenCalledTimes(2));
  expect(changeFake.mock.calls[1][0].photo).toBeNull();
});

it('offers photos only where something can check them', async () => {
  stubApi({ config: async () => ({ gifsEnabled: false, captchaSiteKey: null, facePhotos: false }) });
  show(<GoFake />);
  expect(await screen.findByRole('button', { name: 'Shuffle face' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Use a photo' })).toBeNull();
});

it('answers the question of the day, and goes back to an ordinary message', async () => {
  const { publish } = stubApi({ ...wearing, question: async () => question });
  const { user } = show(<Home />);
  await user.click(await screen.findByRole('button', { name: 'Answer' }));
  const box = screen.getByLabelText('Your message');
  expect(box).toHaveFocus();
  await user.type(box, 'I taught the parrots');
  await user.click(screen.getByRole('button', { name: 'Publish' }));
  await waitFor(() => expect(publish).toHaveBeenCalled());
  expect(publish.mock.calls[0][0]).toMatchObject({ content: 'I taught the parrots', question: '2026-12-19' });
  expect(await screen.findByRole('button', { name: 'Answer' })).toBeInTheDocument();
  await user.type(screen.getByLabelText('Your message'), 'Hello');
  await user.click(screen.getByRole('button', { name: 'Publish' }));
  await waitFor(() => expect(publish).toHaveBeenCalledTimes(2));
  expect(publish.mock.calls[1][0]).not.toHaveProperty('question');
});

it('writes two truths and a lie, once everything is filled in', async () => {
  const { publish } = stubApi(wearing);
  const { user } = show(<Composer onAdd={() => {}} />);
  await screen.findByText('SirSpoon');
  await user.click(screen.getByRole('button', { name: 'Two truths and a lie' }));
  const send = screen.getByRole('button', { name: 'Publish' });
  for (const [i, claim] of CLAIMS.entries()) await user.type(screen.getByLabelText(`Claim ${i + 1}`), claim);
  expect(send).toBeDisabled();
  await user.click(screen.getByLabelText('Claim 2 is the lie'));
  await user.click(screen.getByLabelText('Claim 1'));
  await user.paste('x'.repeat(120));
  expect(send).toBeDisabled();
  expect(screen.getByText("That's over 120 characters.")).toBeInTheDocument();
  await user.clear(screen.getByLabelText('Claim 1'));
  await user.type(screen.getByLabelText('Claim 1'), CLAIMS[0]);
  await user.click(send);
  await waitFor(() => expect(publish).toHaveBeenCalled());
  expect(publish.mock.calls[0][0]).toMatchObject({ claims: CLAIMS, lie: 1 });
  expect(publish.mock.calls[0][0]).not.toHaveProperty('content');
  expect(await screen.findByLabelText('Your message')).toBeInTheDocument();
});

it('hides the lie until someone has guessed', async () => {
  const { guess } = stubApi({
    ...wearing,
    feed: async () => ({ items: [message({ content: CLAIMS.join('\n'), game: asked })], nextCursor: null }),
    comments: async () => ({ items: [], nextCursor: null }),
    guess: async () => ({ ...asked, guesses: 4, myGuess: 0, lie: 1, counts: [1, 2, 1] }),
  });
  const { user } = show(<Routes><Route path="/m/:id" element={<Message />} /></Routes>, `/m/${'a'.repeat(24)}`);
  const game = await screen.findByRole('group', { name: 'Two truths and a lie' });
  expect(game).toHaveTextContent('3 guesses');
  expect(within(game).queryByText('The lie')).toBeNull();
  await waitFor(() => expect(screen.getByText('SirSpoon')).toBeInTheDocument());
  await user.click(within(game).getByRole('button', { name: CLAIMS[0] }));
  expect(await within(game).findByText('The lie')).toBeInTheDocument();
  expect(guess).toHaveBeenCalledWith('a'.repeat(24), 0);
  expect(game).toHaveTextContent('You got fooled.');
  expect(game).toHaveTextContent('50%');
  expect(within(game).queryByRole('button')).toBeNull();
});

it('lists what is new, and marks it as seen', async () => {
  const at = new Date().toISOString();
  const row = { from: null, name: null, messageId: null, text: '', count: null, at, isNew: false };
  const { noticesSeen } = stubApi({
    ...wearing,
    noticesSeen: async () => {},
    notices: async () => [
      { ...row, id: '1', kind: 'follow', from: fake(), isNew: true },
      { ...row, id: '2', kind: 'comment', name: 'Passer-by', messageId: 'm1', text: 'Ha!' },
      { ...row, id: '3', kind: 'reaction', messageId: 'm1', text: 'Ahoy', count: 7 },
      { ...row, id: '4', kind: 'guess', messageId: 'm2', text: 'I met a ghost', count: 1 },
      { ...row, id: '5', kind: 'crown' },
    ],
  });
  show(<News />);
  expect(await screen.findByRole('link', { name: /CaptainNoodle follows you.*New/ })).toHaveAttribute('href', '/u/CaptainNoodle');
  expect(screen.getByRole('link', { name: /Passer-by commented/ })).toHaveAttribute('href', '/m/m1');
  expect(screen.getByText('7 reactions to your message.')).toBeInTheDocument();
  expect(screen.getByText('Someone guessed which one is your lie.')).toBeInTheDocument();
  expect(screen.getByText('You are the fake of the week!')).toBeInTheDocument();
  await waitFor(() => expect(noticesSeen).toHaveBeenCalled());
});

it('puts you in line for a surprise chat, lets you leave it, and opens a match', async () => {
  let chatId = null;
  const chat = { id: 'c9', with: fake(), state: 'OPEN', last: { text: '', mine: false, at: new Date().toISOString() }, unread: true };
  const { stopWaiting } = stubApi({
    ...wearing,
    chats: async () => [chat],
    chat: async () => ({ chat, items: [], nextCursor: null }),
    readChat: async () => {},
    surpriseChat: async () => ({ chatId }),
    stopWaiting: async () => {},
    surpriseStatus: async () => ({ around: 3, waiting: 1, inLine: null }),
  });
  const { user } = show(<Routes><Route path="/chats" element={<Chats />} /><Route path="/chats/:id" element={<Chats />} /></Routes>, '/chats');
  expect(await screen.findByText('A surprise chat. Say hi!')).toBeInTheDocument();
  expect(await screen.findByText(/3 fakes around now/)).toHaveTextContent('3 fakes around now, 1 fake waiting for a surprise chat.');
  await user.click(screen.getByRole('button', { name: 'Surprise me' }));
  expect(await screen.findByText("Nobody's free right now, so you're in line.")).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'OK' }));
  expect(stopWaiting).not.toHaveBeenCalled(); // closing keeps the place in line
  await user.click(screen.getByRole('button', { name: 'Surprise me' }));
  await user.click(await screen.findByRole('button', { name: 'Leave the line' }));
  expect(stopWaiting).toHaveBeenCalled();
  chatId = 'c9';
  await user.click(screen.getByRole('button', { name: 'Surprise me' }));
  expect(await screen.findByText('You two just met. Who goes first?')).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('shows the winner and who is ahead, but not while searching', async () => {
  const winner = { ...fake({ crowned: true }), votes: 12 };
  const leader = { ...fake({ id: 'x', username: 'LadyLemon' }), votes: 1 };
  stubApi({ people: async () => ({ items: [], nextCursor: null }), crown: async () => ({ winner, leaders: [leader], myVote: null, endsAt: new Date(Date.now() + 3 * 86_400_000).toISOString() }) });
  const { user } = show(<People />);
  const crown = await screen.findByRole('region', { name: 'Fake of the week' });
  expect(crown).toHaveTextContent('won last week with 12 votes');
  expect(within(crown).getByRole('link', { name: /LadyLemon.*1 vote/ })).toHaveAttribute('href', '/u/LadyLemon');
  expect(crown).toHaveTextContent('3 days left');
  await user.type(screen.getByLabelText('Search by name'), 'x');
  expect(screen.queryByRole('region', { name: 'Fake of the week' })).toBeNull();
});

it('takes a friend from an invite into a chat, making a fake first if need be', async () => {
  const from = fake({ username: 'Host' });
  stubApi({ invite: async () => ({ from, isMine: false }) });
  const paths = (
    <Routes>
      <Route path="/i/:token" element={<Invite />} />
      <Route path="/go-fake" element={<p>Make one</p>} />
      <Route path="/chats/:id" element={<p>The chat</p>} />
    </Routes>
  );
  const first = show(paths, '/i/abcdefghijklmnopqrstuv');
  expect(await screen.findByRole('heading', { name: 'Host wants to fake-chat with you' })).toBeInTheDocument();
  await first.user.click(screen.getByRole('link', { name: 'Make my fake' }));
  expect(screen.getByText('Make one')).toBeInTheDocument();
  first.unmount();

  const { acceptInvite } = stubApi({ ...wearing, invite: async () => ({ from, isMine: false }), acceptInvite: async () => ({ chatId: 'c1' }) });
  const { user } = show(paths, '/i/abcdefghijklmnopqrstuv');
  await user.click(await screen.findByRole('button', { name: 'Start chatting' }));
  expect(await screen.findByText('The chat')).toBeInTheDocument();
  expect(acceptInvite).toHaveBeenCalledWith('abcdefghijklmnopqrstuv');
});
