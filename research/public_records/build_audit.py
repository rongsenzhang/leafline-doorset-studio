"""Generate the no-JavaScript architecture audit using the public register."""
import html
import json
from pathlib import Path

SITE = Path(__file__).resolve().parents[2] / "site"
rows = json.loads((SITE / "data/architecture-audit.json").read_text())
stages = ["Source ingestion","Visual and spatial matching","Deterministic rules","Costing and operations","Handover and integration"]
labels = {"usable":"Usable in v2.4","sample":"Checked on examples","missing":"Capability absent"}
body = []
for n,title in enumerate(stages,1):
    body.append(f'<section data-layer="{n}" id="layer-{n}"><p class="eyebrow">Architecture layer {n}</p><h2>{title}</h2>')
    for r in [r for r in rows if r["layer"]==n]:
        esc={k:html.escape(v,quote=True) for k,v in r.items() if isinstance(v,str)}
        body.append('''<article class="record" data-status="{v24Status}" id="{id}"><div><span class="tag">{status}</span><h3>{title}</h3></div><div><p><strong>v2.4.</strong> {v24}</p><p><strong>v2.5.</strong> {v25}</p><p><strong>Still open.</strong> {remaining}</p><a href="{demo}">Open evidence →</a> · <a href="https://github.com/rongsenzhang/leafline-doorset-studio/tree/v2.4.0/{v24Source}">v2.4 source ↗</a></div></article>'''.format(**esc,status=labels[r["v24Status"]]))
    body.append('</section>')
s=(Path(__file__).with_name("audit-shell.html")).read_text().replace('<!-- MATRIX -->','\n'.join(body))
(SITE/'audit.html').write_text(s)
