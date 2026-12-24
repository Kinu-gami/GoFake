import { screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { expect, it } from 'vitest';
import Home from '../src/pages/Home.jsx';
import Message from '../src/pages/Message.jsx';
import { fail, fake, message, show, stubApi } from './helpers.jsx';

const me = fake({ id: 'me', username: 'SirSpoon' });
const mine = message({ id: 'mine', author: me, displayName: 'SirSpoon', content: 'I own nine spoons' });
const theirs = message({ id: 'theirs', author: fake(), displayName: 'CaptainNoodle', content: 'Ahoy' });
const wearing = {
  me: async () => ({ profile: me, unread: 0, news: 0 }),
  people: async () => ({ items: [], nextCursor: null }),
  crown: async () => ({ current: null, leading: [] }),
};
const post = (text) => screen.getByText(text).closest('article');

it('edits my message, keeps it when the change is refused, and offers nothing on others', async () => {
  const { editMessage } = stubApi({
    ...wearing,
    feed: async () => ({ items: [mine, theirs], nextCursor: null }),
    editMessage: async (_id, content) => ({ message: { ...mine, content, edited: true }, support: false }),
  });
  editMessage.mockRejectedValueOnce(fail('MESSAGE_REJECTED', 'Not like that.'));
  const { user } = show(<Home />);
  await user.click(await screen.findByRole('button', { name: 'Edit your message' }));
  expect(screen.getAllByRole('button', { name: 'Edit your message' })).toHaveLength(1);
  expect(within(post('Ahoy')).getByRole('button', { name: 'Report this message' })).toBeInTheDocument();

  const dialog = within(screen.getByRole('dialog'));
  const field = dialog.getByLabelText('Your message');
  expect(field).toHaveValue('I own nine spoons');
  expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
  await user.clear(field);
  await user.type(field, 'I own ten');
  await user.click(dialog.getByRole('button', { name: 'Save' }));
  expect(await dialog.findByRole('alert')).toHaveTextContent('Not like that.');
  expect(field).toHaveValue('I own ten');
  await user.click(dialog.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(post('I own ten')).toHaveTextContent('edited');
  expect(screen.queryByText('I own nine spoons')).toBeNull();
});

it('loads all of a long message before editing it', async () => {
  const long = 'word '.repeat(400).trim();
  const { message: whole } = stubApi({
    ...wearing,
    feed: async () => ({ items: [{ ...mine, content: 'word word', truncated: true }], nextCursor: null }),
    message: async () => ({ ...mine, content: long }),
  });
  const { user } = show(<Home />);
  await user.click(await screen.findByRole('button', { name: 'Edit your message' }));
  await waitFor(() => expect(within(screen.getByRole('dialog')).getByLabelText('Your message')).toHaveValue(long));
  expect(whole).toHaveBeenCalledWith('mine');
});

it('deletes my message after asking, and its own page says it is gone', async () => {
  const { deleteMessage } = stubApi({
    ...wearing,
    feed: async () => ({ items: [mine], nextCursor: null }),
    comments: async () => ({ items: [], nextCursor: null }),
    deleteMessage: async () => {},
  });
  const { user } = show(<Routes><Route path="/m/:id" element={<Message />} /></Routes>, '/m/mine');
  await user.click(await screen.findByRole('button', { name: 'Delete your message' }));
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(deleteMessage).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Delete your message' }));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
  expect(await screen.findByRole('heading', { name: 'That message is gone' })).toBeInTheDocument();
  expect(deleteMessage).toHaveBeenCalledExactlyOnceWith('mine');
});
