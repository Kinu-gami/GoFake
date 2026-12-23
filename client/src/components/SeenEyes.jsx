import { useState } from 'react';

/** Asleep until the other person has read the message. Then they wake up. */
export function SeenEyes({ seen }) {
  const [wasSeen] = useState(seen); // only eyes that were asleep here get to wake up
  const label = seen ? 'Seen' : 'Sent';
  return (
    <svg viewBox="0 0 24 12" role="img" aria-label={label} className="h-2.5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <title>{label}</title>
      {seen ? (
        <g className={`origin-center ${wasSeen ? '' : 'animate-wake'}`}>
          <circle cx="6" cy="6" r="4.500" fill="#fff" /><circle cx="18" cy="6" r="4.500" fill="#fff" />
          <circle cx="6.800" cy="6.300" r="2.300" fill="#2a1035" stroke="none" /><circle cx="17.200" cy="6.300" r="2.300" fill="#2a1035" stroke="none" />
        </g>
      ) : <path d="M2 4.500q3.750 4.500 7.500 0M14.500 4.500q3.750 4.500 7.500 0M3.500 7 2.500 9M8 7l1 2M16 7l-1 2M20.500 7l1 2" />}
    </svg>
  );
}
