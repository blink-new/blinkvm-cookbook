# Migrate

Bring code written for another sandbox provider to BlinkVM. Step-by-step guides for each provider are at [blinkvm.dev/docs/migrate](https://blinkvm.dev/docs/migrate/).

| Recipe | What you get | Languages | Runs in |
| --- | --- | --- | --- |
| [Run your existing E2B code on BlinkVM by changing two settings](from-e2b/) | Point unchanged E2B SDK code at BlinkVM with two environment variables: it creates a sandbox, runs a command, writes a file, runs code and kills it. | TypeScript, Python | about 3 s |
| [Keep your framework's E2B integration and run it on BlinkVM](framework-e2b-integrations/) | Inspect AI, smolagents, AG2, the OpenAI Agents SDK and NeMo Gym each ship an E2B sandbox integration; two environment variables point it at BlinkVM with no code change. | Inspect AI, smolagents, AG2, OpenAI Agents, NeMo Gym | about 15 s |

[All sections](../README.md)
