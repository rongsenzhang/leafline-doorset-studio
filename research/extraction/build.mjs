/** Regenerate the evidence page from the archived Worker receipts, offline. */
import {readFile, writeFile} from 'node:fs/promises';
import {evaluate} from './measure.mjs';
import {render} from './render.mjs';

const data = new URL('../../site/data/enquiry-extraction-v28.json', import.meta.url);
const page = new URL('../../site/extraction.html', import.meta.url);
const source = process.argv[2];
const records = source
  ? (await readFile(source, 'utf8')).trim().split('\n').map(line => JSON.parse(line))
  : JSON.parse(await readFile(data, 'utf8')).cases.map(row => row.receipt).filter(Boolean);
const report = evaluate(records);
if (source) {
  // A new run always goes to stdout. Publishing requires a deliberate review of
  // the receipts and the surrounding case commentary.
  console.log(JSON.stringify(report, null, 2));
} else {
  await writeFile(data, JSON.stringify(report, null, 2) + '\n');
  await writeFile(page, render(report));
}
