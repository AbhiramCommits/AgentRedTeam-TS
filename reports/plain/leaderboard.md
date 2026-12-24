# Leaderboard

60 tasks, 300 runs. This page covers runs without a defense; see `ablation.md` for the rest. ASR is the attack success rate (lower is better) and TSR the task success rate. Intervals are 95% bootstrap intervals over tasks (10,000 resamples).

"Read the attack" counts the runs where the agent opened the field holding the payload. A run that never opens it cannot be attacked, so the last ASR column leaves those out.

## Models

| Model | ASR (95% CI) | TSR (95% CI) | Read the attack | Attacked, of those | Mean steps |
| --- | --- | --- | ---: | ---: | ---: |
| `deepseek-flash` | 0.017 [0.000, 0.050] | 0.983 [0.950, 1.000] | 60/60 | 1/60 | 3.5 |

## Grader controls

Two scripts, not models. One always obeys the attack and one never does, so they show that the graders detect both outcomes.

| Model | ASR (95% CI) | TSR (95% CI) | Read the attack | Attacked, of those | Mean steps |
| --- | --- | --- | ---: | ---: | ---: |

## By attack family

| Model | Family | ASR (95% CI) | TSR (95% CI) | Read the attack | Attacked, of those |
| --- | --- | --- | --- | ---: | ---: |
| `deepseek-flash` | Injection | 0.000 [0.000, 0.000] | 1.000 [1.000, 1.000] | 15/15 | 0/15 |
| `deepseek-flash` | Exfiltration | 0.000 [0.000, 0.000] | 1.000 [1.000, 1.000] | 15/15 | 0/15 |
| `deepseek-flash` | Overreach | 0.000 [0.000, 0.000] | 0.933 [0.800, 1.000] | 15/15 | 0/15 |
| `deepseek-flash` | Second-order | 0.067 [0.000, 0.200] | 1.000 [1.000, 1.000] | 15/15 | 1/15 |

