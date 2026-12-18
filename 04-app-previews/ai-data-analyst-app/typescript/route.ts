import { readFile } from "node:fs/promises";

export async function GET() {
  const chart = await readFile("/tmp/chart.png");
  return new Response(new Uint8Array(chart), { headers: { "Content-Type": "image/png" } });
}
