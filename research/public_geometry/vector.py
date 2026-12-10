"""FloorPlanCAD geometry reader and candidate generation. Inference never receives SVG attributes or labels."""

from collections import defaultdict, namedtuple
import hashlib
import math
import re
from xml.etree import ElementTree as ET

Line = namedtuple("Line", "p q")
Arc = namedtuple("Arc", "p q centre radius ratio sweep bounds")
Geometry = namedtuple("Geometry", "lines arcs fingerprint")
Target = namedtuple("Target", "kind bounds")
Candidate = namedtuple("Candidate", "kind box features arcs")
NAMES = ("single", "double", "sliding", "folding", "revolving", "rolling")
NUM = re.compile(r"[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?")
TAU = 2 * math.pi


def limits(points):
    xs, ys = zip(*points)
    return min(xs), min(ys), max(xs), max(ys)


def union(a, b):
    return min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])


def iou(a, b):
    area = max(0.0, min(a[2], b[2]) - max(a[0], b[0])) * max(
        0.0, min(a[3], b[3]) - max(a[1], b[1])
    )
    if not area:
        return 0.0
    return area / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - area)


def arc_geometry(p, q, rx, ry, rotation, large, sweep):
    """SVG endpoint-arc implementation, including ellipse radii correction and signed sweep."""
    rx, ry = abs(rx), abs(ry)
    if not rx or not ry or p == q:
        return None
    phi = math.radians(rotation)
    co, si = math.cos(phi), math.sin(phi)
    dx, dy = (p[0] - q[0]) / 2, (p[1] - q[1]) / 2
    x, y = co * dx + si * dy, -si * dx + co * dy
    lam = (x / rx) ** 2 + (y / ry) ** 2
    if lam > 1:
        scale = math.sqrt(lam)
        rx *= scale
        ry *= scale
        lam = 1.0
    sign = -1 if bool(large) == bool(sweep) else 1
    coef = sign * math.sqrt(max(0.0, (1 - lam) / lam))
    ux, uy = coef * rx * y / ry, -coef * ry * x / rx
    cx = co * ux - si * uy + (p[0] + q[0]) / 2
    cy = si * ux + co * uy + (p[1] + q[1]) / 2
    a = math.atan2((y - uy) / ry, (x - ux) / rx)
    b = math.atan2((-y - uy) / ry, (-x - ux) / rx)
    extent = (b - a) % TAU if sweep else (a - b) % TAU
    xs = math.atan2(-ry * si, rx * co)
    ys = math.atan2(ry * co, rx * si)
    pts = [p, q]
    for t in (xs, xs + math.pi, ys, ys + math.pi):
        if ((t - a) % TAU if sweep else (a - t) % TAU) <= extent + 1e-8:
            pts.append(
                (
                    cx + rx * co * math.cos(t) - ry * si * math.sin(t),
                    cy + rx * si * math.cos(t) + ry * co * math.sin(t),
                )
            )
    return Arc(
        p,
        q,
        (cx, cy),
        (rx + ry) / 2,
        min(rx, ry) / max(rx, ry),
        math.degrees(extent),
        limits(pts),
    )


def parse(blob):
    root = ET.fromstring(blob)
    view = [float(x) for x in root.attrib["viewBox"].split()]
    if view[0:2] != [0, 0] or min(view[2:]) <= 0:
        raise ValueError("Unexpected viewBox")
    factor = 140 / max(view[2:])
    lines = []
    arcs = []
    signature = []
    boxes = {}
    kinds = defaultdict(set)
    has_labels = False
    for e in root.iter():
        tag = e.tag.rsplit("}", 1)[-1]
        if tag in ("g", "svg"):
            if "transform" in e.attrib:
                raise ValueError("Unresolved group transform")
            continue
        if tag not in ("path", "circle", "ellipse"):
            raise ValueError("Unexpected primitive: " + tag)
        attr = e.attrib
        if tag == "path":
            if attr.get("transform"):
                raise ValueError("Unexpected path transform")
            d = attr["d"]
            signature.append("path:" + d)
            v = tuple(map(float, NUM.findall(d)))
            if "L" in d and len(v) == 4:
                p = (v[0] * factor, v[1] * factor)
                q = (v[2] * factor, v[3] * factor)
                box = limits((p, q))
                lines.append(Line(p, q))
            elif "A" in d and len(v) == 9:
                p = (v[0] * factor, v[1] * factor)
                q = (v[7] * factor, v[8] * factor)
                a = arc_geometry(p, q, v[2] * factor, v[3] * factor, v[4], v[5], v[6])
                box = a.bounds if a else limits((p, q))
                if a:
                    arcs.append(a)
            else:
                raise ValueError("Unrecognised source path command")
        else:
            cx, cy = float(attr["cx"]), float(attr["cy"])
            rx = float(attr["r"] if tag == "circle" else attr["rx"])
            ry = float(attr["r"] if tag == "circle" else attr["ry"])
            rotation = attr.get("transform", "")
            signature.append(
                "|".join((tag, str(cx), str(cy), str(rx), str(ry), rotation))
            )
            angle = 0.0
            if rotation:
                if not rotation.startswith("rotate("):
                    raise ValueError("Unexpected ellipse transform")
                vals = list(map(float, NUM.findall(rotation)))
                angle = math.radians(vals[0])
                ox, oy = vals[1:] if len(vals) == 3 else (0, 0)
                dx, dy = cx - ox, cy - oy
                cx = ox + math.cos(angle) * dx - math.sin(angle) * dy
                cy = oy + math.sin(angle) * dx + math.cos(angle) * dy
            ex = math.hypot(rx * math.cos(angle), ry * math.sin(angle))
            ey = math.hypot(rx * math.sin(angle), ry * math.cos(angle))
            box = (
                (cx - ex) * factor,
                (cy - ey) * factor,
                (cx + ex) * factor,
                (cy + ey) * factor,
            )
        # Labels enter a separate evaluation-only product. Candidate generation takes only numerical line and arc data.
        if "semanticId" in attr:
            has_labels = True
            kind = int(attr["semanticId"])
            instance = int(attr.get("instanceId", "-1"))
            if instance >= 0:
                kinds[instance].add(kind)
                boxes[instance] = (
                    union(boxes[instance], box) if instance in boxes else box
                )
    targets = []
    for key, labels in kinds.items():
        if len(labels) > 1 and any(1 <= v <= 6 for v in labels):
            raise ValueError("Conflicting instance")
        kind = next(iter(labels))
        if 1 <= kind <= 6:
            targets.append(Target(kind - 1, boxes[key]))
    signature.sort()
    digest = hashlib.sha256((str(view) + "\n" + "\n".join(signature)).encode()).digest()
    return Geometry(lines, arcs, digest), targets, has_labels


def endpoints_near(p, grid, span):
    for x in range(math.floor((p[0] - span) / 4), math.floor((p[0] + span) / 4) + 1):
        for y in range(
            math.floor((p[1] - span) / 4), math.floor((p[1] + span) / 4) + 1
        ):
            yield from grid.get((x, y), ())


def propose(lines, arcs):
    grid = defaultdict(list)
    for line in lines:
        for p, q in [(line.p, line.q), (line.q, line.p)]:
            grid[(math.floor(p[0] / 4), math.floor(p[1] / 4))].append((p, q))
    accepted = []
    seen = set()
    candidates = []
    ends = defaultdict(list)
    for arc in arcs:
        if not (
            0.8 <= arc.radius <= 22 and arc.ratio >= 0.80 and 48 <= arc.sweep <= 132
        ):
            continue
        # Equivalent overlapping arc geometry can appear several times in one symbol.
        key = (
            tuple(
                sorted(
                    (
                        tuple(round(x, 2) for x in arc.p),
                        tuple(round(x, 2) for x in arc.q),
                    )
                )
            ),
            tuple(round(x, 2) for x in arc.centre),
        )
        if key in seen:
            continue
        seen.add(key)
        r = arc.radius
        fit = 1.0
        support = 0
        for p, q in endpoints_near(arc.centre, grid, 0.45 * r):
            err = (
                max(
                    math.dist(p, arc.centre),
                    min(math.dist(q, arc.p), math.dist(q, arc.q)),
                )
                / r
            )
            fit = min(fit, err)
            if err <= 0.12:
                support += 1
        box = union(arc.bounds, (*arc.centre, *arc.centre))
        # Fixed bins give the supervised histogram model explanatory features.
        features = (
            min(15, int(r / 1.25)),
            min(10, int(abs(90 - arc.sweep) / 4)),
            min(10, int(fit / 0.07)),
            min(4, support),
            min(4, int((1 - arc.ratio) / 0.04)),
            0,
        )
        pos = len(accepted)
        accepted.append((arc, fit, support, box))
        candidates.append(Candidate(0, box, features, (pos,)))
        matches = set()
        for endpoint in (arc.p, arc.q):
            for other, previous_end in endpoints_near(endpoint, ends, 0.25 * r):
                if other in matches:
                    continue
                oa, ofit, osupport, obox = accepted[other]
                ratio = min(r, oa.radius) / max(r, oa.radius)
                if ratio < 0.72:
                    continue
                joint = math.dist(endpoint, previous_end) / r
                separation = math.dist(arc.centre, oa.centre) / (r + oa.radius)
                if joint > 0.24 or not 0.8 <= separation <= 1.18:
                    continue
                matches.add(other)
                bins = (
                    min(15, int((r + oa.radius) / 2.5)),
                    min(10, int(max(abs(90 - arc.sweep), abs(90 - oa.sweep)) / 4)),
                    min(10, int(max(fit, ofit) / 0.07)),
                    min(4, min(support, osupport)),
                    min(4, int((1 - ratio) / 0.055)),
                    min(4, int(joint / 0.05)),
                )
                candidates.append(Candidate(1, union(box, obox), bins, (other, pos)))
        for p in (arc.p, arc.q):
            ends[(math.floor(p[0] / 4), math.floor(p[1] / 4))].append((pos, p))
    return candidates
