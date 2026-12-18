# /// script
# requires-python = ">=3.10"
# dependencies = ["smolagents[e2b]==1.26.1", "e2b==2.68.0", "e2b-code-interpreter==2.11.15"]
# ///
# smolagents' own E2B executor, unchanged. E2B_API_KEY holds a BlinkVM key and E2B_DOMAIN=blinkvm.dev.
from smolagents import CodeAgent
from smolagents.models import ChatMessage, Model

ACTION = """Thought: compute it in the sandbox.
<code>
import math
n = math.factorial(10) + sum(range(5))
print("computed", n)
final_answer(n)
</code>"""


# A stand-in model that always answers with the code above, so this runs with no model key.
class ScriptedModel(Model):
    def generate(self, messages, stop_sequences=None, response_format=None, tools_to_call_from=None, **kwargs):
        return ChatMessage(role="assistant", content=ACTION)


agent = CodeAgent(tools=[], model=ScriptedModel(model_id="scripted"), executor_type="e2b", max_steps=2, verbosity_level=-1)
try:
    sbx = agent.python_executor.sandbox
    print(f"smolagents started sandbox {sbx.sandbox_id} at {sbx.connection_config.api_url}")
    answer = agent.run("What is 10! + sum(range(5))?")
    print(f"Agent answer from the sandbox: {answer}")
finally:
    agent.cleanup()
    print("Sandbox killed")
