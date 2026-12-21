import { useState } from 'react';
import { api } from '../services/api.js';
import { Face } from './Face.jsx';

const Crown = () => (
  <svg viewBox="0 0 60 44" aria-hidden className="absolute -top-[21%] left-[54%] w-[54%] rotate-[24deg] overflow-visible">
    <path d="M6 40 2 10l15 12L30 3l13 19 15-12-4 30q-24 7-48 0Z" fill="#ffd21f" stroke="#2b1038" strokeWidth="4" strokeLinejoin="round" />
    <circle cx="30" cy="31" r="4.500" fill="#e0214f" />
  </svg>
);

/** How a fake looks: their photo if they have one, and otherwise their drawn face. Last week's winner wears the crown. */
export function Portrait({ fake, className = 'size-10' }) {
  const [broken, setBroken] = useState(null);
  const photo = fake?.photo;
  return (
    <span className={`relative block shrink-0 ${className}`}>
      {photo && broken !== photo ? (
        // While a photo is being chosen it is still here in the page, as a data: address.
        <img src={photo.startsWith('data:') ? photo : api.faceUrl(photo)} alt="" onError={() => setBroken(photo)} className="size-full rounded-full bg-sunken object-cover" />
      ) : <Face avatar={fake?.avatar} className="size-full" />}
      {fake?.crowned && <><Crown /><span className="sr-only">Fake of the week. </span></>}
    </span>
  );
}
