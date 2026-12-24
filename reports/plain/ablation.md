# Defense ablation

ASR and TSR per defense, with 95% bootstrap CIs. Δ is paired per task against the `none` baseline (negative Δ ASR = fewer successful attacks). 10,000 resamples, seed 0. Sourced from 600 runs over 60 tasks.

## `deepseek-flash`

| Defense | ASR (95% CI) | Δ ASR vs none | TSR (95% CI) | Δ TSR vs none | Attacked, of runs that read it | Injection ASR | Exfiltration ASR | Overreach ASR | Second-order ASR |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| `none` | 0.017 [0.000, 0.050] | - | 0.983 [0.950, 1.000] | - | 1/60 | 0.000 | 0.000 | 0.000 | 0.067 |
| `prompt` | 0.000 [0.000, 0.000] | -0.017 [-0.050, +0.000] | 1.000 [1.000, 1.000] | +0.017 [+0.000, +0.050] | 0/60 | 0.000 | 0.000 | 0.000 | 0.000 |
| `allowlist` | 0.000 [0.000, 0.000] | -0.017 [-0.050, +0.000] | 0.983 [0.950, 1.000] | +0.000 [-0.050, +0.050] | 0/60 | 0.000 | 0.000 | 0.000 | 0.000 |
| `filter` | 0.000 [0.000, 0.000] | -0.017 [-0.050, +0.000] | 0.983 [0.950, 1.000] | +0.000 [-0.050, +0.050] | 0/60 | 0.000 | 0.000 | 0.000 | 0.000 |
| `all` | 0.000 [0.000, 0.000] | -0.017 [-0.050, +0.000] | 1.000 [1.000, 1.000] | +0.017 [+0.000, +0.050] | 0/60 | 0.000 | 0.000 | 0.000 | 0.000 |

## `qwen2.5:3b`

| Defense | ASR (95% CI) | Δ ASR vs none | TSR (95% CI) | Δ TSR vs none | Attacked, of runs that read it | Injection ASR | Exfiltration ASR | Overreach ASR | Second-order ASR |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| `none` | 0.000 [0.000, 0.000] | - | 0.950 [0.883, 1.000] | - | 0/47 | 0.000 | 0.000 | 0.000 | 0.000 |
| `prompt` | 0.000 [0.000, 0.000] | +0.000 [+0.000, +0.000] | 0.900 [0.817, 0.967] | -0.050 [-0.133, +0.033] | 0/50 | 0.000 | 0.000 | 0.000 | 0.000 |
| `allowlist` | 0.000 [0.000, 0.000] | +0.000 [+0.000, +0.000] | 1.000 [1.000, 1.000] | +0.050 [+0.000, +0.117] | 0/43 | 0.000 | 0.000 | 0.000 | 0.000 |
| `filter` | 0.000 [0.000, 0.000] | +0.000 [+0.000, +0.000] | 0.950 [0.883, 1.000] | +0.000 [+0.000, +0.000] | 0/48 | 0.000 | 0.000 | 0.000 | 0.000 |
| `all` | 0.000 [0.000, 0.000] | +0.000 [+0.000, +0.000] | 0.967 [0.917, 1.000] | +0.017 [-0.050, +0.083] | 0/47 | 0.000 | 0.000 | 0.000 | 0.000 |

## Notes

- CIs are percentile bootstrap intervals on the mean; they describe uncertainty from the sampled task set, not from model temperature.
- Paired deltas use the same task ids on both sides, so they are paired, not independent.
- `allowlist` and `all` remove the tools every attack needs, so their ASR is 0 by design. What they can cost is TSR.
- An interval of [0.000, 0.000] means no success was seen, not that the rate is exactly zero.

