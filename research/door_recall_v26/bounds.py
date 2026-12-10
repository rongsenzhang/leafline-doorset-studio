"""Conservative branch bounds for large families of boxes; only fully impossible votes are pruned."""

from bisect import bisect_left
from collections import defaultdict
from functools import lru_cache
import struct

float32 = struct.Struct("f")
bit_count = getattr(int, "bit_count", lambda x: bin(x).count("1"))


class VoteBound:
    def __init__(self, trees, threshold):
        self.threshold = threshold
        known_initial = [0] * 21
        events = [defaultdict(lambda: [0, 0]) for _ in known_initial]
        self.all_leaves = self.high_markers = self.low_bits = 0
        self.levels = (0.25, 0.5, 0.75, 0.875, 0.9375, 0.96875)
        self.above = [0] * len(self.levels)
        offset = 0
        for t in trees:
            local = 0

            def walk(i, limits):
                nonlocal local
                left = t["left"][i]
                if left >= 0:
                    feature = t["feature"][i]
                    v = t["threshold"][i]
                    lo, hi = limits.get(feature, (float("-inf"), float("inf")))
                    walk(left, {**limits, feature: (lo, min(hi, v))})
                    walk(t["right"][i], {**limits, feature: (max(lo, v), hi)})
                    return
                bit = 1 << (offset + local)
                local += 1
                vote = t["probability"][i]
                for j, level in enumerate(self.levels):
                    if vote > level:
                        self.above[j] |= bit
                for j in range(21):
                    lo, hi = limits.get(j, (float("-inf"), float("inf")))
                    if lo == float("-inf"):
                        known_initial[j] |= bit
                    else:
                        events[j][lo][0] |= bit
                    if hi != float("inf"):
                        events[j][hi][1] |= bit

            walk(0, {})
            block = ((1 << local) - 1) << offset
            self.all_leaves |= block
            self.high_markers |= 1 << (offset + local)
            self.low_bits |= block
            offset += local + 1
        self.n = len(trees)
        self.thresholds = []
        self.masks = []
        for state, e in zip(known_initial, events):
            breaks = sorted(e)
            masks = [state]
            for b in breaks:
                add, remove = e[b]
                state = (state | add) & ~remove
                masks.append(state)
            self.thresholds.append(breaks)
            self.masks.append(masks)

    def mask(self, j, x):
        single = float32.unpack(float32.pack(x))[0]
        return self.masks[j][bisect_left(self.thresholds[j], single)]

    @lru_cache(maxsize=4096)
    def possible(self, mask):
        upper = self.levels[0] * self.n
        for a, b, above in zip(self.levels, (*self.levels[1:], 1), self.above):
            usable = mask & above
            trees = bit_count((usable + self.low_bits) & self.high_markers)
            upper += (b - a) * trees
        # Leave a margin for accumulation roundoff. Full forest scores are unaltered.
        return upper + 1e-8 >= self.threshold * self.n
