import { Link } from 'react-router';
import { Face } from '../components/Face.jsx';

const LOST = { color: 4, shape: 0, eyes: 2, mouth: 4, extra: 4 };

export default function NotFound({ title = "There's nothing here.", children = 'The address may be wrong, or the page has moved.' }) {
  return (
    <div className="py-12 text-center">
      <Face avatar={LOST} cutout className="mx-auto mb-8 size-36 animate-bob" />
      <h1 className="text-4xl">{title}</h1>
      <p className="mt-2 text-muted">{children}</p>
      <Link to="/" className="btn-primary mt-6">Go to the feed</Link>
    </div>
  );
}
