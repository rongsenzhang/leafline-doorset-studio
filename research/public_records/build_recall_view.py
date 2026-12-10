"""Refresh the initial sliding-door table for readers with JavaScript disabled."""
from pathlib import Path
import json
import re

SITE = Path(__file__).resolve().parents[2] / 'site'
file = SITE / 'door-recall.html'
page = file.read_text()
data = json.loads((SITE / 'data/door-recall-v26.json').read_text())
before, after = (data[k]['perClass']['sliding'] for k in ('baseline', 'enhanced'))
pair = data['paired']['byClass']['sliding']


def content(element, ident, value):
    global page
    pattern = rf'(<{element} id="{ident}"[^>]*>).*?(</{element}>)'
    page, n = re.subn(pattern, lambda m: m.group(1) + value + m.group(2), page, flags=re.DOTALL)
    if n != 1:
        raise ValueError(f'Missing or repeated element {ident}')


content('p','paired',f"{pair['gained']:,} newly matched · {pair['lost']:,} previously matched doors lost · {pair['stillMissed']:,} missed by both.")
content('caption','caption',f"Sliding · {after['tp']+after['fn']:,} labelled doors")
rows = []
for title, key in [('Recall','recall'),('False predictions','fp'),('Matched doors','tp'),
                   ('Missed doors','fn'),('Precision','precision'),('F1','f1')]:
    cells = []
    for model in (before,after):
        value = model[key]
        display = '—' if value is None else (f'{value:.1%}' if key in ('recall','precision','f1') else f'{value:,}')
        cells.append(f'<td>{display}</td>')
    rows.append(f'<tr><th scope="row">{title}</th>{"".join(cells)}</tr>')
content('tbody','scores','\n'+'\n'.join(rows)+'\n')
file.write_text(page)
