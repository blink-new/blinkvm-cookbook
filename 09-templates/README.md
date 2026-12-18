# Custom templates

Package your tools and a ready-to-serve app into a template, or start from any public Docker image.

| Recipe | What you get | Languages | Runs in |
| --- | --- | --- | --- |
| [Build a template with your tools and a ready-checked server](custom-template/) | Install jq in a Python image, generate a JSON endpoint and fetch it as soon as a sandbox starts. | TypeScript, Python | about 80 s |
| [Start a sandbox from any public Docker image](any-docker-image/) | Start Ubuntu 24.04 directly from Docker Hub, time the create call and ask Ubuntu which release and architecture it runs. | TypeScript, Python | about 25 s |
| [Run Docker containers inside a sandbox](docker-in-sandbox/) | Run BusyBox, build a second image from a Dockerfile and check the exit status of both containers before removing them. | TypeScript, Python | about 5 s |

[All sections](../README.md)
