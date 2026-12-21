import { Check, Copy, Download } from 'lucide-react';
import { useState } from 'react';
import { useToast } from '../hooks/useToast.jsx';

/** Shown once. It opens a fake whose password is forgotten, because there is no email to write to. */
export function SecretCode({ code, username }) {
  const [copied, setCopied] = useState(false);
  const toast = useToast();
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch { // browsers allow it only on https and localhost
      toast.error("Copying didn't work. Please write the code down.");
    }
  }
  function download() {
    const text = `GoFake\n\nName: ${username}\nSecret code: ${code}\n\nForgot your password? Use this code at ${window.location.origin}/come-back\nAnyone who has it can use your fake.\n`;
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: `gofake-${username}.txt` });
    link.click();
    URL.revokeObjectURL(link.href);
  }
  return (
    <div className="rounded-2xl bg-pop-soft p-5 text-center text-pop-ink">
      <p data-testid="secret-code" className="font-mono text-lg font-bold tracking-wide wrap-anywhere select-all sm:text-2xl">{code}</p>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        <button type="button" onClick={copy} className="btn bg-pop-ink text-pop-soft">
          {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {copied ? 'Copied' : 'Copy code'}
        </button>
        <button type="button" onClick={download} className="btn bg-pop-ink text-pop-soft"><Download className="size-4" aria-hidden /> Save as a file</button>
      </div>
    </div>
  );
}
