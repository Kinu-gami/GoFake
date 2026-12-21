import { fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Composer } from '../src/components/Composer.jsx';
import { fail, show, stubApi } from './helpers.jsx';

// The library has its own tests; what matters here is where its emoji lands.
vi.mock('../src/components/EmojiPanel.jsx', () => ({ default: ({ onPick }) => <button type="button" onClick={() => onPick('🌻')}>sunflower</button> }));

const box = () => screen.getByLabelText('Your message');
const publishButton = () => screen.getByRole('button', { name: 'Publish' });

it('publishes once, sends what was typed, and clears the box', async () => {
  const { publish } = stubApi();
  const { user } = show(<Composer onAdd={() => {}} />);
  expect(publishButton()).toBeDisabled();
  await user.type(box(), 'Hi there');
  await user.type(screen.getByLabelText(/display name/i), 'Sam');
  await user.click(publishButton());
  expect(await screen.findByText(/in the feed/)).toBeInTheDocument();
  expect(publish).toHaveBeenCalledTimes(1);
  expect(publish.mock.calls[0][0]).toMatchObject({ content: 'Hi there', displayName: 'Sam', gif: null, submissionId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
  expect(box()).toHaveValue('');
});

it('cannot be submitted twice while publishing', async () => {
  let finish;
  const { publish } = stubApi({ publish: () => new Promise((r) => { finish = r; }) });
  const { user } = show(<Composer onAdd={() => {}} />);
  await user.type(box(), 'Hi');
  await user.click(publishButton());
  expect(await screen.findByRole('button', { name: 'Publishing…' })).toBeDisabled();
  fireEvent.submit(screen.getByRole('form'));
  expect(publish).toHaveBeenCalledTimes(1);
  finish({ status: 'PENDING_REVIEW', message: null, support: false });
  expect(await screen.findByText(/will read this one before/)).toBeInTheDocument();
});

it('has no length limit, and sends a very long message whole', async () => {
  const { publish } = stubApi();
  const { user } = show(<Composer onAdd={() => {}} />);
  const long = 'I have been meaning to say this. '.repeat(2000).trim();
  fireEvent.change(box(), { target: { value: long } });
  expect(screen.queryByText(/\/\s?1,?000/)).toBeNull();
  await user.click(publishButton());
  await waitFor(() => expect(publish).toHaveBeenCalled());
  expect(publish.mock.calls[0][0].content).toBe(long);
});

it('inserts an emoji at the cursor', async () => {
  stubApi();
  const { user } = show(<Composer onAdd={() => {}} />);
  await user.type(box(), 'Good morning');
  box().setSelectionRange(4, 4);
  await user.click(screen.getByRole('button', { name: 'Add emoji' }));
  await user.click(await screen.findByText('sunflower'));
  expect(box()).toHaveValue('Good🌻 morning');
});

it('attaches a GIF, removes it, and can publish a GIF alone', async () => {
  const { publish } = stubApi();
  const { user } = show(<Composer onAdd={() => {}} />);
  const attach = async () => {
    await user.click(await screen.findByRole('button', { name: 'Add GIF' }));
    await user.type(await screen.findByLabelText('Search GIFs'), 'hug{Enter}');
    await user.click(await screen.findByRole('button', { name: 'A hug' }));
  };
  await attach();
  await user.click(screen.getByRole('button', { name: 'Remove GIF' }));
  expect(publishButton()).toBeDisabled();
  await attach();
  await user.click(publishButton());
  await waitFor(() => expect(publish).toHaveBeenCalled());
  expect(publish.mock.calls[0][0].gif).toEqual({ provider: 'giphy', id: 'hug1' });
});

it('hides GIFs when they are not set up, and explains a failed search', async () => {
  stubApi({ config: async () => ({ gifsEnabled: false, captchaSiteKey: null }) });
  const first = show(<Composer onAdd={() => {}} />);
  expect(screen.queryByRole('button', { name: 'Add GIF' })).toBeNull();
  first.unmount();

  stubApi({ searchGifs: async () => { throw fail('GIF_PROVIDER_ERROR', "GIFs aren't loading"); } });
  const { user } = show(<Composer onAdd={() => {}} />);
  await user.click(await screen.findByRole('button', { name: 'Add GIF' }));
  await user.type(await screen.findByLabelText('Search GIFs'), 'hug{Enter}');
  expect(await screen.findByRole('alert')).toHaveTextContent("GIFs aren't loading");
});

it('reuses the submission id after a lost connection, and not after the text changes', async () => {
  const { publish } = stubApi({ publish: async () => { throw fail('NETWORK', 'Offline'); } });
  const { user } = show(<Composer onAdd={() => {}} />);
  await user.type(box(), 'Hi');
  await user.click(publishButton());
  await screen.findByRole('alert');
  expect(box()).toHaveValue('Hi');
  await user.click(publishButton());
  await waitFor(() => expect(publish).toHaveBeenCalledTimes(2));
  await user.type(box(), '!');
  await waitFor(() => expect(publishButton()).toBeEnabled());
  await user.click(publishButton());
  await waitFor(() => expect(publish).toHaveBeenCalledTimes(3));
  const ids = publish.mock.calls.map(([m]) => m.submissionId);
  expect(ids[1]).toBe(ids[0]);
  expect(ids[2]).not.toBe(ids[0]);
});

it('keeps a refused message and shows helplines when the server suggests it', async () => {
  stubApi({ publish: async () => { throw fail('MESSAGE_REJECTED', 'Please reword this.', { support: true }); } });
  const { user } = show(<Composer onAdd={() => {}} />);
  await user.type(box(), 'Hi');
  await user.click(publishButton());
  expect(await screen.findByRole('alert')).toHaveTextContent('Please reword this.');
  expect(screen.getByRole('region', { name: 'Support' })).toBeInTheDocument();
  expect(box()).toHaveValue('Hi');
});
