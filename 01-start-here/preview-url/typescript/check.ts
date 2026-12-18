export async function checkPreview(url: string) {
  let response, heading;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    heading = (await response.text()).match(/<h1>(.*?)<\/h1>/)?.[1];
  } catch {
    // Network errors can contain the full signed URL.
    throw new Error("Could not fetch the port 3000 preview");
  }
  if (!response.ok || heading !== "Hello from port 3000") throw new Error(`Unexpected preview (HTTP ${response.status})`);
  return `HTTP ${response.status} — ${heading}`;
}
