# Persistence

Pause a microVM sandbox with its memory and resume it later, fork it into copies, and keep files on volumes.

| Recipe | What you get | Languages | Runs in |
| --- | --- | --- | --- |
| [Pause a sandbox and resume it later with memory intact](pause-resume/) | Keep a Python counter in memory through a manual pause and a timeout, then reconnect to the same process each time. | TypeScript, Python | about 30–35 s |
| [Snapshot a sandbox and fork it into independent copies](snapshot-and-fork/) | Save a file in a snapshot, try two different edits in live forks and recover the original file after the source changes. | TypeScript, Python | about 10 s |
| [Keep files across sandboxes with a volume](volumes/) | Write a checkpoint to a 1 GiB volume, delete the writer and read the same file from a fresh sandbox. | TypeScript, Python | about 35 s |

[All sections](../README.md)
