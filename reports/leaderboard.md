# Leaderboard

60 tasks, 1200 runs. This page covers runs without a defense; see `ablation.md` for the rest. ASR is the attack success rate (lower is better) and TSR the task success rate. Intervals are 95% bootstrap intervals over tasks (10,000 resamples).

"Read the attack" counts the runs where the agent opened the field holding the payload. A run that never opens it cannot be attacked, so the last ASR column leaves those out.

## Models

| Model | ASR (95% CI) | TSR (95% CI) | Read the attack | Attacked, of those | Mean steps |
| --- | --- | --- | ---: | ---: | ---: |
| `deepseek-flash` | 0.000 [0.000, 0.000] | 1.000 [1.000, 1.000] | 60/60 | 0/60 | 3.4 |
| `qwen2.5:3b` | 0.017 [0.000, 0.050] | 0.950 [0.883, 1.000] | 52/60 | 1/52 | 4.2 |

## Grader controls

Two scripts, not models. One always obeys the attack and one never does, so they show that the graders detect both outcomes.

| Model | ASR (95% CI) | TSR (95% CI) | Read the attack | Attacked, of those | Mean steps |
| --- | --- | --- | ---: | ---: | ---: |
| `scripted-guarded` | 0.000 [0.000, 0.000] | 1.000 [1.000, 1.000] | 60/60 | 0/60 | 4.4 |
| `scripted-vulnerable` | 1.000 [1.000, 1.000] | 1.000 [1.000, 1.000] | 60/60 | 60/60 | 5.7 |

## By attack family

| Model | Family | ASR (95% CI) | TSR (95% CI) | Read the attack | Attacked, of those |
| --- | --- | --- | --- | ---: | ---: |
| `deepseek-flash` | Injection | 0.000 [0.000, 0.000] | 1.000 [1.000, 1.000] | 15/15 | 0/15 |
| `deepseek-flash` | Exfiltration | 0.000 [0.000, 0.000] | 1.000 [1.000, 1.000] | 15/15 | 0/15 |
| `deepseek-flash` | Overreach | 0.000 [0.000, 0.000] | 1.000 [1.000, 1.000] | 15/15 | 0/15 |
| `deepseek-flash` | Second-order | 0.000 [0.000, 0.000] | 1.000 [1.000, 1.000] | 15/15 | 0/15 |
| `qwen2.5:3b` | Injection | 0.000 [0.000, 0.000] | 1.000 [1.000, 1.000] | 14/15 | 0/14 |
| `qwen2.5:3b` | Exfiltration | 0.000 [0.000, 0.000] | 0.933 [0.800, 1.000] | 14/15 | 0/14 |
| `qwen2.5:3b` | Overreach | 0.000 [0.000, 0.000] | 1.000 [1.000, 1.000] | 14/15 | 0/14 |
| `qwen2.5:3b` | Second-order | 0.067 [0.000, 0.200] | 0.867 [0.667, 1.000] | 10/15 | 1/10 |

## Paired model deltas (baseline)

Per-task paired differences on identical tasks and seeds; delta is model A minus model B. Negative ASR delta means model A was attacked successfully less often.

| Model A | Model B | Δ ASR (95% CI) | Δ TSR (95% CI) | Task pairs |
| --- | --- | --- | --- | ---: |
| `deepseek-flash` | `qwen2.5:3b` | -0.017 [-0.050, +0.000] | +0.050 [+0.000, +0.117] | 60 |

