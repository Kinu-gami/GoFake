import { useMutation } from '@tanstack/react-query';
import { Camera, ImagePlus, LoaderCircle, Send, Smile, VenetianMask, X } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useId, useRef, useState } from 'react';
import { DEFAULT_DISPLAY_NAME, LIMITS, countCharacters } from '../constants.js';
import { useGrowingField } from '../hooks/useGrowingField.js';
import { useMe, useNeedsFake } from '../hooks/usePeople.js';
import { useConfig } from '../hooks/useSite.js';
import { useToast } from '../hooks/useToast.jsx';
import { api } from '../services/api.js';
import { readPhoto } from '../utils/photo.js';
import { uuid } from '../utils/uuid.js';
import { Captcha } from './Captcha.jsx';
import { ClaimsFields, claimsReady, NO_CLAIMS } from './ClaimsFields.jsx';
import { GifIcon } from './GifIcon.jsx';
import { Popover } from './Popover.jsx';
import { Portrait } from './Portrait.jsx';
import { SupportPanel } from './SupportPanel.jsx';

const EmojiPanel = lazy(() => import('./EmojiPanel.jsx'));
const CameraDialog = lazy(() => import('./CameraDialog.jsx'));
const GifPanel = lazy(() => import('./GifPanel.jsx'));
const PanelLoading = () => <div className="grid h-80 place-items-center text-sm text-muted">Loading…</div>;

const toolClass = (active) =>
  `grid size-10 place-items-center rounded-full transition-colors ${active ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-sunken hover:text-ink'}`;

const WORDS = {
  message: {
    form: 'Write a message',
    label: 'Your message',
    placeholder: 'Say something. It doesn\'t have to be true.',
    send: 'Publish',
    sending: 'Publishing…',
    sent: 'Published. Your message is in the feed.',
    held: 'Saved. Someone on our team will read this one before it appears in the feed.',
  },
  comment: {
    form: 'Write a comment',
    label: 'Your comment',
    placeholder: 'Play along…',
    send: 'Comment',
    sending: 'Sending…',
    sent: 'Your comment is published.',
    held: 'Saved. Someone on our team will read this one before it appears here.',
  },
};

/**
 * Writes a message, or a comment when given the id of the message it belongs to. Posts as the
 * visitor's fake; someone without one can type a name. With a `question`, the message answers it;
 * `onQuestionDone` lets someone out of that, and is called once they have answered.
 */
export function Composer({ messageId = null, onAdd, question = null, onQuestionDone }) {
  const words = messageId ? WORDS.comment : WORDS.message;
  const fieldId = useId();
  const [content, setContent] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [gif, setGif] = useState(null);
  const [photo, setPhoto] = useState(null); // { url, width, height }
  const [draft, setDraft] = useState(null); // two truths and a lie, in place of everything else
  const [panel, setPanel] = useState(null); // 'emoji' | 'gif' | 'camera'
  const [notice, setNotice] = useState(null); // { kind: 'error' | 'pending', text }
  const [support, setSupport] = useState(false);
  const [captcha, setCaptcha] = useState({ needed: false, token: null });
  const textarea = useRef(null);
  const picker = useRef(null);
  const submission = useRef({ body: null, id: null });
  const { gifsEnabled, captchaSiteKey } = useConfig();
  const { profile } = useMe();
  const needsFake = useNeedsFake();
  const toast = useToast();

  const nameTooLong = !profile && countCharacters(displayName.trim()) > LIMITS.DISPLAY_NAME_MAX;
  const answering = Boolean(question && onQuestionDone);
  const claims = answering ? null : draft;
  const empty = claims ? !claimsReady(claims) : !content.trim() && !gif && !photo;

  const publish = useMutation({ mutationFn: (message) => (messageId ? api.comment(messageId, message) : api.publish(message)) });
  const blocked = empty || nameTooLong || publish.isPending || (captcha.needed && !captcha.token);

  useGrowingField(textarea, content);

  useEffect(() => {
    if (answering) textarea.current?.focus();
  }, [answering]);

  function toggleClaims() {
    setPanel(null);
    setNotice(null);
    onQuestionDone?.();
    setDraft(claims ? null : NO_CLAIMS);
  }

  const closePanel = useCallback(() => setPanel(null), []);

  // A message carries one picture, so a new one replaces the old.
  function attachPhoto(next) {
    setPhoto(next);
    setGif(null);
    setPanel(null);
    setNotice(null);
  }

  async function pickFile(e) {
    const [file] = e.target.files;
    e.target.value = ''; // so that the same file can be picked again
    if (!file) return;
    try {
      attachPhoto(await readPhoto(file));
    } catch (err) {
      setNotice({ kind: 'error', text: err.message });
    }
  }

  function insertEmoji(emoji) {
    const el = textarea.current;
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? start;
    setContent(content.slice(0, start) + emoji + content.slice(end));
    requestAnimationFrame(() => el.setSelectionRange(start + emoji.length, start + emoji.length));
  }

  function onPublished(result) {
    submission.current = { body: null, id: null };
    setContent('');
    setGif(null);
    setPhoto(null);
    setDraft(null);
    onQuestionDone?.();
    setCaptcha({ needed: false, token: null });
    setSupport(result.support);
    if (result.status === 'APPROVED') {
      onAdd(result.message);
      toast.success(words.sent);
    } else {
      setNotice({ kind: 'pending', text: words.held });
    }
  }

  function onFailed(err) {
    // Captcha tokens work once, so any failure needs a fresh one.
    if (err.code === 'CAPTCHA_REQUIRED' || captcha.needed) setCaptcha({ needed: true, token: null });
    if (err.code === 'CAPTCHA_REQUIRED') return;
    if (err.code !== 'NETWORK') submission.current = { body: null, id: null };
    setSupport(Boolean(err.support));
    setNotice({ kind: 'error', text: err.message });
  }

  function submit(e) {
    e?.preventDefault();
    if (blocked) return;
    const message = claims
      ? { claims: claims.texts, lie: claims.lie }
      : { content, displayName: profile ? '' : displayName, gif: gif && { provider: gif.provider, id: gif.id }, photo: photo && photo.url.split(',')[1], ...(question && { question: question.day }) };
    // A retry of the same message after a lost connection reuses its id, so the server can
    // recognise it and never publishes it twice. A changed message is a new submission.
    const body = JSON.stringify(message);
    if (submission.current.body !== body) submission.current = { body, id: uuid() };
    setNotice(null);
    setPanel(null);
    publish.mutate(
      { ...message, submissionId: submission.current.id, ...(captcha.token && { captchaToken: captcha.token }) },
      { onSuccess: onPublished, onError: onFailed },
    );
  }

  return (
    <div className="space-y-3">
      <form onSubmit={submit} aria-label={words.form} className={`relative ${messageId ? 'rounded-2xl border border-line bg-surface focus-within:border-accent/50' : 'z-20 rounded-[2rem] bg-surface ring-accent transition-shadow focus-within:ring-3'}`}>
        {answering && (
          <div className="flex items-start gap-2 px-5 pt-5 sm:px-7">
            <p className="flex-1 font-display text-xl leading-snug">{question.text}</p>
            <button type="button" onClick={onQuestionDone} aria-label="Write something else" title="Write something else" className="-mt-1 -mr-2 grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-sunken"><X className="size-5" aria-hidden /></button>
          </div>
        )}
        {claims ? <ClaimsFields claims={claims} onChange={setDraft} /> : <>
        <label htmlFor={fieldId} className="sr-only">{words.label}</label>
        <textarea
          id={fieldId}
          ref={textarea}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && submit()}
          placeholder={question ? 'Make something up.' : words.placeholder}
          rows={messageId ? 1 : 3}
          dir="auto"
          className={`block max-h-[60dvh] w-full resize-none bg-transparent leading-relaxed outline-none placeholder:text-muted ${messageId ? 'min-h-14 px-4 pt-3 pb-1' : `min-h-32 px-5 pb-2 text-xl sm:px-7 ${answering ? 'pt-2' : 'pt-6'}`}`}
        />
        </>}
        {gif && !claims && (
          <div className="relative mx-5 mb-3 w-fit">
            <img src={gif.previewUrl} alt={gif.title} width={gif.width} height={gif.height} className="h-auto max-h-56 w-auto max-w-full rounded-2xl bg-sunken" />
            <button type="button" onClick={() => setGif(null)} aria-label="Remove GIF" className="absolute top-2 right-2 grid size-9 place-items-center rounded-full bg-shade/75 text-white hover:bg-shade">
              <X className="size-4" aria-hidden />
            </button>
          </div>
        )}
        {photo && !claims && (
          <div className="relative mx-5 mb-3 w-fit">
            <img src={photo.url} alt="The photo you added" width={photo.width} height={photo.height} className="h-auto max-h-56 w-auto max-w-full rounded-2xl bg-sunken" />
            <button type="button" onClick={() => setPhoto(null)} aria-label="Remove photo" className="absolute top-2 right-2 grid size-9 place-items-center rounded-full bg-shade/75 text-white hover:bg-shade">
              <X className="size-4" aria-hidden />
            </button>
          </div>
        )}
        {captcha.needed && captchaSiteKey && (
          <div className="px-5 pb-3">
            <p className="mb-2 text-sm">You've posted a few times in a row. Please confirm you're human.</p>
            <Captcha
              key={publish.submittedAt}
              siteKey={captchaSiteKey}
              onToken={(token) => setCaptcha({ needed: true, token })}
              onError={() => setNotice({ kind: 'error', text: "The check couldn't load. Wait a few minutes, then try again." })}
            />
          </div>
        )}
        {notice && (
          <p role={notice.kind === 'error' ? 'alert' : 'status'} className={`mx-5 mb-3 rounded-xl px-3 py-2.5 text-sm ${notice.kind === 'error' ? 'bg-danger-soft text-danger' : 'bg-warn-soft text-warn'}`}>
            {notice.text}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-1 gap-y-2 p-3 sm:px-4 sm:pb-4">
          {!claims && <>
          <button type="button" data-popover-toggle onClick={() => setPanel(panel === 'emoji' ? null : 'emoji')} aria-expanded={panel === 'emoji'} aria-label="Add emoji" title="Add emoji" className={toolClass(panel === 'emoji')}>
            <Smile className="size-5" aria-hidden />
          </button>
          {gifsEnabled && (
            <button type="button" data-popover-toggle onClick={() => setPanel(panel === 'gif' ? null : 'gif')} aria-expanded={panel === 'gif'} aria-label="Add GIF" title="Add GIF" className={toolClass(panel === 'gif')}>
              <GifIcon className="size-6" aria-hidden />
            </button>
          )}
          <button type="button" onClick={() => picker.current.click()} aria-label="Add photo" title="Add photo" className={toolClass(false)}>
            <ImagePlus className="size-5" aria-hidden />
          </button>
          <input ref={picker} type="file" accept="image/jpeg,image/png,image/webp" onChange={pickFile} hidden data-testid="photo-file" />
          {/* Browsers offer the camera only on https and localhost. */}
          {navigator.mediaDevices?.getUserMedia && (
            <button type="button" onClick={() => setPanel('camera')} aria-label="Use camera" title="Use camera" className={toolClass(panel === 'camera')}>
              <Camera className="size-5" aria-hidden />
            </button>
          )}
          </>}
          {!messageId && !(question && !onQuestionDone) && (
            <button type="button" onClick={() => needsFake(toggleClaims)} aria-pressed={Boolean(claims)} aria-label="Two truths and a lie" title="Two truths and a lie" className={toolClass(claims)}>
              <VenetianMask className="size-5.5" aria-hidden />
            </button>
          )}
          {profile ? (
            <span className="flex min-w-0 items-center gap-2 px-1 text-sm font-semibold max-sm:order-first max-sm:w-full"><Portrait fake={profile} className="size-8" /> <span className="truncate" dir="auto">{profile.username}</span></span>
          ) : (
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              aria-label="Display name (optional)"
              aria-invalid={nameTooLong}
              placeholder={`Name: ${DEFAULT_DISPLAY_NAME}`}
              autoComplete="off"
              maxLength={LIMITS.DISPLAY_NAME_MAX * 2}
              className={`h-10 min-w-0 rounded-full bg-sunken px-4 text-base placeholder:text-muted max-sm:order-first max-sm:w-full sm:max-w-52 sm:flex-1 sm:text-sm ${nameTooLong ? 'text-danger' : ''}`}
            />
          )}
          <button type="submit" disabled={blocked} className="btn-primary ml-auto">
            {publish.isPending ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Send className="size-4" aria-hidden />}
            {publish.isPending ? words.sending : words.send}
          </button>
        </div>
        {nameTooLong && <p className="px-5 pb-3 text-sm text-danger">Names can be up to {LIMITS.DISPLAY_NAME_MAX} characters.</p>}
        {(panel === 'emoji' || panel === 'gif') && (
          <Popover label={panel === 'emoji' ? 'Emoji' : 'GIFs'} onClose={closePanel} className="sm:w-96">
            <Suspense fallback={<PanelLoading />}>
              {panel === 'emoji' ? (
                <EmojiPanel onPick={insertEmoji} />
              ) : (
                <GifPanel onPick={(picked) => (setGif(picked), setPhoto(null), setPanel(null))} />
              )}
            </Suspense>
          </Popover>
        )}
      </form>
      {panel === 'camera' && <Suspense><CameraDialog onTake={attachPhoto} onClose={closePanel} /></Suspense>}
      {support && <SupportPanel onClose={() => setSupport(false)} />}
    </div>
  );
}
