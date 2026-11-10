import { useEffect, useState } from 'react';

export function useCaptureJob(user, setMessage) {
  const [job, setJob] = useState(null);
  const storageKey = `truthlens:capture:${user}`;

  useEffect(() => {
    if (!user) return;
    const saved = localStorage.getItem(storageKey);
    if (saved) setJob({ id: saved, status: 'queued' });
  }, [storageKey, user]);

  useEffect(() => {
    if (!job?.id || !['queued', 'processing'].includes(job.status)) return;
    const controller = new AbortController();
    let timer;
    async function poll() {
      try {
        const response = await fetch(`/api/captures/${job.id}`, { signal: controller.signal });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (response.status === 401 || response.status === 404) {
          localStorage.removeItem(storageKey);
          setJob(null);
          setMessage(data.error);
          return;
        }
        if (!response.ok) throw new Error();
        if (data.status !== job.status) {
          setJob(data);
          return;
        }
      } catch {
        if (controller.signal.aborted) return;
        setMessage('Connection interrupted. We will check the submission again.');
      }
      timer = setTimeout(poll, 2500);
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [job, setMessage, storageKey]);

  async function submitJob(kind, blob, key) {
    const form = new FormData();
    form.append('file', blob, blob.name || 'capture');
    const response = await fetch(`/api/captures?kind=${kind}`, {
      method: 'POST', headers: { 'idempotency-key': key }, body: form,
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Submission failed.');
    localStorage.setItem(storageKey, data.id);
    setJob(data);
  }

  function dismissJob() {
    localStorage.removeItem(storageKey);
    setJob(null);
  }

  return { job, submitJob, dismissJob };
}
