/** Explicit opt-in collection from the published Leafline service. No API key is read here. */
import {open} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {prepareCorpus} from './corpus.mjs';
import {validSnippet} from '../../worker/extract.mjs';
import {model} from '../../worker/model.mjs';

const endpoint = 'https://leafline-review-assistant.rongsenzhang-common-hours-8c01a2fc7d8b.workers.dev/extract';
const [, , consent, destination] = process.argv;
if (consent !== '--use-18-shared-attempts' || !destination) {
  throw Error('Use --use-18-shared-attempts and a new JSONL path to collect one live run.');
}
const cases = prepareCorpus();
if (cases.length !== 18 || !cases.every(item => validSnippet(item.text))) {
  throw Error('Expected 18 valid synthetic enquiries');
}
const corpusSha256 = createHash('sha256').update(JSON.stringify(cases)).digest('hex');
const log = await open(destination, 'wx');
try {
  for (const {id, text} of cases) {
    const row = {id, corpusSha256, observedUtc: new Date().toISOString()};
    try {
      const response = await fetch(endpoint, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(85000),
        headers: {Origin: 'https://rongsenzhang.github.io', 'Content-Type': 'application/json'},
        body: JSON.stringify({text})
      });
      row.status = response.status;
      const data = await response.json();
      if (response.ok && data.mode === 'live' && data.model === model &&
          data.revision === 'extract-v1.1' && Array.isArray(data.fields)) {
        row.result = data;
      } else {
        row.error = /^[a-z_]{1,45}$/.test(data.error) ? data.error : 'unexpected_response';
      }
    } catch {
      row.error = 'network_or_decode_error';
    }
    await log.writeFile(JSON.stringify(row) + '\n');
    await log.sync();
    console.log(id, row.status, row.error ?? 'recorded');
    if (row.error) break;
  }
} finally {
  await log.close();
}
