/** Door schedule reconciliation for a controlled, local demonstration. */
const columns = ['id', 'location', 'quantity', 'width', 'height', 'fire', 'acoustic', 'finish', 'evidence'];
const specFields = columns.filter(field => field !== 'id');
const owners = {
  id: 'Estimating', location: 'Sales', quantity: 'Estimating', width: 'Technical',
  height: 'Technical', fire: 'Compliance', acoustic: 'Technical',
  finish: 'Sales', evidence: 'Compliance'
};
const fieldsWithUnits = { width: 'mm', height: 'mm', acoustic: 'dB' };
const idPattern = /^[A-Z][A-Z0-9_-]*[0-9][A-Z0-9_-]*$/i;
const missing = /^(?:|tbc|tbd|unknown|n\/a|none|\?|[-–—])$/i;

function normalize(field, value) {
  const token = (value ?? '').trim().replace(/\s+/g, ' ');
  if (missing.test(token)) return { value: null, missing: true };
  if (field === 'id') return { value: idPattern.test(token) ? token.toUpperCase() : null };
  if (field === 'fire') {
    return { value: /^FD(?:30|60|90|120)S?$/i.test(token) ? token.toUpperCase() : null };
  }
  if (field === 'quantity' || field in fieldsWithUnits) {
    const unit = fieldsWithUnits[field];
    const pattern = unit ? new RegExp('^([0-9]+)(?:\\s*' + unit + ')?$', 'i') : /^([0-9]+)$/;
    const match = token.match(pattern);
    const number = match ? Number(match[1]) : NaN;
    return { value: Number.isSafeInteger(number) && number > 0 ? number : null };
  }
  if (field === 'evidence') {
    // A reference identifies a document for inspection. Its presence proves no technical claim.
    const reference = /^(?=[A-Za-z0-9._/#-]{2,80}$)(?=.*[0-9])[A-Za-z0-9][A-Za-z0-9._/#-]*$/;
    return { value: reference.test(token) ? token : null };
  }
  return { value: token };
}

export function readCsv(input) {
  const source = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const records = [];
  let fields = [], value = '', line = 1, start = 1, quoted = false, closed = false;
  function endField() {
    fields.push(value.trim());
    value = '';
    closed = false;
  }
  function endRecord() {
    endField();
    if (fields.length > 1 || fields[0]) records.push({ line: start, fields });
    fields = [];
  }
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') { value += '"'; i++; }
      else if (char === '"') { quoted = false; closed = true; }
      else { value += char; if (char === '\n') line++; }
    } else if (char === ',') {
      endField();
    } else if (char === '\n') {
      endRecord();
      start = ++line;
    } else if (char === '"') {
      if (value || closed) throw new Error('Unexpected CSV quote on line ' + line + '.');
      quoted = true;
    } else if (closed && char.trim()) {
      throw new Error('Unexpected text after a closing CSV quote on line ' + line + '.');
    } else {
      value += char;
    }
  }
  if (quoted) throw new Error('Unclosed CSV quote in the record starting on line ' + start + '.');
  endRecord();
  return records;
}

function addIssue(row, code, field, message) {
  row.issues.push({ code, field, message, owner: owners[field] ?? 'Technical' });
}

function makeRow(record, header) {
  const row = { sourceLine: record.line, specs: [], issues: [] };
  if (record.fields.length !== header.length) {
    addIssue(row, 'CSV_WIDTH', 'id', 'Schedule line ' + record.line + ' has ' +
      record.fields.length + ' cells for ' + header.length + ' columns.');
  }
  for (const field of columns) {
    const token = record.fields[header.indexOf(field)] ?? '';
    const parsed = normalize(field, token);
    const numeric = field === 'quantity' || field in fieldsWithUnits;
    row[field] = parsed.value ?? (numeric ? null : '');
    if (parsed.value === null) {
      const message = parsed.missing ? 'is missing' : 'has an unsupported value "' + token + '"';
      addIssue(row, parsed.missing ? 'SCHEDULE_MISSING' : 'SCHEDULE_UNSUPPORTED',
        field, 'Schedule ' + field + ' ' + message + ' on line ' + record.line + '.');
    }
  }
  return row;
}

function parseFields(line, text) {
  const match = text.trim().match(/^([^:\s]+)\s*:\s*(.*)$/);
  if (!match || !idPattern.test(match[1])) return null;
  const spec = { id: match[1].toUpperCase(), line, text, parser: 'field-list', fields: {}, provenance: {}, problems: [] };
  const seen = new Set();
  const clauses = match[2].replace(/\.$/, '').split(';');
  for (const clause of clauses) {
    const pattern = /^([a-z]+)\s*(?::|=)\s*(.*)$|^([a-z]+)(?:\s+(.+))?$/i;
    const parts = clause.trim().match(pattern);
    const field = (parts?.[1] ?? parts?.[3] ?? '').toLowerCase();
    if (!specFields.includes(field)) {
      spec.problems.push({ code: 'SPEC_UNSUPPORTED', field: 'specification',
        message: 'Unrecognised clause on specification line ' + line + ' (“' + clause.trim() + '”).' });
      continue;
    }
    if (seen.has(field)) {
      spec.problems.push({ code: 'SPEC_REPEAT', field,
        message: 'Repeated ' + field + ' clause on specification line ' + line + '.' });
      continue;
    }
    seen.add(field);
    const { value, missing: absent } = normalize(field, parts[2] ?? parts[4]);
    if (value === null) {
      spec.problems.push({ code: absent ? 'SPEC_MISSING' : 'SPEC_UNSUPPORTED', field,
        message: 'Specification line ' + line + ' gives no supported ' + field + ' value.' });
      continue;
    }
    spec.fields[field] = value;
    spec.provenance[field] = { line, text: clause.trim() };
  }
  return spec;
}

// Each supported sentence must match in full. A trailing condition or alternative
// invalidates the whole statement so that a plausible prefix cannot release a door.
const performanceForms = [
  /^requires\s+(?<fireQuote>(?:a\s+fire\s+rating\s+of\s+)?(?<fire>FD[0-9]+S?))(?:\s+and\s+(?<acousticQuote>an\s+acoustic\s+rating\s+of\s+(?<acoustic>[0-9]+)\s*dB))?$/i,
  /^is\s+specified\s+as\s+(?<fireQuote>(?<fire>FD[0-9]+S?))(?:\s+with\s+(?<acousticQuote>an\s+acoustic\s+rating\s+of\s+(?<acoustic>[0-9]+)\s*dB))?$/i
];
const dimensionsForm = /^has\s+nominal\s+dimensions\s+of\s+(?<dimensions>(?<width>[0-9]+)\s*(?:x|×|by)\s*(?<height>[0-9]+)\s*mm)$/i;

function parseEnglish(line, text) {
  const heading = text.trim().match(/^door\s+([a-z][a-z0-9_-]*)\s+(.+?)\.?$/i);
  if (!heading || !idPattern.test(heading[1])) return null;
  const spec = { id: heading[1].toUpperCase(), line, text, parser: 'english-sentence', fields: {}, provenance: {}, problems: [] };
  const assertion = heading[2];
  const matches = performanceForms.map(pattern => assertion.match(pattern)).find(Boolean)
    ?? assertion.match(dimensionsForm);
  if (matches) {
    const values = matches.groups;
    for (const field of ['fire', 'acoustic', 'width', 'height']) {
      if (values[field] === undefined) continue;
      const { value } = normalize(field, values[field]);
      if (value === null) {
        spec.problems.push({ code: 'SPEC_UNSUPPORTED', field,
          message: 'Unsupported ' + field + ' in the sentence on specification line ' + line + '.' });
        break;
      }
      spec.fields[field] = value;
      spec.provenance[field] = { line, text: values[field + 'Quote'] ?? values.dimensions };
    }
  } else {
    spec.problems.push({ code: 'SPEC_UNSUPPORTED', field: 'specification',
      message: 'The entire sentence on specification line ' + line + ' needs review. Its wording may qualify or change the requested scope.' });
  }
  if (spec.problems.length) {
    spec.fields = {};
    spec.provenance = {};
  }
  return spec;
}

function compareKey(field, value) {
  // Descriptive text is case-insensitive. Document references retain their exact case.
  return ['finish', 'location'].includes(field) ? value.toLowerCase() : value;
}

function reconcile(row) {
  const declared = new Map();
  for (const spec of row.specs) {
    for (const issue of spec.problems) addIssue(row, issue.code, issue.field, issue.message);
    for (const [field, value] of Object.entries(spec.fields)) {
      const key = compareKey(field, value);
      if (declared.has(field) && declared.get(field).key !== key) {
        addIssue(row, 'SPEC_CONFLICT', field, 'Specification lines ' +
          declared.get(field).line + ' and ' + spec.line + ' disagree on ' + field + '.');
      }
      if (!declared.has(field)) declared.set(field, { key, line: spec.line });
      if (row[field] !== '' && row[field] !== null && compareKey(field, row[field]) !== key) {
        addIssue(row, 'SOURCE_CONFLICT', field, 'Schedule line ' + row.sourceLine +
          ' gives ' + row[field] + ', specification line ' + spec.line + ' gives ' + value + '.');
      }
    }
  }
  if (!row.specs.length) {
    addIssue(row, 'NO_SPEC', 'id', 'No specification line matches this door ID.');
    return;
  }
  for (const field of ['fire', 'acoustic']) {
    if (!declared.has(field)) {
      addIssue(row, 'REQUIREMENT_MISSING', field, 'The specification does not state a supported ' + field + ' requirement.');
    }
  }
}

export function parsePack(csv, text, options = {}) {
  const result = { rows: [], errors: [], unmatched: [] };
  if (typeof csv !== 'string' || typeof text !== 'string') {
    result.errors.push('Supply the schedule and specification as text.');
    return result;
  }
  let records;
  try { records = readCsv(csv); }
  catch (error) { result.errors.push(error.message); return result; }
  const header = records.shift()?.fields.map(field => field.toLowerCase()) ?? [];
  if (!header.length) {
    result.errors.push('The schedule is empty.');
    return result;
  }
  const missingColumns = columns.filter(field => !header.includes(field));
  const extraColumns = header.filter(field => !columns.includes(field));
  if (missingColumns.length) result.errors.push('Missing schedule columns: ' + missingColumns.join(', ') + '.');
  if (extraColumns.length) result.errors.push('Unsupported schedule columns: ' + extraColumns.join(', ') + '.');
  if (new Set(header).size !== header.length) result.errors.push('The schedule has duplicate column headings.');
  if (result.errors.length) return result;
  if (!records.length) result.errors.push('The schedule has no door records.');

  const byId = new Map();
  for (const record of records) {
    const row = makeRow(record, header);
    result.rows.push(row);
    if (!row.id) continue;
    if (!byId.has(row.id)) byId.set(row.id, []);
    byId.get(row.id).push(row);
  }
  for (const group of byId.values()) {
    if (group.length < 2) continue;
    const lines = group.map(row => row.sourceLine).join(', ');
    for (const row of group) addIssue(row, 'DUPLICATE_ID', 'id', 'Duplicate ID on schedule lines ' + lines + '.');
  }

  const lines = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  lines.forEach((raw, index) => {
    if (!raw.trim()) return;
    const line = index + 1;
    const english = options?.naturalEnglish === true && /^door\s/i.test(raw.trim());
    const spec = english ? parseEnglish(line, raw) : parseFields(line, raw);
    if (!spec || !byId.has(spec.id)) {
      result.unmatched.push({ id: spec?.id ?? '', line, text: raw,
        reason: spec ? 'Door ID absent from schedule.' : english ? 'Unrecognised sentence or opening ID.' : 'Expected an opening ID followed by a colon.' });
      return;
    }
    if (english && spec.problems.length) {
      result.unmatched.push({ id: spec.id, line, text: raw,
        reason: 'Unresolved English sentence. Check all opening references, units and conditions.' });
    }
    for (const row of byId.get(spec.id)) row.specs.push(spec);
  });
  result.rows.forEach(reconcile);
  return result;
}

// Decimal strings are converted to integer hundredths before any multiplication.
function hundredths(input) {
  if (typeof input !== 'string' && typeof input !== 'number') return null;
  const match = String(input).trim().match(/^([0-9]{1,14})(?:\.([0-9]{1,2}))?$/);
  return match ? BigInt(match[1]) * 100n + BigInt((match[2] ?? '').padEnd(2, '0')) : null;
}

export function estimate(row, rates) {
  if (!Number.isSafeInteger(row?.quantity) || row.quantity < 1 || !rates) return null;
  const names = ['leaf', 'frame', 'hardware', 'hours', 'hourly', 'markup'];
  const amounts = names.map(name => hundredths(rates[name]));
  if (amounts.includes(null)) return null;
  const [leaf, frame, hardware, hours, hourly, percentage] = amounts;
  const qty = BigInt(row.quantity);
  const materials = qty * (leaf + frame + hardware);
  const labour = (qty * hours * hourly + 50n) / 100n;
  const cost = materials + labour;
  const markup = (cost * percentage + 5000n) / 10000n;
  const total = cost + markup;
  if (total > 2n ** 52n) return null; // Preserve penny precision in numeric GBP output.
  return Object.fromEntries(Object.entries({ materials, labour, cost, markup, total })
    .map(([name, pennies]) => [name, Number(pennies) / 100]));
}
