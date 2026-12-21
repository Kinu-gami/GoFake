import { useEffect, useRef } from 'react';

const ADSENSE_CLIENT = import.meta.env.VITE_ADSENSE_CLIENT;

function loadAdSense() {
  if (document.getElementById('adsense')) return;
  window.adsbygoogle = window.adsbygoogle || [];
  // People write private things here, so ads are never personalised.
  window.adsbygoogle.requestNonPersonalizedAds = 1;
  const script = document.createElement('script');
  script.id = 'adsense';
  script.async = true;
  script.crossOrigin = 'anonymous';
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`;
  document.head.append(script);
}

function AdSenseUnit({ slot }) {
  const ref = useRef(null);
  useEffect(() => {
    loadAdSense();
    if (ref.current.dataset.requested) return;
    ref.current.dataset.requested = 'true';
    window.adsbygoogle.push({});
  }, []);
  return <ins ref={ref} className="adsbygoogle block" data-ad-client={ADSENSE_CLIENT} data-ad-slot={slot} data-ad-format="auto" data-full-width-responsive="true" />;
}

const canShow = (ad) => Boolean(ad) && (ad.type !== 'adsense' || Boolean(ADSENSE_CLIENT));

/** Always labelled, and set on a tinted, dashed panel so it can't be taken for a message. */
export function AdSlot({ ad, placement }) {
  if (!canShow(ad)) return null;
  const wide = placement !== 'sidebar';
  return (
    <aside aria-label="Advertisement" data-placement={placement} className="rounded-card border border-dashed border-line bg-surface/40 p-4">
      <p className="mb-2 text-xs font-semibold text-muted">{ad.type === 'adsense' ? 'Advertisement' : 'Sponsored'}</p>
      {ad.type === 'adsense' ? (
        <AdSenseUnit slot={ad.adsenseSlot} />
      ) : (
        <a href={ad.destinationUrl} target="_blank" rel="sponsored noopener noreferrer" className={`group flex gap-4 ${wide ? 'flex-col sm:flex-row sm:items-center' : 'flex-col'}`}>
          {ad.imageUrl && (
            <img src={ad.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className={`aspect-[16/9] rounded-xl bg-line object-cover ${wide ? 'w-full sm:w-44' : 'w-full'}`} />
          )}
          <span className="min-w-0">
            <span className="block font-semibold group-hover:underline">{ad.title}</span>
            {ad.description && <span className="mt-1 block text-sm text-muted">{ad.description}</span>}
            <span className="mt-1 block truncate text-xs text-muted">{new URL(ad.destinationUrl).hostname}</span>
          </span>
        </a>
      )}
    </aside>
  );
}
