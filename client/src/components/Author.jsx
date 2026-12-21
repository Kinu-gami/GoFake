import { Link } from 'react-router';
import { faceFor } from './Face.jsx';
import { Portrait } from './Portrait.jsx';

/** Who wrote something. A fake leads to its profile; anyone else is only a name, with a face drawn for that message. */
export function Author({ message, face = 'size-9' }) {
  const { author, displayName } = message;
  const name = <><Portrait fake={author ?? { avatar: faceFor(message.id) }} className={face} /><span className="truncate font-semibold" dir="auto">{displayName}</span></>;
  const look = 'flex min-w-0 items-center gap-2.5';
  return author ? <Link to={`/u/${author.username}`} className={`${look} hover:underline`}>{name}</Link> : <span className={look}>{name}</span>;
}
