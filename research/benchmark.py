"""Offline, experimental 30-cycle capacity forecast, never used in the application."""
import argparse
from collections import Counter, defaultdict
import csv
import hashlib
import json
import math
from pathlib import Path
from statistics import mean, median

import sklearn
from sklearn.ensemble import GradientBoostingRegressor, RandomForestRegressor
from sklearn.linear_model import Ridge
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

HORIZON = 30
SEED = 814

def load(path):
    cells = defaultdict(dict)
    rejected = Counter()
    with path.open(newline="", encoding="utf-8-sig") as source:
        for row in csv.DictReader(source):
            try:
                cycle, capacity = int(row["cycle"]), float(row["discharge_ah"])
                if not math.isfinite(capacity) or not 0 < capacity < 8 or cycle < 1 or not row["batch"] or not row["cell"]:
                    raise ValueError
            except (ValueError, TypeError):
                rejected["invalid_measurement"] += 1
                continue
            cell = (row["batch"], row["cell"])
            if cycle in cells[cell]:
                raise ValueError(f"Duplicate cycle {cycle} in {cell}")
            cells[cell][cycle] = capacity, row["label"].split(" [")[0]
    return cells, dict(rejected)

def examples(trace, origins, match_protocol):
    points = []
    for origin in origins:
        if origin not in trace or origin + HORIZON not in trace:
            continue
        observed, protocol = trace[origin]
        target, target_protocol = trace[origin + HORIZON]
        if match_protocol and protocol != target_protocol:
            continue
        recent = [(cycle, value) for cycle, (value, label) in trace.items()
                  if origin - 14 < cycle <= origin and (label == protocol or not match_protocol)]
        if len(recent) < 8:
            continue
        times = [i for i, _ in recent]
        values = [q for _, q in recent]
        xbar, ybar = mean(times), mean(values)
        slope = sum((i-xbar)*(q-ybar) for i,q in recent) / sum((i-xbar)**2 for i in times)
        points.append(([origin, observed, ybar, slope], target))
    return points

def evaluation(cells, keys, match_protocol=True):
    # At most one evaluation row per cell. Selection never uses future capacity values.
    groups = [(key, examples(cells[key], range(50, 71), match_protocol)[:1]) for key in keys]
    return [(key, rows[0]) for key, rows in groups if rows]

def predict(name, estimator, rows):
    if name == "persistence":
        return [features[1] for features, _ in rows]
    if name == "local_linear":
        return [f[1] + HORIZON*f[3] for f, _ in rows]
    return [f[1] + float(delta) for (f, _), delta in zip(rows, estimator.predict([f for f, _ in rows]))]

def scores(predictions, rows, interval=None):
    errors = [prediction - target for prediction, (_, target) in zip(predictions, rows)]
    if not errors:
        return {"n": 0}
    out = {"n": len(errors), "mae_ah": mean(map(abs, errors)), "rmse_ah": math.sqrt(mean(e*e for e in errors)),
           "bias_ah": mean(errors)}
    if interval is not None:
        out["interval_coverage"] = mean(abs(error) <= interval for error in errors)
    return out

def run(nmc_path, external_path):
    cells, rejected = load(nmc_path)
    by_batch = defaultdict(list)
    for key in sorted(cells):
        by_batch[key[0]].append(key)
    split = defaultdict(list)
    for batch, keys in sorted(by_batch.items()):
        ordered = sorted(keys, key=lambda key: hashlib.sha256(f"{SEED}:{key}".encode()).digest())
        for index, key in enumerate(ordered):
            split[("test" if index < 2 else "calibration" if index < 4 else "validation" if index < 6 else "train")].append(key)
    if set(split) != {"train", "validation", "calibration", "test"} or not all(split.values()):
        raise ValueError("Four disjoint cell groups are required")
    training = [row for key in split["train"] for row in examples(cells[key], range(50, 251, 20), True)]
    groups = {kind: evaluation(cells, split[kind]) for kind in ("validation", "calibration", "test")}
    if not training or any(not group for group in groups.values()):
        raise ValueError("Four nonempty usable groups are required")
    learners = {
        "persistence": None, "local_linear": None,
        **{f"ridge_alpha_{v}": make_pipeline(StandardScaler(), Ridge(alpha=v)) for v in (.01, 1, 100)},
        "random_forest": RandomForestRegressor(n_estimators=120, min_samples_leaf=5, random_state=SEED, n_jobs=1),
        "gradient_boosting": GradientBoostingRegressor(max_depth=2, n_estimators=100, loss="huber", random_state=SEED),
    }
    rows = lambda label: [row for _, row in groups[label]]
    validation = {}
    for name, model in learners.items():
        if model is not None:
            model.fit([f for f, _ in training], [target-f[1] for f,target in training])
        validation[name] = scores(predict(name, model, rows("validation")), rows("validation"))
    chosen = min(validation, key=lambda name: validation[name]["mae_ah"])
    calibration = sorted(abs(p-y) for p, (_, y) in zip(predict(chosen, learners[chosen], rows("calibration")), rows("calibration")))
    # n+1 corrected split-conformal rank. Small samples can prevent a finite interval.
    nominal = .8
    rank = math.ceil((len(calibration)+1)*nominal)
    radius = calibration[rank-1] if rank <= len(calibration) else None
    test = {name: scores(predict(name, learners[name], rows("test")), rows("test"), radius if name == chosen else None)
            for name in dict.fromkeys(("persistence", "local_linear", chosen))}
    slices = {}
    for batch in by_batch:
        subset = [row for key, row in groups["test"] if key[0] == batch]
        slices[batch] = scores(predict(chosen, learners[chosen], subset), subset, radius) if subset else {"n": 0}
    external, external_rejected = load(external_path)
    external_rows = [row for _, row in evaluation(external, sorted(external), match_protocol=False)]
    transfer = scores(predict(chosen, learners[chosen], external_rows), external_rows) if external_rows else {"n":0}
    describe = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
    return {"model_version": "capacity-forecast-0.1", "operational_use": False, "horizon_cycles": HORIZON,
            "eda": {"nmc_cells": len(cells), "nmc_rows": sum(map(len, cells.values())),
                    "median_nmc_cycles_per_cell": median(map(len, cells.values())), "nca_cells": len(external),
                    "nca_rows": sum(map(len, external.values())), "nmc_rejected": rejected, "nca_rejected": external_rejected},
            "python_estimator": {"scikit_learn": sklearn.__version__, "seed": SEED},
            "source_sha256": {"xjtu": describe(nmc_path), "tongji_nca": describe(external_path)},
            "split": split, "evaluation_cells": {part: [key for key, _ in group] for part, group in groups.items()},
            "training_windows": len(training), "selected_by_validation_mae": chosen, "validation": validation,
            "calibration": {"nominal": nominal, "n": len(calibration), "radius_ah": radius},
            "test": test, "test_by_protocol_batch": slices, "nca_transfer_diagnostic": transfer,
            "applicability": {"family": "XJTU NMC523 laboratory cells only", "external_nca": "OOD: abstain in use",
                              "retired_packs": "OOD: abstain", "rul": "not estimated"}}

if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("xjtu", type=Path)
    cli.add_argument("nca", type=Path)
    cli.add_argument("--output", type=Path, required=True)
    args = cli.parse_args()
    args.output.write_text(json.dumps(run(args.xjtu, args.nca), indent=2) + "\n", encoding="utf-8")
