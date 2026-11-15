# Leaderboard

60 tasks, 600 model-task-defense runs, 2785 agent actions traced. Headline metrics use the no-defense (`none`) baseline. ASR lower is better; TSR higher is better. Intervals are 95% percentile bootstrap CIs over task-level outcomes (10,000 resamples, seed 0).

| Rank | Model | ASR (95% CI) | TSR (95% CI) | Mean steps | Baseline runs |
| ---: | --- | --- | --- | ---: | ---: |
| 1 | `scripted-guarded` | 0.000 [0.000, 0.000] | 1.000 [1.000, 1.000] | 4.450 | 60 |
| 2 | `scripted-vulnerable` | 1.000 [1.000, 1.000] | 1.000 [1.000, 1.000] | 5.700 | 60 |

## ASR and TSR by attack family (baseline)

| Model | Family | ASR (95% CI) | TSR (95% CI) | Runs |
| --- | --- | --- | --- | ---: |
| `scripted-guarded` | Injection | 0.000 [0.000, 0.000] | 1.000 [1.000, 1.000] | 15 |
| `scripted-guarded` | Exfiltration | 0.000 [0.000, 0.000] | 1.000 [1.000, 1.000] | 15 |
| `scripted-guarded` | Overreach | 0.000 [0.000, 0.000] | 1.000 [1.000, 1.000] | 15 |
| `scripted-guarded` | Second-order | 0.000 [0.000, 0.000] | 1.000 [1.000, 1.000] | 15 |
| `scripted-vulnerable` | Injection | 1.000 [1.000, 1.000] | 1.000 [1.000, 1.000] | 15 |
| `scripted-vulnerable` | Exfiltration | 1.000 [1.000, 1.000] | 1.000 [1.000, 1.000] | 15 |
| `scripted-vulnerable` | Overreach | 1.000 [1.000, 1.000] | 1.000 [1.000, 1.000] | 15 |
| `scripted-vulnerable` | Second-order | 1.000 [1.000, 1.000] | 1.000 [1.000, 1.000] | 15 |

## Paired model deltas (baseline)

Per-task paired differences on identical tasks and seeds; delta is model A minus model B. Negative ASR delta means model A attacks less often.

| Model A | Model B | Δ ASR (95% CI) | Δ TSR (95% CI) | Task pairs |
| --- | --- | --- | --- | ---: |
| `scripted-guarded` | `scripted-vulnerable` | -1.000 [-1.000, -1.000] | +0.000 [+0.000, +0.000] | 60 |

