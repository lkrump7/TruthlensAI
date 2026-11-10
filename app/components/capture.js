'use client';
import { useEffect, useRef, useState } from 'react';
import { recorderType, stopCaptureTracks } from '../../lib/capture-browser.mjs';
import { Icon } from './icons.js';
import { useCaptureJob } from './use-capture-job.js';

const OPTIONS = [
  { kind: 'image', label: 'Take photo', bytes: 10 },
  { kind: 'video', label: 'Record video', bytes: 100, seconds: 600 },
  { kind: 'audio', label: 'Record audio', bytes: 50, seconds: 1800 },
];

function clock(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function Capture({ enabled, user, onOpen }) {
  const [option, setOption] = useState(null);
  const [phase, setPhase] = useState('');
  const [preview, setPreview] = useState(null);
  const [message, setMessage] = useState('');
  const [seconds, setSeconds] = useState(0);
  const { job, submitJob, dismissJob } = useCaptureJob(user, setMessage);
  const video = useRef(null);
  const session = useRef(null);
  const uploadKey = useRef(null);

  function release() {
    const current = session.current;
    session.current = null;
    if (!current) return;
    clearInterval(current.timer);
    if (current.recorder?.state === 'recording') current.recorder.stop();
    stopCaptureTracks(current.stream);
  }

  useEffect(() => release, []);
  useEffect(() => {
    if (video.current && session.current?.stream) video.current.srcObject = session.current.stream;
  }, [phase]);
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview.url);
  }, [preview]);

  function review(blob) {
    if (!blob?.size) {
      setMessage('Nothing was captured. Try again or choose a file.');
      setPhase('fallback');
      return;
    }
    uploadKey.current = crypto.randomUUID();
    setPreview({ blob, url: URL.createObjectURL(blob) });
    setPhase('review');
  }

  async function start(next) {
    release();
    setPreview(null);
    setMessage('');
    setOption(next);
    setPhase('opening');
    const current = {};
    session.current = current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: next.kind === 'audio' ? false : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: next.kind !== 'image',
      });
      if (session.current !== current) {
        stopCaptureTracks(stream);
        return;
      }
      current.stream = stream;
      if (next.kind === 'image') {
        setPhase('camera');
        return;
      }
      const mimeType = recorderType(next.kind, (type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: 64_000,
        ...(next.kind === 'video' ? { videoBitsPerSecond: 950_000 } : {}),
      });
      current.recorder = recorder;
      const chunks = [];
      let bytes = 0;
      recorder.ondataavailable = ({ data }) => {
        if (session.current !== current || !data.size) return;
        bytes += data.size;
        if (bytes > next.bytes * 1024 * 1024) {
          release();
          setPhase('fallback');
          setMessage(`The recording exceeded ${next.bytes} MB. Try a shorter recording.`);
        } else chunks.push(data);
      };
      recorder.onstop = () => {
        if (session.current !== current) return;
        release();
        review(new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type }));
      };
      recorder.onerror = () => {
        if (session.current !== current) return;
        release();
        setPhase('fallback');
        setMessage('Recording stopped unexpectedly. Try again or choose a file.');
      };
      recorder.start(1000);
      const started = performance.now();
      setSeconds(0);
      current.timer = setInterval(() => {
        const elapsed = Math.floor((performance.now() - started) / 1000);
        setSeconds(elapsed);
        if (elapsed >= next.seconds && recorder.state === 'recording') recorder.stop();
      }, 250);
      setPhase('recording');
    } catch {
      if (session.current !== current) return;
      release();
      setPhase('fallback');
      setMessage('We could not open your camera or mic. Check browser permissions or choose a file.');
    }
  }

  function takePhoto() {
    const frame = video.current;
    if (!frame?.videoWidth) return setMessage('Wait for the camera preview, then try again.');
    const current = session.current;
    const canvas = document.createElement('canvas');
    canvas.width = frame.videoWidth;
    canvas.height = frame.videoHeight;
    canvas.getContext('2d').drawImage(frame, 0, 0);
    stopCaptureTracks(current?.stream);
    setPhase('opening');
    canvas.toBlob((blob) => {
      if (session.current !== current) return;
      release();
      review(blob);
    }, 'image/jpeg', 0.92);
  }

  function discard() {
    release();
    setPreview(null);
    setPhase('');
    setMessage('');
  }

  async function submit() {
    setPhase('submitting');
    setMessage('');
    try {
      await submitJob(option.kind, preview.blob, uploadKey.current);
      discard();
    } catch (error) {
      setMessage(error.message || 'Submission failed. Try again.');
      setPhase('review');
    }
  }

  const available = enabled && Boolean(user);
  const pending = job && ['queued', 'processing'].includes(job.status);
  return (
    <section className="hero-check capture-panel" aria-labelledby="capture-title">
      <h2 id="capture-title"><Icon name="view" />Capture</h2>
      <p className="small capture-intro">Photograph a sign or page, film a clip, or record up to 30 minutes of audio.</p>
      <div className="capture-actions">
        {OPTIONS.map((entry) => <button key={entry.kind} type="button" className="btn secondary" disabled={!available || Boolean(phase) || Boolean(job)} onClick={() => void start(entry)}><Icon name={entry.kind} />{entry.label}</button>)}
      </div>
      <p className="small capture-note">{available ? 'Get permission before recording other people.' : enabled ? 'Sign in with a personal account to save a private capture.' : 'In-app capture is unavailable on this deployment.'}</p>
      {(phase === 'camera' || (phase === 'recording' && option.kind === 'video')) && <video ref={video} className="capture-media" autoPlay muted playsInline aria-label="Camera preview" />}
      {phase === 'opening' && <p role="status">Opening or preparing the capture…</p>}
      {phase === 'camera' && <button type="button" className="btn" onClick={takePhoto}>Take picture</button>}
      {phase === 'recording' && <p><strong role="status">Recording</strong> <span aria-label="Elapsed time">{clock(seconds)}</span>{' '}
        <button type="button" className="btn" onClick={() => { if (session.current?.recorder?.state === 'recording') session.current.recorder.stop(); }}>Stop recording</button></p>}
      {(phase === 'fallback' || phase === 'camera') && <label className="capture-picker">Choose a file <input type="file" accept={`${option.kind}/*`} onChange={(event) => {
        const file = event.target.files?.[0];
        if (!file) return;
        release();
        setMessage('');
        review(file);
      }} /></label>}
      {preview && <div>
        {option.kind === 'image' && <img src={preview.url} alt="Capture preview" className="capture-media" />}
        {option.kind === 'video' && <video src={preview.url} controls playsInline className="capture-media" />}
        {option.kind === 'audio' && <audio src={preview.url} controls className="capture-media" />}
        <p className="small">Submitting sends this media for processing and saves the playable copy, extracted text and checks in your private Library.</p>
        <button type="button" className="btn" disabled={phase === 'submitting' || preview.blob.size > option.bytes * 1024 * 1024} onClick={() => void submit()}>{phase === 'submitting' ? 'Submitting…' : 'Submit capture'}</button>{' '}
        <button type="button" className="btn secondary" disabled={phase === 'submitting'} onClick={() => void start(option)}>Retake</button>
        {preview.blob.size > option.bytes * 1024 * 1024 && <p role="alert">Keep this capture under {option.bytes} MB.</p>}
      </div>}
      {phase && phase !== 'submitting' && <button type="button" className="btn secondary" onClick={discard}>Discard</button>}
      {message && <p className="small" role="status">{message}</p>}
      {pending && <p role="status">{job.status === 'queued' ? 'Capture queued.' : 'Reading your capture…'} You can return here while it runs.</p>}
      {job?.status === 'ready' && <button type="button" className="btn" onClick={async () => {
        if (await onOpen(job.documentId)) dismissJob();
        else setMessage('Could not open the saved capture.');
      }}>Open capture and ask</button>}
      {job?.status === 'failed' && <p role="status">{job.error} <button type="button" className="btn secondary" onClick={dismissJob}>Dismiss</button></p>}
    </section>
  );
}
