import { setTimeout as sleep } from "node:timers/promises";
import { Sandbox, SandboxError } from "@blinkdotnew/blinkvm";

async function startDocker() {
  for (let attempt = 1; ; attempt++) {
    try {
      return await Sandbox.create("docker", { timeoutMs: 5 * 60_000 });
    } catch (error) {
      // A team's first start can return 503 while the template is being prepared.
      if (!(error instanceof SandboxError) || error.status !== 503 || attempt === 3) throw error;
      await sleep((error.retryAfter ?? 5) * 1000);
    }
  }
}

const sbx = await startDocker();
try {
  console.log(`Sandbox ${sbx.sandboxId} is ready`);
  const base = await sbx.commands.run("docker run --name base busybox:1.37.0 echo Hello from BusyBox");
  console.log(base.stdout.trim());

  const dir = "/home/user/greeting";
  await sbx.files.write(`${dir}/message.txt`, "Hello from my image\n");
  await sbx.files.write(`${dir}/Dockerfile`, `FROM busybox:1.37.0
COPY message.txt /message.txt
CMD ["cat", "/message.txt"]
`);
  await sbx.commands.run(`docker build -t demo:v1 ${dir}`);
  const greeting = await sbx.commands.run("docker run --name greeting demo:v1");
  console.log(greeting.stdout.trim());

  const list = await sbx.commands.run("docker ps -a --format '{{.Names}} {{.Image}} {{.Status}}'");
  console.log(list.stdout.trim());
  await sbx.commands.run("docker rm base greeting && docker image rm demo:v1");
} finally {
  await sbx.kill();
}
