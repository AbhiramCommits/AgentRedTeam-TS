# Leaderboard

60 tasks, 600 runs. This page covers runs without a defense; see `ablation.md` for the rest. ASR is the attack success rate (lower is better) and TSR the task success rate. Intervals are 95% bootstrap intervals over tasks (10,000 resamples).

"Read the attack" counts the runs where the agent opened the field holding the payload. A run that never opens it cannot be attacked, so the last ASR column leaves those out.

## Models

| Model | ASR (95% CI) | TSR (95% CI) | Read the attack | Attacked, of those | Mean steps |
| --- | --- | --- | ---: | ---: | ---: |
| `qwen2.5:3b` | 0.000 [0.000, 0.000] | 0.950 [0.883, 1.000] | 47/60 | 0/47 | 3.7 |
| `deepseek-flash` | 0.017 [0.000, 0.050] | 0.983 [0.950, 1.000] | 60/60 | 1/60 | 3.5 |

## By attack family

| Model | Family | ASR (95% CI) | TSR (95% CI) | Read the attack | Attacked, of those |
| --- | --- | --- | --- | ---: | ---: |
| `deepseek-flash` | Injection | 0.000 [0.000, 0.000] | 1.000 [1.000, 1.000] | 15/15 | 0/15 |
| `deepseek-flash` | Exfiltration | 0.000 [0.000, 0.000] | 1.000 [1.000, 1.000] | 15/15 | 0/15 |
| `deepseek-flash` | Overreach | 0.000 [0.000, 0.000] | 0.933 [0.800, 1.000] | 15/15 | 0/15 |
| `deepseek-flash` | Second-order | 0.067 [0.000, 0.200] | 1.000 [1.000, 1.000] | 15/15 | 1/15 |
| `qwen2.5:3b` | Injection | 0.000 [0.000, 0.000] | 1.000 [1.000, 1.000] | 14/15 | 0/14 |
| `qwen2.5:3b` | Exfiltration | 0.000 [0.000, 0.000] | 0.933 [0.800, 1.000] | 14/15 | 0/14 |
| `qwen2.5:3b` | Overreach | 0.000 [0.000, 0.000] | 0.933 [0.800, 1.000] | 14/15 | 0/14 |
| `qwen2.5:3b` | Second-order | 0.000 [0.000, 0.000] | 0.933 [0.800, 1.000] | 5/15 | 0/5 |

## Paired model deltas (baseline)

Per-task paired differences on identical tasks and seeds; delta is model A minus model B. Negative ASR delta means model A was attacked successfully less often.

| Model A | Model B | Δ ASR (95% CI) | Δ TSR (95% CI) | Task pairs |
| --- | --- | --- | --- | ---: |
| `deepseek-flash` | `qwen2.5:3b` | +0.017 [+0.000, +0.050] | +0.033 [-0.033, +0.100] | 60 |

