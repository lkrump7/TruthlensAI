import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const DAY_MS = 24 * 60 * 60 * 1000;
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const validId = (id) => /^[a-f0-9]{64}$/.test(id);

/** @param {{id: string, status: string, documentId?: string, error?: string, errorCode?: string}} job */
function summary({ id, status, documentId, error, errorCode }) {
  return { id, status, ...(documentId ? { documentId } : {}), ...(error ? { error } : {}), ...(errorCode ? { errorCode } : {}) };
}

// The web process publishes whole job directories. Only the dedicated
// worker advances jobs, including ones left processing after a restart.
export function captureQueue(root = process.env.TRUTHLENS_CAPTURE_DIR || 'data/captures') {
  const jobPath = (id) => join(root, id, 'job.json');
  const mediaPath = (id) => join(root, id, 'media');
  async function load(id) {
    if (!validId(id)) return null;
    try {
      return JSON.parse(await readFile(jobPath(id), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }
  async function update(job, fields) {
    const temp = join(root, job.id, 'job.tmp');
    await writeFile(temp, JSON.stringify({ ...job, ...fields, updatedAt: Date.now() }), { mode: 0o600 });
    await rename(temp, jobPath(job.id));
  }
  return {
    async submit({ owner, key, kind, bytes }) {
      const id = hash(JSON.stringify([owner, key]));
      const digest = hash(bytes);
      let existing = await load(id);
      if (!existing) {
        const temp = join(root, `staging-${randomUUID()}`);
        const job = { id, owner, kind, digest, status: 'queued', updatedAt: Date.now() };
        await mkdir(root, { recursive: true, mode: 0o700 });
        await mkdir(temp, { mode: 0o700 });
        try {
          await writeFile(join(temp, 'media'), bytes, { mode: 0o600 });
          await writeFile(join(temp, 'job.json'), JSON.stringify(job), { mode: 0o600 });
          try {
            await rename(temp, join(root, id));
            return summary(job);
          } catch (error) {
            existing = await load(id);
            if (!existing) throw error;
          }
        } finally {
          await rm(temp, { recursive: true, force: true });
        }
      }
      if (existing.digest !== digest || existing.kind !== kind) {
        throw Object.assign(new Error('This submission key belongs to a different capture.'), { code: 'capture-conflict' });
      }
      return summary(existing);
    },
    async status(id, owner) {
      const job = await load(id);
      return job && job.owner === owner ? summary(job) : null;
    },
    async processNext(processMedia) {
      await mkdir(root, { recursive: true, mode: 0o700 });
      const pending = [];
      for (const id of await readdir(root)) {
        if (id.startsWith('staging-')) {
          const path = join(root, id);
          const info = await stat(path).catch(() => null);
          if (info && Date.now() - info.mtimeMs >= DAY_MS) await rm(path, { recursive: true, force: true });
          continue;
        }
        const job = await load(id);
        if (!job) continue;
        if (job.status === 'ready') await rm(mediaPath(id), { force: true });
        else if (job.status === 'failed' && Date.now() - job.updatedAt >= DAY_MS) {
          await rm(join(root, id), { recursive: true, force: true });
        } else if (job.status === 'queued' || job.status === 'processing') pending.push(job);
      }
      const job = pending.sort((a, b) => a.updatedAt - b.updatedAt)[0];
      if (!job) return false;
      const started = Date.now();
      await update(job, { status: 'processing' });
      let documentId;
      try {
        documentId = await processMedia(job, mediaPath(job.id));
      } catch (error) {
        await update(job, {
          status: 'failed',
          error: error.captureMessage || 'Processing failed. Submit the capture again to retry.',
          errorCode: error.captureErrorCode || 'processing-failed',
        });
        console.warn('[capture] processing failed', { kind: job.kind, elapsedMs: Date.now() - started });
        return true;
      }
      await update(job, { status: 'ready', documentId });
      await rm(mediaPath(job.id), { force: true });
      console.info('[capture] ready', { kind: job.kind, processingMs: Date.now() - started, waitMs: started - job.updatedAt });
      return true;
    },
  };
}
