"""Generate the no-JavaScript architecture audit using the public register."""
import html
import json
from pathlib import Path

SITE = Path(__file__).resolve().parents[2] / "site"
rows = json.loads((SITE / "data/architecture-audit.json").read_text())
review = json.loads((SITE / "data/architecture-review-v28.json").read_text())
assert set(review) == {r["id"] for r in rows}
stages = ["Source ingestion","Visual and spatial matching","Deterministic rules","Costing and operations","Handover and integration"]
labels = {"usable":"Usable in the demo","sample":"Checked on examples","missing":"Capability absent"}
body = []
for n,title in enumerate(stages,1):
    body.append(f'<section data-layer="{n}" id="layer-{n}"><p class="eyebrow">Architecture layer {n}</p><h2>{title}</h2>')
    for r in [r for r in rows if r["layer"]==n]:
        esc={k:html.escape(v,quote=True) for k,v in r.items() if isinstance(v,str)}
        item={k:html.escape(v,quote=True) for k,v in review[r["id"]].items()}
        assert (SITE / item["link"].split("#")[0]).is_file()
        body.append(f'''<article class="record" data-status="{esc['v24Status']}" data-current="{item['status']}" id="{esc['id']}">
<div><span class="tag" data-latest>v2.8 · {labels[item['status']]}</span><span class="tag" data-history hidden>v2.4 · {labels[esc['v24Status']]}</span><h3>{esc['title']}</h3></div>
<div><p>{item['current']}</p><p><strong>Still open.</strong> {item['open']}</p><a href="{item['link']}">Inspect this capability →</a>
<details><summary>v2.4 · {labels[esc['v24Status']]} / v2.5 checks</summary>
<p><strong>v2.4.</strong> {esc['v24']}</p><p><strong>v2.5.</strong> {esc['v25']}</p><p><strong>Open at v2.5.</strong> {esc['remaining']}</p>
<a href="{esc['demo']}">Earlier evidence →</a> · <a href="https://github.com/rongsenzhang/leafline-doorset-studio/tree/v2.4.0/{esc['v24Source']}">v2.4 source ↗</a></details></div></article>''')
    body.append('</section>')
s=(Path(__file__).with_name("audit-shell.html")).read_text().replace('<!-- MATRIX -->','\n'.join(body))
(SITE/'audit.html').write_text(s)
