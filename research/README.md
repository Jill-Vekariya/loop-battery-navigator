# Experimental 30-cycle capacity forecast

This is a research benchmark for cell-level capacity. It is disconnected from the Navigator, safety gates, buying decisions and recycler approvals.

## Dataset provenance

| Dataset | Decision | Source and terms |
| --- | --- | --- |
| XJTU Lishen NMC523 | Train, choose, calibrate and test on separate cells within protocol batches. | Original XJTU Zenodo release 10963339, CC BY 4.0. Capacity traces use Lemonergy's CC BY 4.0 cycle-level conversion. [Original data and authors](https://zenodo.org/records/10963339) · [Derived data and transformation](https://lemonergy.com/data/ageing/xjtu-2024/) |
| Tongji/KIT NCA | Out-of-distribution transfer diagnostic. No training or tuning. | Jiangong Zhu et al., Zenodo 6405084, CC BY 4.0. Used Lemonergy's derived NCA per-cycle discharge data. [Original dataset and authors](https://zenodo.org/records/6405084) · [Derived data and transformation](https://lemonergy.com/data/ageing/tongji-2022-nca/) |
| NASA PCoE | Candidate for a future lab comparison. | The catalog does not specify a license. No measurement records included here. [NASA catalog](https://data.nasa.gov/dataset/li-ion-battery-aging-datasets) |
| CALCE CS2 | Candidate for LiCoO₂ coverage. | CALCE states citation expectations. Establish reuse terms for a commercial dataset. [CALCE files](https://calce.umd.edu/battery-data) · [Citation conditions](https://web.calce.umd.edu/batteries/data/) |
| Battery Archive | Candidate standardization source. | Check permission and attribution per underlying experiment before use. [Battery Archive](https://www.batteryarchive.org/) |
| Argonne EverBatt | Reference for recycling cost and environmental boundaries. | Model and documentation under their published software terms. [EverBatt](https://www.anl.gov/amd/everbatt) |

The codebase contains the aggregate evaluation and split IDs, without copies of the two measurement CSVs. Source credits above apply to the research results. Loop filters to positive finite discharge capacities, forms lag features and computes metrics. [CC BY 4.0 terms](https://creativecommons.org/licenses/by/4.0/)

## Reproduce

~~~sh
python -m pip install -r research/requirements.txt
curl -fLS https://lemonergy.com/data/ageing/xjtu-2024/cycles.csv -o /tmp/loop-xjtu.csv
curl -fLS https://lemonergy.com/data/ageing/tongji-2022-nca/cycles.csv -o /tmp/loop-nca.csv
python research/benchmark.py /tmp/loop-xjtu.csv /tmp/loop-nca.csv --output /tmp/loop-results.json
~~~

Check both input hashes against source_sha256 in [benchmark-results.json](benchmark-results.json). The input versions determine reproducibility. Invalid observations are excluded and counted. Duplicate cycle keys halt the run. Each held-out cell contributes one matched 30-cycle target. A missing target removes that cell from the reported denominator. XJTU feature history is limited to the last 14 cycles up to the index, with matched recorded protocol labels. The deterministic cell split is stratified by batch. Linear and ML models use origin cycle, most recent capacity, mean capacity and local slope. Selection uses only validation MAE. The selected model's absolute calibration residuals determine an empirical split-conformal interval. Protocol batches with no usable matched targets are shown in the report.

## Model card and measured results

Model capacity-forecast-0.1 models a change in Ah over 30 cycles. Gradient boosting had the lowest validation MAE among persistence, local linear extrapolation, three Ridge strengths, random forest and boosting. The held-out XJTU evaluation had eight usable cells across four batches. MAE was 0.0182 Ah and RMSE 0.0275 Ah. Persistence MAE was 0.2409 Ah. The nominal 80% interval used eight separate calibration cells and a half-width of 0.0626 Ah. It covered eight of eight test targets. This coverage estimate is imprecise. The local linear baseline is sensitive to capacity reversals and protocol transients. The study was exploratory and is not a preregistered independent replication.

The external NCA dataset was excluded throughout model development. The forced transfer experiment included 56 cells and had MAE of 0.0268 Ah with a positive mean error of the same magnitude. It illustrates transfer bias. The intended scope excludes NCA data, field packs, calendar-age extrapolation, safety status and RUL. Matching chemistry alone is insufficient for transfer to a retired battery. No trained model service or operational output is enabled. Next validation requires larger independent protocol and battery-family holdouts, protocol metadata, and approved site reference tests.
