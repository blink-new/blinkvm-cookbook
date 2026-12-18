# Coding agents

Run Claude Code, Codex and other agent CLIs on a repo in a sandbox, or build your own agent that edits, runs and tests code.

| Recipe | What you get | Languages | Runs in |
| --- | --- | --- | --- |
| [Run Claude Code, Codex or OpenCode on a repo in a sandbox](agent-cli/) | Run Claude Code, Codex or OpenCode headless on a repo with a failing test, in a sandbox made from that agent's template, then check the tests and print the diff. | TypeScript, Python | about 6–9 s plus the model's own time |
| [Build a coding agent that edits, runs and tests code](build-a-coding-agent/) | Claude reads a repo, writes a fix and runs the tests through three tools you run in a sandbox; then you rerun the tests and print the diff. | TypeScript, Python | about 3–5 s plus the model's own time |
| [Race coding agents in parallel sandboxes and keep the patch that passes](parallel-agents/) | Run three Claude Code agents at once, one sandbox each, with a different approach each; run the tests on every patch and keep the one that passes. | TypeScript, Python | about 5–7 s plus the model's own time |

[All sections](../README.md)
