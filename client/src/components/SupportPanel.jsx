import { HeartHandshake, X } from 'lucide-react';

const LINES = [
  { place: 'United States', text: 'Call or text 988', href: 'tel:988' },
  { place: 'United Kingdom and Ireland', text: 'Samaritans, 116 123', href: 'tel:116123' },
  { place: 'India', text: 'Tele-MANAS, 14416', href: 'tel:14416' },
];
const link = 'font-semibold text-accent underline underline-offset-3';

export function SupportPanel({ title = 'Not pretending? We hope you\'re okay.', onClose }) {
  return (
    <section aria-label="Support" className="relative animate-rise rounded-card border border-pop/60 bg-pop-soft p-5">
      <button type="button" onClick={onClose} aria-label="Close" className="absolute top-3 right-3 grid size-9 place-items-center rounded-full hover:bg-surface/60">
        <X className="size-4" aria-hidden />
      </button>
      <h2 className="flex items-center gap-2 pr-8 font-semibold">
        <HeartHandshake className="size-5 text-pop-ink" aria-hidden /> {title}
      </h2>
      <p className="mt-2 text-sm leading-relaxed">
        If part of you is thinking about hurting yourself, you can talk to someone right now. It's free, and you don't have to be sure it's serious enough.
      </p>
      <ul className="mt-3 space-y-1.5 text-sm">
        {LINES.map((line) => (
          <li key={line.place}>{line.place}: <a href={line.href} className={link}>{line.text}</a></li>
        ))}
        <li>Anywhere else: <a href="https://findahelpline.com" target="_blank" rel="noopener noreferrer" className={link}>findahelpline.com</a></li>
      </ul>
      <p className="mt-3 text-sm">If you are in danger now, call your local emergency number.</p>
    </section>
  );
}
