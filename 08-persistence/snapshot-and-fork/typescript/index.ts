import { Sandbox } from "@blinkdotnew/blinkvm";

const path = "/home/user/title.txt";
const timeoutMs = 5 * 60_000;

async function editForks(source: Sandbox) {
  const copies: Sandbox[] = [];
  try {
    for (const label of ["A", "B"]) {
      const [copy] = await source.fork({ timeoutMs });
      if (copy instanceof Error) throw copy;
      copies.push(copy);
      console.log(`Fork ${label} sandbox ${copy.sandboxId}`);
      console.log(`Fork ${label} starts with ${await copy.files.read(path)}`);
    }

    const [a, b] = copies;
    await a.files.write(path, "blue");
    await b.files.write(path, "green");
    const left = await a.files.read(path);
    const right = await b.files.read(path);
    console.log(`After edits: A = ${left}, B = ${right}, source = ${await source.files.read(path)}`);
  } finally {
    await Promise.all(copies.map((copy) => copy.kill()));
  }
}

const source = await Sandbox.create({ timeoutMs });
console.log(`Source sandbox ${source.sandboxId}`);
try {
  await source.files.write(path, "draft");
  const { snapshotId } = await source.createSnapshot();
  try {
    console.log(`Snapshot ${snapshotId} saved`);
    await editForks(source);

    await source.files.write(path, "revised");
    console.log(`Source now reads ${await source.files.read(path)}`);
    const restored = await Sandbox.create({ snapshot: snapshotId, timeoutMs });
    try {
      console.log(`Restored sandbox ${restored.sandboxId}`);
      console.log(`Restored snapshot reads ${await restored.files.read(path)}`);
    } finally {
      await restored.kill();
    }
  } finally {
    await Sandbox.deleteSnapshot(snapshotId);
  }
} finally {
  await source.kill();
}
