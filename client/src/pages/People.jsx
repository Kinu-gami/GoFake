import { Search } from 'lucide-react';
import { useDeferredValue, useState } from 'react';
import { FakeOfTheWeek } from '../components/FakeOfTheWeek.jsx';
import { FollowButton } from '../components/FollowButton.jsx';
import { PeopleList } from '../components/PeopleList.jsx';
import { LIMITS } from '../constants.js';
import { usePeople } from '../hooks/usePeople.js';
import { useTitle } from '../hooks/useTitle.js';

export default function People() {
  useTitle('People');
  const [text, setText] = useState('');
  const query = usePeople(useDeferredValue(text.trim()));
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-5xl">People</h1>
      <label className="relative mt-5 block">
        <span className="sr-only">Search by name</span>
        <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted" aria-hidden />
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} maxLength={LIMITS.USERNAME_MAX} placeholder="Search by name" className="field min-h-12 rounded-full border-transparent pl-12" />
      </label>
      {!text && <FakeOfTheWeek />}
      <div className="card mt-5 p-2">
        <PeopleList query={query} empty={text ? 'Nobody by that name.' : 'Nobody else is here yet.'} className="divide-y divide-line" action={(person) => <FollowButton person={person} />} />
      </div>
    </div>
  );
}
