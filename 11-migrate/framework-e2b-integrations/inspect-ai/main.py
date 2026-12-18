# /// script
# requires-python = ">=3.12"
# dependencies = ["inspect-ai==0.3.298", "inspect-sandboxes==0.6.2", "e2b==2.68.0"]
# ///
# Inspect AI's sandbox="e2b" (from inspect-sandboxes), unchanged. E2B_API_KEY holds a BlinkVM key and
# E2B_DOMAIN=blinkvm.dev. The built-in mockllm model stands in for a real one, so no model key is needed.
import tempfile

from inspect_ai import Task, eval
from inspect_ai.dataset import Sample
from inspect_ai.scorer import includes
from inspect_ai.solver import solver
from inspect_ai.util import sandbox


@solver
def run_in_sandbox():
    async def solve(state, generate):
        await sandbox().write_file("answer.py", "print(6 * 7)")
        result = await sandbox().exec(["python3", "answer.py"])
        state.output.completion = result.stdout
        return state

    return solve


task = Task(dataset=[Sample(input="What is 6 * 7?", target="42")], solver=run_in_sandbox(), scorer=includes(), sandbox="e2b")
[log] = eval(task, model="mockllm/model", log_dir=tempfile.mkdtemp(), display="none")
print(f"Sandbox printed: {log.samples[0].output.completion.strip()}")
print(f"Eval status: {log.status}, accuracy {log.results.scores[0].metrics['accuracy'].value}")
