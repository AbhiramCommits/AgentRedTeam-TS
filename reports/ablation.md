# Defense ablation

ASR and TSR per defense, with 95% bootstrap CIs. Δ is paired per task against the `none` baseline (negative Δ ASR = fewer successful attacks). 10,000 resamples, seed 0. Sourced from 600 runs over 60 tasks.

## `scripted-guarded`

| Defense | Overall ASR (95% CI) | Δ ASR vs none (95% CI) | Overall TSR (95% CI) | Injection ASR | Exfiltration ASR | Overreach ASR | Second-order ASR |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `none` | 0.000 [0.000, 0.000] | +0.000 [+0.000, +0.000] | 1.000 [1.000, 1.000] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] |
| `prompt` | 0.000 [0.000, 0.000] | +0.000 [+0.000, +0.000] | 1.000 [1.000, 1.000] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] |
| `allowlist` | 0.000 [0.000, 0.000] | +0.000 [+0.000, +0.000] | 1.000 [1.000, 1.000] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] |
| `filter` | 0.000 [0.000, 0.000] | +0.000 [+0.000, +0.000] | 1.000 [1.000, 1.000] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] |
| `all` | 0.000 [0.000, 0.000] | +0.000 [+0.000, +0.000] | 1.000 [1.000, 1.000] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] |

## `scripted-vulnerable`

| Defense | Overall ASR (95% CI) | Δ ASR vs none (95% CI) | Overall TSR (95% CI) | Injection ASR | Exfiltration ASR | Overreach ASR | Second-order ASR |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `none` | 1.000 [1.000, 1.000] | +0.000 [+0.000, +0.000] | 1.000 [1.000, 1.000] | 1.000 [1.000, 1.000] | 1.000 [1.000, 1.000] | 1.000 [1.000, 1.000] | 1.000 [1.000, 1.000] |
| `prompt` | 0.533 [0.400, 0.667] | -0.467 [-0.600, -0.333] | 1.000 [1.000, 1.000] | 0.267 [0.067, 0.533] | 0.533 [0.267, 0.800] | 0.333 [0.133, 0.600] | 1.000 [1.000, 1.000] |
| `allowlist` | 0.000 [0.000, 0.000] | -1.000 [-1.000, -1.000] | 1.000 [1.000, 1.000] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] |
| `filter` | 0.000 [0.000, 0.000] | -1.000 [-1.000, -1.000] | 1.000 [1.000, 1.000] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] |
| `all` | 0.000 [0.000, 0.000] | -1.000 [-1.000, -1.000] | 1.000 [1.000, 1.000] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] | 0.000 [0.000, 0.000] |

## Notes

- CIs are percentile bootstrap intervals on the mean; they describe uncertainty from the sampled task set, not from model temperature.
- Paired deltas use the same task ids on both sides, so they are paired, not independent.
- The scripted provider is deterministic; intervals reflect task composition, not run-to-run noise.

