const repository = 'https://github.com/rongsenzhang/leafline-doorset-studio/blob/main/';

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function resource(path, label) {
  const a = element('a', label);
  a.href = repository + path;
  return a;
}

function details(title, child) {
  const section = element('details');
  section.append(element('summary', title), child);
  return section;
}

function table(headings, rows, description) {
  const wrapper = element('div', undefined, 'table-scroll');
  const output = element('table');
  output.setAttribute('aria-label', description);
  const head = output.createTHead().insertRow();
  for (const heading of headings) {
    const th = element('th', heading);
    th.scope = 'col';
    head.append(th);
  }
  const body = output.createTBody();
  for (const values of rows) {
    const tr = body.insertRow();
    for (const value of values) tr.append(element('td', value));
  }
  wrapper.append(output);
  return wrapper;
}

function methodCard(category, title, introduction) {
  const card = element('article');
  card.append(element('span', category, 'kicker'), element('h2', title), element('p', introduction));
  return card;
}

function detectorCard(data) {
  const card = methodCard('Drawing interpretation', 'Find a door swing',
    'A straight edge can belong to a wall or a door. The second detector also looks for an arc and clear space inside the swing.');
  card.append(element('p', data.nDoors + ' labelled door marks across ' + data.nCases +
    ' original test drawings. Each prediction can match one annotated centre within ' + data.thresholdPx + ' pixels.'),
    table(['Detector', 'Found', 'False marks', 'Missed'], [
      ['Straight edge', data.baseline.tp, data.baseline.fp, data.baseline.fn],
      ['Leaf and arc', data.enhanced.tp, data.enhanced.fp, data.enhanced.fn]
    ], 'Pooled door detection results'));
  const partial = data.cases.find(entry => entry.image === 'partial-arcs.png');
  if (partial) {
    card.append(element('p', 'On the partial-arc sheet, the second detector found ' +
      partial.enhanced.tp + ' of ' + partial.nDoors + ' doors and added ' + partial.enhanced.fp +
      ' false marks. Check the underlying plan whenever an opening is missing.'));
  }
  const rows = data.cases.map(item => [item.image, item.nDoors, item.enhanced.tp, item.enhanced.fp, item.enhanced.fn]);
  card.append(details('Results by drawing', table(['Fixture', 'Doors', 'Found', 'False', 'Missed'],
    rows, 'Leaf-and-arc detector by drawing')), resource('vision/README.md', 'Reproduce the drawing test ↗'));
  return card;
}

function routingCard(model) {
  const m = model.metrics;
  const card = methodCard('Enquiry routing', 'Choose a first reader',
    'A multinomial Naive Bayes classifier learns which words occur in enquiries for each team. The comparison sends every enquiry to ' +
    m.baseline.label + ', using the training-majority rule and a fixed tie-break.');
  card.append(element('p', 'Trained on ' + m.trainCount + ' authored messages. The ' + m.testCount +
    ' held-out messages use different wording families. Each message has one intended reader.'),
    table(['Routing method', 'Correct / tested'], [
      ['Majority baseline', m.baseline.correct + ' / ' + m.testCount],
      ['Learned word counts', m.correct + ' / ' + m.testCount]
    ], 'Enquiry routing results'));
  const compliance = m.perClass.Compliance;
  card.append(element('p', 'The router recognised ' + compliance.correct + ' of ' + compliance.support +
    ' compliance enquiries. A human reader still has to interpret the request and decide what happens next.'));
  const examples = element('div');
  for (const error of m.errors) {
    const item = element('div', undefined, 'event');
    item.append(element('p', '“' + error.text + '”'), element('small', error.id +
      ' · Assigned ' + error.predicted + ' · Expected ' + error.expected));
    examples.append(item);
  }
  card.append(details('Inspect the ' + m.errors.length + ' missed routes', examples),
    resource('research/triage.py', 'Reproduce the routing test ↗'));
  return card;
}

function predict(model, text) {
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  const vocabulary = model.tokenLogProb[model.classes[0]];
  const known = words.filter(word => Object.hasOwn(vocabulary, word));
  if (!known.length) return 'Manual triage required. The model recognises none of the words in this enquiry.';

  const scores = model.classes.map(team => ({
    team, score: known.reduce((score, word) => score + model.tokenLogProb[team][word], model.logPrior[team])
  })).sort((a, b) => b.score - a.score);
  if (Math.abs(scores[0].score - scores[1].score) < 1e-9) {
    return 'Manual triage required. Multiple teams share the highest model score.';
  }
  return 'Suggested first reader: ' + scores[0].team + '. Next closest: ' + scores[1].team +
    '. Recognised ' + known.length + ' of ' + words.length + ' word tokens. Confirm the handoff with a human reviewer.';
}

function tryRouter(model) {
  const card = methodCard('Local model', 'Try an enquiry',
    'Use a short English enquiry. The model scores familiar words in your browser. Message order, negation and requests covering several teams can change the intended meaning.');
  const form = element('form');
  const label = element('label', 'Enquiry text', 'field');
  const input = element('textarea');
  input.rows = 3;
  input.maxLength = 600;
  input.required = true;
  input.value = 'Does the assessment cover the closer and glazing combination?';
  label.append(input);
  const submit = element('button', 'Suggest a team', 'button main');
  submit.type = 'submit';
  const actions = element('div', undefined, 'form-actions');
  actions.append(submit);
  if (model.metrics.errors.length) {
    const example = element('button', 'Try a missed enquiry', 'button lite');
    example.type = 'button';
    const missed = model.metrics.errors.find(entry => entry.expected === 'Compliance') ?? model.metrics.errors[0];
    example.addEventListener('click', () => {
      input.value = missed.text;
      output.textContent = predict(model, input.value) + ' The author-labelled reader for this held-out case is ' + missed.expected + '.';
    });
    actions.append(example);
  }
  const output = element('p', '', 'hint');
  output.setAttribute('role', 'status');
  form.addEventListener('submit', event => {
    event.preventDefault();
    output.textContent = predict(model, input.value);
  });
  input.addEventListener('input', () => { output.textContent = ''; });
  form.append(label, actions, output);
  card.append(form);
  return card;
}

function ruleCard() {
  const card = methodCard('Specification reconciliation', 'Keep both source values',
    'The rule engine reads a controlled specification and a schedule, joins them by door ID and compares each declared field. A disagreement stays open for review.');
  card.append(element('p', 'For opening D02, schedule line 3 requests FD30S and specification line 2 requests FD60S. The engine preserves both values, identifies the fire field and routes the question to Compliance.'),
    element('p', 'The phone or desktop workspace can replay this example. A complete row is eligible for budget review. Checking a certificate against the actual assembly requires a competent person.'),
    resource('docs/rules.md', 'Inspect the field rules and arithmetic ↗'));
  return card;
}

async function sample(name) {
  const response = await fetch(new URL('sample/' + name, import.meta.url));
  if (!response.ok) throw new Error('Could not load ' + name);
  return response.json();
}

export async function renderMethods(container) {
  container.replaceChildren(element('p', 'Loading the evaluations…', 'hint'));
  try {
    const [model, vision] = await Promise.all([sample('triage-model.json'), sample('vision-evaluation.json')]);
    const grid = element('div', undefined, 'story-grid');
    grid.append(detectorCard(vision), routingCard(model), ruleCard(), tryRouter(model));
    const resources = element('div', undefined, 'resource-list');
    resources.append(resource('vision/fixtures/annotations.json', 'Drawing annotations and coordinates ↗'),
      resource('research/data/enquiries.csv', 'Labelled enquiries and train/test split ↗'),
      resource('tests/engine.test.mjs', 'Reconciliation and costing tests ↗'));
    container.replaceChildren(grid, resources);
  } catch {
    const notice = element('p', 'The evaluation files could not be loaded. ', 'notice');
    notice.setAttribute('role', 'alert');
    notice.append(resource('site/sample', 'Open the published source files ↗'));
    const retry = element('button', 'Retry loading', 'button secondary');
    retry.type = 'button';
    retry.addEventListener('click', () => renderMethods(container));
    container.replaceChildren(notice, retry);
  }
}
