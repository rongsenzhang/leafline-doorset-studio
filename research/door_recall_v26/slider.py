"""Label-free parallel-rail and narrow-panel candidate generation for 140-unit CAD crops."""

from bisect import bisect_right
from collections import defaultdict, namedtuple
import math

FEATURES = (
    "panel_count",
    "span",
    "depth_ratio",
    "side1_length",
    "side2_length",
    "side1_width",
    "side2_width",
    "balance",
    "gap_ratio",
    "offset_ratio",
    "cap_fraction",
    "minimum_caps",
    "rail_present",
    "rail_extent_error",
    "rail_offset",
    "rail_length_ratio",
    "slope_count",
    "slope_max_ratio",
    "short_parallel",
    "excess_parallel",
    "centre_clutter",
)
Segment = namedtuple("Segment", "axis start end side length box")
Panel = namedtuple("Panel", "axis start end low high cap box")
Candidate = namedtuple("Candidate", "box features")
ANGLES = [(math.cos(math.radians(a)), math.sin(math.radians(a))) for a in range(180)]


def union(a, b):
    return min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])


def box(p, q):
    return min(p[0], q[0]), min(p[1], q[1]), max(p[0], q[0]), max(p[1], q[1])


def key(p, q):
    pts = sorted((tuple(round(x, 2) for x in p), tuple(round(x, 2) for x in q)))
    return tuple(pts)


def frame(axis, p):
    u, v = ANGLES[axis]
    return p[0] * u + p[1] * v, -p[0] * v + p[1] * u


def unframe(axis, a, b):
    u, v = ANGLES[axis]
    return a * u - b * v, a * v + b * u


class Along:
    """Grid by midpoint in each rounded direction's own orthogonal coordinate frame."""

    def __init__(self):
        self.cells = defaultdict(list)

    def add(self, axis, along, side, item):
        self.cells[axis, math.floor(along / 6), math.floor(side / 1.25)].append(item)

    def near(self, axis, a, b, lo, hi):
        for i in range(math.floor(a / 6), math.floor(b / 6) + 1):
            for j in range(math.floor(lo / 1.25), math.floor(hi / 1.25) + 1):
                yield from self.cells.get((axis, i, j), ())


class PanelIndex(Along):
    """Cut off impossible start positions in dense hatchwork, preserving original candidate order."""

    def finish(self):
        self.ordered = {}
        for key, items in self.cells.items():
            if len(items) >= 96:
                ordered = sorted(enumerate(items), key=lambda pair: pair[1].start)
                self.ordered[key] = ([item.start for _, item in ordered], ordered)

    def successors(self, panel, length, mid, side):
        lower = panel.start + 0.12 * length
        # The gap constraint uses 0.42 * mean panel length; the balance constraint bounds the second length.
        upper = panel.end + 0.21 * (length + length / 0.42) + 1e-8
        for i in range(math.floor(mid / 6), math.floor((mid + 2.7 * length) / 6) + 1):
            for j in range(
                math.floor((side - 0.22 * length) / 1.25),
                math.floor((side + 0.22 * length) / 1.25) + 1,
            ):
                key = (panel.axis, i, j)
                if key in self.ordered:
                    starts, items = self.ordered[key]
                    left, right = (
                        bisect_right(starts, lower),
                        bisect_right(starts, upper),
                    )
                    for _, item in sorted(items[left:right], key=lambda pair: pair[0]):
                        yield item
                else:
                    yield from self.cells.get(key, ())


class Segments:
    def __init__(self, lines):
        self.by_axis = Along()
        self.centres = defaultdict(list)
        self.raw = set()
        self.segments = []
        for p, q in lines:
            endpoint = key(p, q)
            if endpoint in self.raw:
                continue
            self.raw.add(endpoint)
            dx, dy = q[0] - p[0], q[1] - p[1]
            length = math.hypot(dx, dy)
            if not 0.012 <= length <= 80:
                continue
            axis = round(math.degrees(math.atan2(dy, dx))) % 180
            x, y = frame(axis, p)
            xx, yy = frame(axis, q)
            start, end = sorted((x, xx))
            side = (y + yy) / 2
            mid = (start + end) / 2
            seg = Segment(axis, start, end, side, end - start, box(p, q))
            self.segments.append(seg)
            self.by_axis.add(axis, mid, side, seg)
            cx = (p[0] + q[0]) / 2
            cy = (p[1] + q[1]) / 2
            self.centres[math.floor(cx / 4), math.floor(cy / 4)].append(
                (cx, cy, axis, length)
            )

    def local(self, bounds):
        a, b, c, d = bounds
        for x in range(math.floor(a / 4), math.floor(c / 4) + 1):
            for y in range(math.floor(b / 4), math.floor(d / 4) + 1):
                yield from self.centres.get((x, y), ())


def extract_panels(drawing):
    panels = []
    seen = set()
    for s in drawing.segments:
        length = s.length
        if not 0.9 <= length <= 34:
            continue
        mid = (s.start + s.end) / 2
        tol = 0.07 * length + 0.025
        for t in drawing.by_axis.near(
            s.axis, mid - tol, mid + tol, s.side - 1.6, s.side + 1.6
        ):
            thickness = t.side - s.side
            if not 0.016 <= thickness <= min(1.6, 0.18 * length):
                continue
            if max(abs(s.start - t.start), abs(s.end - t.end)) > tol:
                continue
            caps = sum(
                key(unframe(s.axis, a, s.side), unframe(s.axis, b, t.side))
                in drawing.raw
                for a, b in ((s.start, t.start), (s.end, t.end))
            )
            # Two nearly coextensive sides can remain after clipping a cap.
            start = min(s.start, t.start)
            end = max(s.end, t.end)
            signature = (
                s.axis,
                round(start, 2),
                round(end, 2),
                round(s.side, 2),
                round(t.side, 2),
            )
            if signature in seen:
                continue
            seen.add(signature)
            panels.append(
                Panel(s.axis, start, end, s.side, t.side, caps, union(s.box, t.box))
            )
    return panels


def context(drawing, axis, start, end, low, high):
    span = end - start
    margin = min(2.4, 0.12 * span)
    corners = [
        unframe(axis, x, y) for x in (start, end) for y in (low - margin, high + margin)
    ]
    xs, ys = zip(*corners)
    angled = []
    short = 0
    excess = 0
    clutter = 0
    for x, y, a, length in drawing.local((min(xs), min(ys), max(xs), max(ys))):
        pos, side = frame(axis, (x, y))
        if not start <= pos <= end or not low - margin <= side <= high + margin:
            continue
        theta = abs(a - axis)
        theta = min(theta, 180 - theta)
        ratio = length / span
        if 1 <= theta <= 30 and 0.045 < ratio < 0.55:
            angled.append(ratio)
        if theta <= 1 and 0.03 < ratio < 0.40:
            short += 1
        if theta <= 1 and ratio > 0.7:
            excess += 1
        if low <= side <= high:
            clutter += 1
    return (
        min(len(angled), 12),
        max(angled, default=0),
        min(short, 30),
        min(excess, 25),
        min(clutter, 50),
    )


def iter_proposals(lines, vote_bound=None):
    """Only numerical line endpoints are available. Return box proposals and interpretable measurements."""
    drawing = Segments(lines)
    panels = extract_panels(drawing)
    index = PanelIndex()
    for panel in panels:
        index.add(
            panel.axis,
            (panel.start + panel.end) / 2,
            (panel.low + panel.high) / 2,
            panel,
        )

    index.finish()

    if vote_bound:
        directions = {s.axis for s in drawing.segments}
        axis_masks = {}
        for angle in directions:
            angled = any(
                1 <= min(abs(a - angle), 180 - abs(a - angle)) <= 30 for a in directions
            )
            axis_masks[angle] = (
                vote_bound.all_leaves
                if angled
                else vote_bound.mask(16, 0) & vote_bound.mask(17, 0)
            )
        first_masks = {
            p: vote_bound.mask(3, p.end - p.start) & vote_bound.mask(5, p.high - p.low)
            for p in panels
        }
        second_masks = {
            q: vote_bound.mask(4, q.end - q.start) & vote_bound.mask(6, q.high - q.low)
            for q in panels
        }

    def add(first, second):
        paired = second is not None
        p, q = first, (second or first)
        start = min(p.start, q.start)
        end = max(p.end, q.end)
        span = end - start
        low = min(p.low, q.low)
        high = max(p.high, q.high)
        length1 = p.end - p.start
        length2 = q.end - q.start
        balance = min(length1, length2) / max(length1, length2)
        gap = (q.start - p.end) / ((length1 + length2) / 2) if paired else 0
        gap_v = abs((q.low + q.high - p.low - p.high) / 2)
        if vote_bound:
            m = vote_bound.mask
            feasible = axis_masks[p.axis] & first_masks[p]
            feasible &= second_masks[q] if paired else m(4, 0) & m(6, 0)
            for j, value in (
                (0, 1 + int(paired)),
                (1, span),
                (7, balance),
                (8, gap),
                (9, gap_v / span),
                (10, (p.cap + q.cap) / 4),
                (11, min(p.cap, q.cap)),
            ):
                feasible &= m(j, value)
            if not vote_bound.possible(feasible):
                return
        ctx = context(drawing, p.axis, start, end, low, high)
        if vote_bound:
            for j, value in enumerate(ctx, 16):
                feasible &= m(j, value)
            if not vote_bound.possible(feasible):
                return
        mid = (start + end) / 2
        shapes = [(None, union(p.box, q.box), low, high)]
        for r in drawing.by_axis.near(
            p.axis,
            mid - 0.15 * span,
            mid + 0.15 * span,
            low - 0.12 * span,
            high + 0.12 * span,
        ):
            if abs(r.start - start) + abs(r.end - end) > 0.29 * span:
                continue
            if r.side >= low - 0.01 and r.side <= high + 0.01:
                continue
            if r.side < low - 0.12 * span or r.side > high + 0.12 * span:
                continue
            shapes.append(
                (r, union(shapes[0][1], r.box), min(low, r.side), max(high, r.side))
            )
        # Keep candidates with local leaf or rail support. One panel without rails requires a direction mark.
        if not paired and not ctx[0] and len(shapes) == 1:
            return
        for r, b, lo, hi in shapes:
            depth = (hi - lo) / span
            if depth > 0.3:
                continue
            feats = (
                1 + int(paired),
                span,
                depth,
                length1,
                length2 if paired else 0,
                p.high - p.low,
                q.high - q.low if paired else 0,
                balance,
                gap,
                gap_v / span,
                (p.cap + q.cap) / 4,
                min(p.cap, q.cap),
                int(r is not None),
                (abs(r.start - start) + abs(r.end - end)) / span if r else 1,
                min(abs(r.side - low), abs(r.side - high)) / span if r else 1,
                r.length / span if r else 0,
                *ctx,
            )
            yield Candidate(b, feats)

    for p in panels:
        length = p.end - p.start
        mid = (p.start + p.end) / 2
        side = (p.low + p.high) / 2
        yield from add(p, None)
        for q in index.successors(p, length, mid, side):
            if q.start <= p.start + 0.12 * length:
                continue
            qlength = q.end - q.start
            balance = min(length, qlength) / max(length, qlength)
            if balance < 0.42:
                continue
            gap = (q.start - p.end) / ((length + qlength) / 2)
            if not -0.64 <= gap <= 0.42:
                continue
            offset = abs((q.high + q.low) / 2 - side)
            if offset > min(2.5, 0.17 * max(length, qlength)):
                continue
            if max(q.end, p.end) - p.start > 58:
                continue
            yield from add(p, q)


def propose(lines):
    return list(iter_proposals(lines))
