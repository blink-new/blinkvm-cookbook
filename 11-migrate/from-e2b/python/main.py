# /// script
# requires-python = ">=3.10"
# dependencies = ["e2b==2.68.0", "e2b-code-interpreter==2.11.15"]
# ///
# Unchanged E2B code. Only the environment differs: E2B_API_KEY holds a BlinkVM key and E2B_DOMAIN=blinkvm.dev.
from e2b_code_interpreter import Sandbox

with Sandbox.create(timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    cmd = sbx.commands.run('echo "Hello from $(uname -s)"')
    print(cmd.stdout.strip())

    sbx.files.write("/home/user/notes.txt", "written with files.write")
    print(f"File says: {sbx.files.read('/home/user/notes.txt')}")

    sbx.run_code("total = sum(range(101))")
    execution = sbx.run_code("total * 2")
    print(f"runCode result: {execution.text}")
print("Sandbox killed")
