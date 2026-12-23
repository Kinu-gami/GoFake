import { useState } from 'react';

/** Asleep until the other person has read the message. Then they wake up. */
export function SeenEyes({ seen }) {
  const [wasSeen] = useState(seen); // only eyes that were asleep here get to wake up
  const label = seen ? 'Seen' : 'Sent';
  return (
    <svg viewBox="0 0 24 12" role="img" aria-label={label} className="h-[7px] w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <title>{label}</title>
      {seen ? (
        <g className={`origin-center ${wasSeen ? '' : 'animate-wake'}`}>
          <circle cx="6" cy="6" r="4.500" fill="#fff" /><circle cx="18" cy="6" r="4.500" fill="#fff" />
          <circle cx="6.800" cy="6.300" r="2.300" fill="#2a1035" stroke="none" /><circle cx="17.200" cy="6.300" r="2.300" fill="#2a1035" stroke="none" />
        </g>
      ) : <path strokeWidth="2" d="M2 5q4 6 8 0M14 5q4 6 8 0" />}
    </svg>
  );
}
