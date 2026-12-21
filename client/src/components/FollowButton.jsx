import { Check, UserPlus } from 'lucide-react';
import { useFollow, useNeedsFake } from '../hooks/usePeople.js';

export function FollowButton({ person }) {
  const follow = useFollow();
  const needsFake = useNeedsFake();
  const following = person.iFollow;
  return (
    <button
      type="button"
      aria-pressed={following}
      aria-label={`${following ? 'Following' : person.followsMe ? 'Follow back' : 'Follow'} ${person.username}`}
      disabled={follow.isPending}
      onClick={() => needsFake(() => follow.mutate({ username: person.username, follow: !following }))}
      className={following ? 'btn-quiet' : 'btn-primary'}
    >
      {following ? <Check className="size-4" aria-hidden /> : <UserPlus className="size-4" aria-hidden />}
      {following ? 'Following' : person.followsMe ? 'Follow back' : 'Follow'}
    </button>
  );
}
