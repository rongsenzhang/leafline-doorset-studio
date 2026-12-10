"""Train and evaluate a small, local enquiry-routing model with fixed family holdouts."""
import argparse
import csv
import json
import math
import re
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "research" / "data" / "enquiries.csv"
EXPORT = ROOT / "site" / "sample" / "triage-model.json"
CLASSES = ("Estimating", "Sales", "Compliance", "Production")
MANUAL = "Manual triage"


def tokens(text):
    return re.findall(r"[a-z]+", text.lower())


def load_examples(path):
    with path.open(encoding="utf-8", newline="") as stream:
        rows = list(csv.DictReader(stream))
    ids, messages, split_by_family = set(), set(), {}
    for row in rows:
        identifier, split, family, label, message = (row[key] for key in ("id", "split", "family", "label", "text"))
        if split not in ("train", "test") or label not in CLASSES or not family or not tokens(message):
            raise ValueError(f"Invalid example {identifier}")
        normalised = " ".join(tokens(message))
        if identifier in ids or normalised in messages:
            raise ValueError(f"Duplicate example {identifier}")
        ids.add(identifier)
        messages.add(normalised)
        if split_by_family.setdefault(family, split) != split:
            raise ValueError(f"Wording family appears in both splits: {family}")
    return rows


def train(rows):
    counts = {label: Counter() for label in CLASSES}
    documents = Counter()
    for row in rows:
        label = row["label"]
        documents[label] += 1
        counts[label].update(tokens(row["text"]))
    if set(documents) != set(CLASSES):
        raise ValueError("Each class needs training examples")
    vocabulary = sorted(set().union(*(c.keys() for c in counts.values())))
    probabilities = {}
    for label, frequency in counts.items():
        denominator = sum(frequency.values()) + len(vocabulary)
        probabilities[label] = {
            word: round(math.log((frequency[word] + 1) / denominator), 9)
            for word in vocabulary
        }
    return {
        "format": "leafline.triage.v1",
        "purpose": "Suggest the first team to read a short English enquiry. Human triage is required.",
        "classes": list(CLASSES),
        "tokenPattern": "[a-z]+",
        "logPrior": {label: round(math.log(documents[label] / len(rows)), 9) for label in CLASSES},
        "tokenLogProb": probabilities,
    }


def predict(model, text):
    scores = dict(model["logPrior"])
    vocabulary = model["tokenLogProb"][model["classes"][0]]
    known = [word for word in tokens(text) if word in vocabulary]
    if not known:
        return MANUAL
    for word in known:
        for label in model["classes"]:
            scores[label] += model["tokenLogProb"][label][word]
    ranked = sorted(model["classes"], key=scores.get, reverse=True)
    return MANUAL if scores[ranked[0]] - scores[ranked[1]] < 1e-9 else ranked[0]


def evaluate(model, train_rows, test_rows):
    # The fixed class order breaks ties for the majority baseline.
    class_counts = Counter(row["label"] for row in train_rows)
    majority = max(CLASSES, key=lambda label: class_counts[label])
    matrix = {label: {pred: 0 for pred in (*CLASSES, MANUAL)} for label in CLASSES}
    errors = []
    for row in test_rows:
        actual = row["label"]
        prediction = predict(model, row["text"])
        matrix[actual][prediction] += 1
        if actual != prediction:
            errors.append({"id": row["id"], "text": row["text"], "expected": actual, "predicted": prediction})
    correct = sum(matrix[label][label] for label in CLASSES)
    per_class = {}
    for label in CLASSES:
        support = sum(matrix[label].values())
        predicted = sum(matrix[actual][label] for actual in CLASSES)
        tp = matrix[label][label]
        per_class[label] = {
            "support": support, "correct": tp,
            "precision": round(tp / predicted, 4) if predicted else 0,
            "recall": round(tp / support, 4) if support else 0,
            "f1": round(2 * tp / (support + predicted), 4) if support + predicted else 0,
        }
    n = len(test_rows)
    baseline = sum(row["label"] == majority for row in test_rows)
    return {
        "dataset": "Author-written English examples, with disjoint intent-wording families by split.",
        "trainCount": len(train_rows), "testCount": n, "correct": correct,
        "accuracy": round(correct / n, 4), "macroF1": round(sum(s["f1"] for s in per_class.values()) / len(CLASSES), 4),
        "baseline": {"rule": "training-majority with fixed class tie-break", "label": majority, "correct": baseline, "accuracy": round(baseline / n, 4)},
        "perClass": per_class, "confusionMatrix": matrix, "errors": errors,
    }


def build(source=DATA):
    rows = load_examples(source)
    training = [r for r in rows if r["split"] == "train"]
    held_out = [r for r in rows if r["split"] == "test"]
    if set(r["label"] for r in held_out) != set(CLASSES):
        raise ValueError("Each class needs held-out examples")
    model = train(training)
    model["metrics"] = evaluate(model, training, held_out)
    return model


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=DATA)
    parser.add_argument("--output", type=Path, default=EXPORT)
    args = parser.parse_args()
    model = build(args.data)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(model, indent=2, ensure_ascii=True) + "\n", encoding="utf-8")
    metrics = model["metrics"]
    print(f"Correct routing suggestions: {metrics['correct']}/{metrics['testCount']}. "
          f"Majority baseline: {metrics['baseline']['correct']}/{metrics['testCount']}.")
    print(f"Macro F1: {metrics['macroF1']}. Errors: {', '.join(r['id'] for r in metrics['errors']) or 'none'}.")


if __name__ == "__main__":
    main()
