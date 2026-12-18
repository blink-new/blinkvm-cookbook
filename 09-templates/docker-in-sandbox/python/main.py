# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import time

from blinkvm import Sandbox, SandboxError


def start_docker():
    for attempt in range(1, 4):
        try:
            return Sandbox.create("docker", timeout=300)
        except SandboxError as error:
            # A team's first start can return 503 while the template is being prepared.
            if error.status != 503 or attempt == 3:
                raise
            time.sleep(error.retry_after or 5)


with start_docker() as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    base = sbx.commands.run("docker run --name base busybox:1.37.0 echo Hello from BusyBox")
    print(base.stdout.strip())

    directory = "/home/user/greeting"
    sbx.files.write(f"{directory}/message.txt", "Hello from my image\n")
    sbx.files.write(
        f"{directory}/Dockerfile",
        """FROM busybox:1.37.0
COPY message.txt /message.txt
CMD ["cat", "/message.txt"]
""",
    )
    sbx.commands.run(f"docker build -t demo:v1 {directory}")
    greeting = sbx.commands.run("docker run --name greeting demo:v1")
    print(greeting.stdout.strip())

    listing = sbx.commands.run("docker ps -a --format '{{.Names}} {{.Image}} {{.Status}}'")
    print(listing.stdout.strip())
    sbx.commands.run("docker rm base greeting && docker image rm demo:v1")
