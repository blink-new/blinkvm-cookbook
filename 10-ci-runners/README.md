# CI runners

Run GitHub Actions jobs on BlinkVM runners by changing one line, and keep Docker layers cached between runs.

| Recipe | What you get | Languages | Runs in |
| --- | --- | --- | --- |
| [Move a GitHub Actions job to a BlinkVM runner in one line](one-line-switch/) | Change `runs-on` from `ubuntu-latest` to `blink`, and the same job runs on a fresh BlinkVM microVM. | GitHub Actions | about 9 s |
| [Cache Docker layers between CI runs](docker-layer-cache/) | Build a Docker image on a BlinkVM runner and reuse unchanged layers from the GitHub Actions cache on the next run. | GitHub Actions | about 25 s |

[All sections](../README.md)
