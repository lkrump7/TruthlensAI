import { setTimeout as delay } from 'node:timers/promises';
import { captureQueue } from '../lib/capture-queue.mjs';
import { processCapture } from '../lib/capture-media.mjs';

const queue = captureQueue();
while (true) {
  try {
    if (process.env.TRUTHLENS_CAPTURE_ENABLED !== 'true' || !(await queue.processNext(processCapture))) await delay(2000);
  } catch {
    console.error('[capture] queue unavailable');
    await delay(5000);
  }
}
