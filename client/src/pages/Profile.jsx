import { useMutation } from '@tanstack/react-query';
import { Ban, Crown, Flag, MessageCircle, PencilLine } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { BlockDialog } from '../components/BlockDialog.jsx';
import { Dialog } from '../components/Dialog.jsx';
import { FakeCard } from '../components/FakeCard.jsx';
import { Feed } from '../components/Feed.jsx';
import { FollowButton } from '../components/FollowButton.jsx';
import { PeopleList } from '../components/PeopleList.jsx';
import { ReportDialog } from '../components/ReportDialog.jsx';
import { SupportPanel } from '../components/SupportPanel.jsx';
import { useBlock, useFollows, useNeedsFake, usePerson, useVote } from '../hooks/usePeople.js';
import { useTitle } from '../hooks/useTitle.js';
import { api } from '../services/api.js';
import { uuid } from '../utils/uuid.js';
import NotFound from './NotFound.jsx';

const iconButton = 'grid size-10 place-items-center rounded-full text-muted hover:bg-sunken hover:text-danger';

function FollowsDialog({ username, side, onClose }) {
  const query = useFollows(username, side);
  return (
    <Dialog title={side === 'followers' ? 'Followers' : 'Following'} onClose={onClose}>
      <PeopleList query={query} empty={side === 'followers' ? 'No followers yet.' : 'Not following anyone yet.'} onOpen={onClose} className="-mx-3" />
    </Dialog>
  );
}

function HiDialog({ username, onClose }) {
  const [text, setText] = useState('');
  const navigate = useNavigate();
  const submission = useRef({ text: null, id: null });
  const hi = useMutation({
    mutationFn: () => {
      if (submission.current.text !== text) submission.current = { text, id: uuid() };
      return api.startChat({ to: username, text, submissionId: submission.current.id });
    },
    onSuccess: ({ id, support }) => navigate(`/chats/${id}`, { state: { support } }),
  });
  return (
    <Dialog title={`Say hi to ${username}`} onClose={onClose}>
      <form onSubmit={(e) => (e.preventDefault(), hi.mutate())}>
        <textarea value={text} onChange={(e) => setText(e.target.value)} aria-label="Your first message" placeholder="Make it a good one. You get one until they answer." rows={3} dir="auto" autoFocus className="field resize-none" />
        {hi.isError && <p role="alert" className="mt-3 text-danger">{hi.error.message}</p>}
        {hi.error?.support && <div className="mt-3"><SupportPanel onClose={() => hi.reset()} /></div>}
        <button type="submit" disabled={!text.trim() || hi.isPending} className="btn-primary mt-4 w-full">{hi.isPending ? 'Sending…' : 'Send'}</button>
      </form>
    </Dialog>
  );
}

const Count = ({ number, label, onClick }) => <button type="button" onClick={onClick} className="rounded-lg hover:underline"><span className="font-display text-xl">{number}</span> {label}</button>;

export default function Profile() {
  const { username } = useParams();
  const person = usePerson(username);
  const block = useBlock();
  const vote = useVote();
  const needsFake = useNeedsFake();
  const navigate = useNavigate();
  const [open, setOpen] = useState(null); // 'hi' | 'report' | 'block' | 'followers' | 'following'
  useTitle(person.data?.username ?? username);
  const close = () => setOpen(null);

  if (person.isPending) return <p role="status" className="py-16 text-center text-muted">Loading…</p>;
  if (person.error?.status === 404) return <NotFound title="Nobody by that name">They may have changed it, or left.</NotFound>;
  if (person.isError && !person.data)
    return (
      <div role="alert" className="card p-8 text-center">
        <p>{person.error.message}</p>
        <button type="button" onClick={() => person.refetch()} className="btn-quiet mt-4">Try again</button>
      </div>
    );

  const fake = person.data;
  const name = fake.username;
  return (
    <>
      <div>
        <FakeCard fake={fake} as="h1">
          {fake.crowned && <p className="mt-3 w-fit rounded-full bg-pop-soft px-3 py-1 text-sm font-semibold text-pop-ink">Fake of the week</p>}
          <p className="mt-3 flex gap-5">
            <Count number={fake.followers} label={fake.followers === 1 ? 'follower' : 'followers'} onClick={() => setOpen('followers')} />
            <Count number={fake.following} label="following" onClick={() => setOpen('following')} />
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            {fake.isMe && <Link to="/me" className="btn-primary"><PencilLine className="size-4" aria-hidden /> Change my fake</Link>}
            {fake.iBlocked && <button type="button" onClick={() => block.mutate({ username: name, block: false })} disabled={block.isPending} className="btn-quiet">Unblock</button>}
            {!fake.isMe && !fake.iBlocked && (
              <>
                <FollowButton person={fake} />
                <button type="button" onClick={() => needsFake(() => (fake.chatId ? navigate(`/chats/${fake.chatId}`) : setOpen('hi')))} className="btn-quiet"><MessageCircle className="size-4" aria-hidden /> {fake.chatId ? 'Open chat' : 'Say hi'}</button>
                <button type="button" aria-pressed={fake.myVote} disabled={vote.isPending} title="Vote for fake of the week" onClick={() => needsFake(() => vote.mutate({ username: name, vote: !fake.myVote }))} className={fake.myVote ? 'btn bg-pop-soft text-pop-ink' : 'btn-quiet'}><Crown className="size-4" aria-hidden /> {fake.myVote ? 'Voted' : 'Vote'}</button>
                <span className="ml-auto flex">
                  <button type="button" onClick={() => needsFake(() => setOpen('block'))} aria-label={`Block ${name}`} title="Block" className={iconButton}><Ban className="size-5" aria-hidden /></button>
                  <button type="button" onClick={() => setOpen('report')} aria-label={`Report ${name}`} title="Report" className={iconButton}><Flag className="size-5" aria-hidden /></button>
                </span>
              </>
            )}
          </div>
        </FakeCard>
      </div>
      {!fake.iBlocked && (
        <div className="mt-10">
          <h2 className="mb-6 text-3xl wrap-anywhere">{fake.isMe ? 'What you said' : `What ${name} said`}</h2>
          <Feed key={name} source={`@${name}`} empty={{ title: 'Nothing yet.', text: fake.isMe ? <Link to="/" className="link">Say something</Link> : 'Suspiciously quiet.' }} />
        </div>
      )}
      {open === 'hi' && <HiDialog username={name} onClose={close} />}
      {open === 'report' && <ReportDialog username={name} chatId={fake.chatId} onClose={close} />}
      {open === 'block' && <BlockDialog username={name} onClose={close} />}
      {(open === 'followers' || open === 'following') && <FollowsDialog username={name} side={open} onClose={close} />}
    </>
  );
}
