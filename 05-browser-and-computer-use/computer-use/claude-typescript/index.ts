import Anthropic from "@anthropic-ai/sdk";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { Sandbox } from "@blinkdotnew/blinkvm";

const anthropic = new Anthropic(); // reads ANTHROPIC_API_KEY
const task = "Sign up for the beta with the form on the screen: name Ada Lovelace, email ada@example.com, Team plan.";
const expected: Record<string, string> = { name: "Ada Lovelace", email: "ada@example.com", plan: "Team" };
const CLICKS: Record<string, string> = {
  left_click: "click 1",
  right_click: "click 3",
  middle_click: "click 2",
  double_click: "click --repeat 2 1",
  triple_click: "click --repeat 3 1",
};

// An Xfce desktop with Chrome and xdotool; it deletes itself after 5 minutes even if this program crashes.
const sbx = await Sandbox.create("desktop", { timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  const sh = (cmd: string, envs: Record<string, string> = {}) =>
    sbx.commands.run(cmd, { envs: { DISPLAY: ":0", ...envs }, timeoutMs: 60_000 });
  const start = (cmd: string) => sbx.commands.run(cmd, { background: true, envs: { DISPLAY: ":0" } });
  await start("Xvfb :0 -screen 0 1024x768x24 -nolisten tcp");
  await sh("until xdpyinfo > /dev/null 2>&1; do sleep 0.2; done");
  await start("startxfce4");
  await sbx.files.write("/home/user/form_app.py", readFileSync(new URL("../form_app.py", import.meta.url)));
  await start("python3 /home/user/form_app.py");
  await sh("until pgrep -x xfdesktop > /dev/null && curl -sf localhost:8000 > /dev/null; do sleep 0.2; done");
  await start("google-chrome --kiosk --no-first-run --disable-gpu --password-store=basic http://localhost:8000/");
  await sh("until xdotool search --onlyvisible --name 'Sign up' > /dev/null; do sleep 0.2; done");
  console.log("Chrome shows a sign-up form on a 1024x768 desktop");

  // Every screen the model sees is also kept, with the mouse pointer drawn in, in a new folder for this run.
  // The random suffix keeps two runs that start in the same second apart.
  mkdirSync("screenshots", { recursive: true });
  const shotDir = mkdtempSync(`screenshots/${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}-`);
  let shots = 0;
  const screenshot = async () => {
    await sh("scrot --pointer -o /tmp/screen.png");
    const png = Buffer.from(await sbx.files.read("/tmp/screen.png", { format: "bytes" }));
    writeFileSync(`${shotDir}/${String(++shots).padStart(2, "0")}.png`, png);
    return png;
  };
  // Runs one member of Claude's computer toolset with xdotool. Coordinates are screen pixels, as the screenshots are.
  const act = async (name: string, input: any): Promise<string | Anthropic.ImageBlockParam[]> => {
    const xy = (c: number[]) => c.map((n) => Math.round(Number(n))).join(" ");
    const at = input.coordinate ? `mousemove ${xy(input.coordinate)} ` : "";
    const held = (cmd: string) => (input.text ? `keydown "$TEXT" ${cmd} keyup "$TEXT"` : cmd);
    const xdo = (args: string) => sh(`xdotool ${args}`, { TEXT: String(input.text ?? "") });
    if (name === "screenshot") {
      const data = (await screenshot()).toString("base64");
      return [{ type: "image", source: { type: "base64", media_type: "image/png", data } }];
    } else if (CLICKS[name]) await xdo(at + held(CLICKS[name]));
    else if (name === "mouse_move") await xdo(at);
    else if (name === "left_click_drag")
      await xdo(`mousemove ${xy(input.start_coordinate)} ${held(`mousedown 1 mousemove ${xy(input.coordinate)} mouseup 1`)}`);
    else if (name === "left_mouse_down" || name === "left_mouse_up") await xdo(name === "left_mouse_down" ? "mousedown 1" : "mouseup 1");
    else if (name === "type") {
      // xdotool types "\n" as a key most apps ignore, so press Return between lines.
      for (const [i, line] of String(input.text).split("\n").entries()) {
        if (i > 0) await sh("xdotool key Return");
        if (line) await sh('xdotool type --delay 20 -- "$LINE"', { LINE: line });
      }
    }
    else if (name === "key") await xdo(`key --repeat ${Math.round(input.repeat ?? 1)} -- "$TEXT"`);
    else if (name === "hold_key") await xdo(`keydown "$TEXT" sleep ${Number(input.duration)} keyup "$TEXT"`);
    else if (name === "scroll") {
      const button = { up: 4, down: 5, left: 6, right: 7 }[input.scroll_direction as string];
      await xdo(at + held(`click --repeat ${Math.round(input.scroll_amount ?? 1)} ${button}`));
    } else if (name === "wait") await sh(`sleep ${Number(input.duration)}`);
    else if (name === "cursor_position") {
      const { stdout } = await xdo("getmouselocation --shell");
      return stdout.split("\n").filter((l) => /^[XY]=/.test(l)).join(", ");
    } else throw new Error(`${name} is not available on this desktop`);
    return "OK";
  };

  const messages: Anthropic.MessageParam[] = [{ role: "user", content: task }];
  for (let turn = 0; turn < 30; turn++) {
    const reply = await anthropic.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      // Zoom needs image cropping this executor does not do, so it is turned off.
      tools: [{ type: "computer_toolset_20260801", configs: { zoom: { enabled: false } } }],
      messages,
    });
    messages.push({ role: "assistant", content: reply.content });
    const calls = reply.content.filter((b) => b.type === "tool_use");
    if (calls.length === 0) {
      for (const b of reply.content) if (b.type === "text") console.log(`Claude: ${b.text}`);
      break;
    }
    // Several actions can come in one turn: run them in order and stop at the first failure.
    const results: Anthropic.ToolResultBlockParam[] = [];
    let failed = false;
    for (const call of calls) {
      const result = { type: "tool_result" as const, tool_use_id: call.id, toolset_name: "computer" };
      if (failed) {
        results.push({ ...result, content: "Not executed: an earlier computer action in this turn failed.", is_error: true });
        continue;
      }
      console.log(`Claude: ${call.name} ${JSON.stringify(call.input)}`);
      try {
        results.push({ ...result, content: await act(call.name, call.input) });
      } catch (e) {
        failed = true;
        results.push({ ...result, content: `Error: ${(e as Error).message}`, is_error: true });
      }
    }
    messages.push({ role: "user", content: results });
  }

  // The form's server wrote what the browser posted; check it.
  await sh("for i in $(seq 50); do test -f /home/user/submission.json && break; sleep 0.2; done");
  if (!(await sbx.files.exists("/home/user/submission.json"))) throw new Error("The form was not sent");
  const saved = JSON.parse(await sbx.files.read("/home/user/submission.json"));
  await screenshot();
  console.log(`Saved ${shots} screenshots in ${shotDir}/`);
  for (const [field, want] of Object.entries(expected)) {
    if (saved[field] !== want) throw new Error(`The form saved ${field}=${JSON.stringify(saved[field])}, expected ${JSON.stringify(want)}`);
  }
  console.log(`Form saved: name=${saved.name}, email=${saved.email}, plan=${saved.plan} (all three match)`);
} finally {
  await sbx.kill();
}
