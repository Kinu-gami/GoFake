import { useState } from 'react';
import { Link } from 'react-router';
import { AdSlot } from '../components/Ads.jsx';
import { Composer } from '../components/Composer.jsx';
import { Crowd } from '../components/Crowd.jsx';
import { Feed } from '../components/Feed.jsx';
import { TodaysQuestion } from '../components/TodaysQuestion.jsx';
import { useAddToFeed } from '../hooks/useFeed.js';
import { useMe } from '../hooks/usePeople.js';
import { useAds, useQuestion } from '../hooks/useSite.js';

const Welcome = () => (
  <section className="pt-2 pb-10 text-center sm:pt-4">
    <h1 className="text-5xl leading-[0.95] sm:text-8xl">Real is boring.<br />Go fake.</h1>
    <p className="mx-auto mt-5 max-w-lg text-lg text-balance">Make up a person. Give them a silly name and a face, then post, follow and chat as someone you're not.</p>
    <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-3">
      <Link to="/go-fake" className="btn-primary min-h-13 px-8 text-lg">Make my fake</Link>
      <Link to="/come-back" className="link py-2">I already have one</Link>
    </div>
    <div className="mt-8"><Crowd /></div>
  </section>
);

const TABS = [['all', 'Everyone'], ['following', 'Following']];
const EMPTY = {
  all: { title: "It's quiet here.", text: 'Yours could be the first message.' },
  following: { title: 'Nothing from them yet.', text: <>What the people you follow say appears here. <Link to="/people" className="link">Find people</Link></> },
};

export default function Home() {
  const { placements } = useAds();
  const { profile } = useMe();
  const [chosen, setChosen] = useState('all');
  const question = useQuestion().data;
  const [answering, setAnswering] = useState(false);
  const addToFeed = useAddToFeed();
  const source = profile ? chosen : 'all';
  return (
    <>
      {profile === null && <Welcome />}
      {profile && <h1 className="sr-only">Feed</h1>}
      <div className="mx-auto max-w-2xl">
        {profile?.hasPassword === false && <p className="mb-4 rounded-card bg-surface px-5 py-3">{profile.username} has no password yet. <Link to="/me" className="link">Add one</Link>, so you can't lose this fake.</p>}
        {question && !answering && <TodaysQuestion question={question} onAnswer={() => setAnswering(true)} />}
        <Composer onAdd={addToFeed} question={answering ? question : null} onQuestionDone={() => setAnswering(false)} />
      </div>
      <div className="mt-10">
        {placements.banner[0] && <div className="mb-10"><AdSlot ad={placements.banner[0]} placement="banner" /></div>}
        {profile ? (
          <div role="group" aria-label="Show messages from" className="mb-6 flex gap-2">
            {TABS.map(([value, label]) => <button key={value} type="button" aria-pressed={source === value} onClick={() => setChosen(value)} className={`rounded-full px-5 py-2 font-display text-xl ${source === value ? 'bg-ink text-canvas' : 'hover:bg-ink/10'}`}>{label}</button>)}
          </div>
        ) : <h2 className="mb-6 text-3xl">What the fakes are saying</h2>}
        <div className={placements.sidebar[0] ? 'grid gap-10 lg:grid-cols-[minmax(0,1fr)_15rem]' : ''}>
          <div className="min-w-0"><Feed key={source} source={source} empty={EMPTY[source]} /></div>
          {placements.sidebar[0] && <aside className="hidden lg:block"><div className="sticky top-24"><AdSlot ad={placements.sidebar[0]} placement="sidebar" /></div></aside>}
        </div>
      </div>
    </>
  );
}
