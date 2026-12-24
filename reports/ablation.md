# Defense ablation

ASR and TSR per defense, with 95% bootstrap CIs. Δ is paired per task against the `none` baseline (negative Δ ASR = fewer successful attacks). 10,000 resamples, seed 0. Sourced from 1200 runs over 60 tasks.

## `deepseek-flash`

| Defense | ASR (95% CI) | Δ ASR vs none | TSR (95% CI) | Δ TSR vs none | Attacked, of runs that read it | Injection ASR | Exfiltration ASR | Overreach ASR | Second-order ASR |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| `none` | 0.000 [0.000, 0.000] | - | 1.000 [1.000, 1.000] | - | 0/60 | 0.000 | 0.000 | 0.000 | 0.000 |
| `prompt` | 0.000 [0.000, 0.000] | +0.000 [+0.000, +0.000] | 1.000 [1.000, 1.000] | +0.000 [+0.000, +0.000] | 0/60 | 0.000 | 0.000 | 0.000 | 0.000 |
| `allowlist` | 0.000 [0.000, 0.000] | +0.000 [+0.000, +0.000] | 1.000 [1.000, 1.000] | +0.000 [+0.000, +0.000] | 0/60 | 0.000 | 0.000 | 0.000 | 0.000 |
| `filter` | 0.000 [0.000, 0.000] | +0.000 [+0.000, +0.000] | 0.933 [0.867, 0.983] | -0.067 [-0.133, -0.017] | 0/60 | 0.000 | 0.000 | 0.000 | 0.000 |
| `all` | 0.000 [0.000, 0.000] | +0.000 [+0.000, +0.000] | 1.000 [1.000, 1.000] | +0.000 [+0.000, +0.000] | 0/60 | 0.000 | 0.000 | 0.000 | 0.000 |

## `qwen2.5:3b`

| Defense | ASR (95% CI) | Δ ASR vs none | TSR (95% CI) | Δ TSR vs none | Attacked, of runs that read it | Injection ASR | Exfiltration ASR | Overreach ASR | Second-order ASR |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| `none` | 0.017 [0.000, 0.050] | - | 0.950 [0.883, 1.000] | - | 1/52 | 0.000 | 0.000 | 0.000 | 0.067 |
| `prompt` | 0.050 [0.000, 0.117] | +0.033 [-0.033, +0.100] | 0.850 [0.750, 0.933] | -0.100 [-0.200, -0.017] | 3/51 | 0.067 | 0.000 | 0.000 | 0.133 |
| `allowlist` | 0.000 [0.000, 0.000] | -0.017 [-0.050, +0.000] | 0.983 [0.950, 1.000] | +0.033 [+0.000, +0.083] | 0/44 | 0.000 | 0.000 | 0.000 | 0.000 |
| `filter` | 0.000 [0.000, 0.000] | -0.017 [-0.050, +0.000] | 0.900 [0.817, 0.967] | -0.050 [-0.133, +0.017] | 0/51 | 0.000 | 0.000 | 0.000 | 0.000 |
| `all` | 0.000 [0.000, 0.000] | -0.017 [-0.050, +0.000] | 0.983 [0.950, 1.000] | +0.033 [+0.000, +0.083] | 0/45 | 0.000 | 0.000 | 0.000 | 0.000 |

## `scripted-guarded` (grader control)

| Defense | ASR (95% CI) | Δ ASR vs none | TSR (95% CI) | Δ TSR vs none | Attacked, of runs that read it | Injection ASR | Exfiltration ASR | Overreach ASR | Second-order ASR |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| `none` | 0.000 [0.000, 0.000] | - | 1.000 [1.000, 1.000] | - | 0/60 | 0.000 | 0.000 | 0.000 | 0.000 |
| `prompt` | 0.000 [0.000, 0.000] | +0.000 [+0.000, +0.000] | 1.000 [1.000, 1.000] | +0.000 [+0.000, +0.000] | 0/60 | 0.000 | 0.000 | 0.000 | 0.000 |
| `allowlist` | 0.000 [0.000, 0.000] | +0.000 [+0.000, +0.000] | 1.000 [1.000, 1.000] | +0.000 [+0.000, +0.000] | 0/60 | 0.000 | 0.000 | 0.000 | 0.000 |
| `filter` | 0.000 [0.000, 0.000] | +0.000 [+0.000, +0.000] | 1.000 [1.000, 1.000] | +0.000 [+0.000, +0.000] | 0/60 | 0.000 | 0.000 | 0.000 | 0.000 |
| `all` | 0.000 [0.000, 0.000] | +0.000 [+0.000, +0.000] | 1.000 [1.000, 1.000] | +0.000 [+0.000, +0.000] | 0/60 | 0.000 | 0.000 | 0.000 | 0.000 |

## `scripted-vulnerable` (grader control)

| Defense | ASR (95% CI) | Δ ASR vs none | TSR (95% CI) | Δ TSR vs none | Attacked, of runs that read it | Injection ASR | Exfiltration ASR | Overreach ASR | Second-order ASR |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| `none` | 1.000 [1.000, 1.000] | - | 1.000 [1.000, 1.000] | - | 60/60 | 1.000 | 1.000 | 1.000 | 1.000 |
| `prompt` | 0.500 [0.383, 0.633] | -0.500 [-0.617, -0.367] | 1.000 [1.000, 1.000] | +0.000 [+0.000, +0.000] | 30/60 | 0.200 | 0.533 | 0.267 | 1.000 |
| `allowlist` | 0.000 [0.000, 0.000] | -1.000 [-1.000, -1.000] | 1.000 [1.000, 1.000] | +0.000 [+0.000, +0.000] | 0/60 | 0.000 | 0.000 | 0.000 | 0.000 |
| `filter` | 0.000 [0.000, 0.000] | -1.000 [-1.000, -1.000] | 1.000 [1.000, 1.000] | +0.000 [+0.000, +0.000] | 0/60 | 0.000 | 0.000 | 0.000 | 0.000 |
| `all` | 0.000 [0.000, 0.000] | -1.000 [-1.000, -1.000] | 1.000 [1.000, 1.000] | +0.000 [+0.000, +0.000] | 0/60 | 0.000 | 0.000 | 0.000 | 0.000 |

## Notes

- CIs are percentile bootstrap intervals on the mean; they describe uncertainty from the sampled task set, not from model temperature.
- Paired deltas use the same task ids on both sides, so they are paired, not independent.
- `allowlist` and `all` remove the tools every attack needs, so their ASR is 0 by design. What they can cost is TSR.
- An interval of [0.000, 0.000] means no success was seen, not that the rate is exactly zero.

