// Calls for the script start box: /api/scripts-create (jobs that are polled) and POST /api/scripts.
import { api, apiPost, apiGet } from '../../../lib/apiClient';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Start a background job and wait for it. onStage(text) gets the server's progress line. signal.aborted stops it. */
export async function runJob(path, body, { onStage, signal } = {}) {
  const { job_id: id } = await apiPost(`/scripts-create${path}`, body);
  const started = Date.now();
  let wait = 1200;
  while (!signal?.aborted) {
    await sleep(wait);
    if (signal?.aborted) break;
    const j = await apiGet(`/scripts-create/jobs/${id}`);
    if (j?.stage) onStage?.(j.stage);
    if (j?.status === 'done') return j.result;
    if (j?.status === 'failed') throw Object.assign(new Error(j.error || 'Something went wrong — try again'), { code: j.code });
    if (Date.now() - started > 6 * 60 * 1000) throw new Error('This is taking too long — try again');
    wait = Math.min(2500, wait + 300);
  }
  throw Object.assign(new Error('Cancelled'), { cancelled: true });
}

export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = (e) => resolve(String(e.target.result).split(',')[1] || '');
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

export const readMondayBrief = (link) => apiPost('/scripts-create/monday', { link });
export const listScripts = () => apiGet('/scripts');
export const listProductions = () => apiGet('/productions');
export const createScript = (body) => apiPost('/scripts', body);
export const attachSource = (scriptId, sourceFile) => api(`/scripts-create/${scriptId}/source`, { method: 'POST', body: { source_file: sourceFile } });
