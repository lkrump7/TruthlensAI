'use client';
import { useEffect, useRef, useState } from 'react';
import { MicButton } from './mic.js';
import { VerdictView } from './verdict.js';

function timestamp(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function Excerpts({ excerpts, onSeek }) {
  return excerpts?.map(({ page, text, atSec }) => (
    <blockquote key={page} className="capture-excerpt">
      {atSec !== undefined && <button type="button" className="btn secondary" onClick={() => onSeek(atSec)}>Play at {timestamp(atSec)}</button>}
      <p>{text}</p>
    </blockquote>
  ));
}

export function CaptureQuestions({ doc }) {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pages, setPages] = useState(null);
  const media = useRef(null);
  const source = `/api/documents/${doc.id}/media`;
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/documents/${doc.id}`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : Promise.reject())
      .then((data) => setPages(data.document.contentPages || []))
      .catch(() => { if (!controller.signal.aborted) setPages([]); });
    return () => controller.abort();
  }, [doc.id]);

  function seek(seconds) {
    if (!media.current) return;
    media.current.currentTime = seconds;
    void media.current.play().catch(() => {});
  }

  async function ask(event) {
    event.preventDefault();
    setBusy(true);
    setAnswer(null);
    setError('');
    try {
      const response = await fetch(`/api/captures/${doc.id}/ask`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({ question }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setAnswer(data);
    } catch (failure) {
      setError(failure.message || 'The question could not be answered. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function check(candidate) {
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`/api/documents/${doc.id}/claims/${candidate.id}/verify`, { method: 'POST' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setAnswer({ kind: 'check', claim: data.claim, excerpts: candidate.excerpts });
    } catch (failure) {
      setError(failure.message || 'The check could not finish. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Ask about this capture">
      {doc.kind === 'image' && <img className="capture-media" src={source} alt="Saved capture" />}
      {doc.kind === 'audio' && <audio className="capture-media" ref={media} src={source} controls preload="metadata" />}
      {doc.kind === 'video' && <video className="capture-media" ref={media} src={source} controls playsInline preload="metadata" />}
      {doc.media?.inspectedAt?.length > 0 && <div className="capture-times">
        <span>Frames inspected</span>
        {doc.media.inspectedAt.map((second) => <button key={second} type="button" className="btn secondary" onClick={() => seek(second)} aria-label={`Play video at ${timestamp(second)}`}>{timestamp(second)}</button>)}
      </div>}
      <details>
        <summary>{doc.kind === 'image' ? 'Visible text and scene' : 'Timestamped excerpts'}</summary>
        {pages === null && <p>Loading excerpts…</p>}
        {pages?.length === 0 && <p>The excerpts could not be loaded.</p>}
        <Excerpts onSeek={seek} excerpts={pages?.map(({ page, text }) => {
          const time = text.match(/^\[([\d:]+)/)?.[1];
          return { page, text, ...(time ? { atSec: time.split(':').reduce((n, part) => n * 60 + Number(part), 0) } : {}) };
        })} />
      </details>
      <form onSubmit={ask}>
        <label htmlFor="capture-question">Ask about this capture</label>
        <div className="input-with-mic">
          <textarea id="capture-question" rows={3} maxLength={2000} value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Which claim should I check? What did the speaker say about the deadline?" />
          <MicButton variant="inline" label="Dictate a question about this capture" onText={(text) => setQuestion(text.slice(0, 2000))} />
        </div>
        <button type="submit" className="btn" disabled={busy || !question.trim()}>Ask</button>
      </form>
      {busy && <p role="status">Working on your question…</p>}
      {error && <p role="alert">{error}</p>}
      {answer?.kind === 'unclear' && <p role="status">I could not find a clear match. Quote the words you want checked, name the topic, or try a clearer capture.</p>}
      {answer?.kind === 'quote' && <h3>{doc.kind === 'image' ? 'Visible text' : 'What the recording says'}</h3>}
      {answer?.kind === 'choose' && <div>
        <h3>Which claim did you mean?</h3>
        {answer.candidates.map((candidate) => <div key={candidate.id}>
          <button type="button" className="btn secondary" disabled={busy} onClick={() => void check(candidate)}>{candidate.text}</button>
          <Excerpts excerpts={candidate.excerpts} onSeek={seek} />
        </div>)}
      </div>}
      {answer?.kind === 'check' && <h3>Excerpt from your capture</h3>}
      <Excerpts excerpts={answer?.excerpts} onSeek={seek} />
      {answer?.kind === 'check' && <VerdictView r={answer.claim} docId={doc.id} />}
    </section>
  );
}
