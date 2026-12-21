import { useEffect, useRef } from 'react';

const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let loading;
const loadTurnstile = () =>
  (loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SRC;
    script.async = true;
    script.onload = () => resolve(window.turnstile);
    script.onerror = () => {
      loading = undefined;
      reject(new Error('Turnstile did not load'));
    };
    document.head.append(script);
  }));

/** Nothing is loaded from Cloudflare until the server actually asks for this check. */
export function Captcha({ siteKey, onToken, onError }) {
  const ref = useRef(null);
  const handlers = useRef({ onToken, onError });
  useEffect(() => {
    handlers.current = { onToken, onError };
  });
  useEffect(() => {
    let widget;
    let gone = false;
    loadTurnstile().then(
      (turnstile) => {
        if (gone) return;
        widget = turnstile.render(ref.current, {
          sitekey: siteKey,
          callback: (token) => handlers.current.onToken(token),
          'expired-callback': () => handlers.current.onToken(null),
          'error-callback': () => handlers.current.onError(),
        });
      },
      () => !gone && handlers.current.onError(),
    );
    return () => {
      gone = true;
      if (widget) window.turnstile?.remove(widget);
    };
  }, [siteKey]);
  return <div ref={ref} className="min-h-16" />;
}
