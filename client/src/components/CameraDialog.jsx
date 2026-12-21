import { Camera, SwitchCamera } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { drawPhoto } from '../utils/photo.js';
import { Dialog } from './Dialog.jsx';

const PROBLEMS = {
  NotAllowedError: 'Your browser is blocking the camera. Allow it for this site in the address bar, then try again.',
  NotFoundError: "We couldn't find a camera on this device.",
  NotReadableError: 'Another app is using the camera. Close it, then try again.',
};

/** Video only, and the picture stays on this device until the message is published. */
export default function CameraDialog({ onTake, onClose }) {
  const video = useRef(null);
  const [facing, setFacing] = useState('user');
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [several, setSeveral] = useState(false);
  const [problem, setProblem] = useState(null);
  const [shot, setShot] = useState(null);
  const live = !shot;

  useEffect(() => {
    if (!live) return undefined;
    let stream;
    let gone = false;
    const stop = () => stream?.getTracks().forEach((track) => track.stop());
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: facing, width: { ideal: 1600 } }, audio: false })
      .then(async (opened) => {
        stream = opened;
        if (gone) return stop();
        video.current.srcObject = stream;
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (!gone) setSeveral(devices.filter((d) => d.kind === 'videoinput').length > 1);
      })
      .catch((err) => !gone && setProblem(PROBLEMS[err.name] ?? "The camera didn't start. Please try again."));
    return () => {
      gone = true;
      stop(); // turns the camera light off
    };
  }, [live, facing, attempt]);

  const restart = (change) => {
    setReady(false);
    setProblem(null);
    change();
  };

  return (
    <Dialog title="Take a photo" onClose={onClose} size="max-w-xl">
      {problem ? (
        <p role="alert" className="rounded-2xl bg-danger-soft px-4 py-6 text-center text-danger">{problem}</p>
      ) : shot ? (
        <img src={shot.url} alt="The photo you took" className="mx-auto max-h-[60dvh] w-auto rounded-2xl" />
      ) : (
        <video
          ref={video}
          autoPlay
          muted
          playsInline
          aria-label="Camera preview"
          onLoadedData={() => setReady(true)}
          className={`mx-auto aspect-[4/3] max-h-[60dvh] w-full rounded-2xl bg-shade object-contain ${facing === 'user' ? '-scale-x-100' : ''}`}
        />
      )}
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {problem ? (
          <button type="button" className="btn-primary" onClick={() => restart(() => setAttempt(attempt + 1))}>Try again</button>
        ) : shot ? (
          <>
            <button type="button" className="btn-quiet" onClick={() => restart(() => setShot(null))}>Take another</button>
            <button type="button" className="btn-primary" onClick={() => onTake(shot)}>Use this photo</button>
          </>
        ) : (
          <>
            {several && (
              <button type="button" className="btn-quiet" onClick={() => restart(() => setFacing(facing === 'user' ? 'environment' : 'user'))}>
                <SwitchCamera className="size-4" aria-hidden /> Switch camera
              </button>
            )}
            <button type="button" className="btn-primary" disabled={!ready} onClick={() => setShot(drawPhoto(video.current, video.current.videoWidth, video.current.videoHeight))}>
              <Camera className="size-4" aria-hidden /> {ready ? 'Take photo' : 'Starting…'}
            </button>
          </>
        )}
      </div>
    </Dialog>
  );
}
