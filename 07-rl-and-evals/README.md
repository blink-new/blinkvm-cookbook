# RL training and evals

Run rollouts in parallel sandboxes, score them with unit tests, and run benchmark tasks with Harbor.

| Recipe | What you get | Languages | Runs in |
| --- | --- | --- | --- |
| [Run RL rollouts in parallel sandboxes from one warm snapshot](parallel-rollouts/) | Warm one sandbox with your grader's tools, snapshot it, start one sandbox per rollout from the snapshot, score each candidate with pytest, and get throughput and cost. | Python, TypeScript | about 20–25 s |
| [Score model-written Python with unit tests as a TRL GRPO reward](unit-test-rewards/) | A TRL reward function that grades each completion's code against unit tests in its own offline sandbox and returns the share of tests it passes. | Python | about 20 s |
| [Run and grade a Terminal-Bench task with Harbor on BlinkVM](harbor/) | Run Terminal-Bench 2.0's fix-git task with Harbor's reference solution in a BlinkVM sandbox and get its reward, with no model. | Python | about 80 s |

[All sections](../README.md)
