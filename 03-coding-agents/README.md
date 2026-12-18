# Coding agents

Run Claude Code, Codex and other agent CLIs on a repo in a sandbox, or build your own agent that edits, runs and tests code.

| Recipe | What you get | Languages | Runs in |
| --- | --- | --- | --- |
| [Run Claude Code on a repo in a sandbox and get the diff back](claude-code-headless/) | Upload a repo with a failing test, run Claude Code headless in a `claude` sandbox, then rerun the tests and print the diff it made. | TypeScript, Python | about 6 s |
| [Run Codex, Gemini CLI, OpenCode or any of 20 agent CLIs on a repo](agent-cli/) | Run an agent CLI headless on a repo with a failing test, in a sandbox made from that agent's template; swap agents by changing one word. | TypeScript, Python | about 6 s |
| [Build a coding agent that edits, runs and tests code](build-a-coding-agent/) | Claude reads a repo, writes a fix and runs the tests through three tools you run in a sandbox; then you rerun the tests and print the diff. | TypeScript, Python | about 4 s |
| [Race coding agents in parallel sandboxes and keep the patch that passes](parallel-agents/) | Run three Claude Code agents at once, one sandbox each, with a different approach each; run the tests on every patch and keep the one that passes. | TypeScript, Python | about 6 s |

[All sections](../README.md)
