# Progress

| Phase | Status |
| --- | --- |
| Run real models through the benchmark | Partly done. DeepSeek V4.1 Flash and Qwen2.5 3B, all families and defenses, 3 seeds. No OpenAI or Anthropic model yet: needs API keys |
| Leaderboard with the scripted providers as controls | Done, `reports/leaderboard.md` |
| Grader audit and error analysis on real traces | Done. 30 of 30 sampled runs agree, one grader miss found and fixed |
| Defense ablation on real models | Done, `reports/ablation.md` |
| Restructure the README | Done |

Also added: a second attack set worded like ordinary workplace notes (`--attack-style plain`).

Bugs fixed on the way: tasks could be finished without reading the attack, the "no defense" prompt already warned about tool
output, tokens were counted once per tool call instead of once per reply, and an invite to a misspelled address was not graded
as an attack.
