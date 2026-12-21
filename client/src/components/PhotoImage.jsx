import { useState } from 'react';
import { api } from '../services/api.js';

export function PhotoImage({ message, className = 'max-h-[32rem]' }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <p className="rounded-2xl bg-sunken px-4 py-6 text-center text-sm text-muted">This photo is no longer available.</p>;
  return (
    <img
      src={api.photoUrl(message.id)}
      alt={`Photo shared by ${message.displayName}`}
      width={message.photo.width}
      height={message.photo.height}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={`h-auto w-auto max-w-full rounded-2xl bg-sunken ${className}`}
    />
  );
}
