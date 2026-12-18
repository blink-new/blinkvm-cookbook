// A scripted stand-in for the Claude and OpenAI APIs, so recipes that call a model run in CI with no model key.
//
// It speaks just enough of three APIs for the official SDKs and the frameworks built on them:
//   POST /v1/messages          Anthropic Messages (JSON or server-sent events)
//   POST /v1/chat/completions  OpenAI Chat Completions (JSON or server-sent events)
//   POST /v1/responses         OpenAI Responses (JSON or server-sent events)
//
// A script is a list of turns. A turn is either a tool call, { tool, input }, or a reply, { text }. The server answers
// turn N when the conversation already holds N tool results, so a request that carries no tool result gets turn 0,
// and the turn after the last one repeats the last. `tool: "*"` names the request's first tool.
//
//   import { startMockModel } from "./mock-llm.mjs";
//   const mock = await startMockModel([{ tool: "run_python", input: { code: "print(6 * 7)" } }, { text: "42" }]);
//   // ANTHROPIC_BASE_URL=mock.url  OPENAI_BASE_URL=`${mock.url}/v1`
import { createServer } from "node:http";
import { inflateSync } from "node:zlib";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

let seq = 0;
const nextId = (prefix) => `${prefix}_mock${String(++seq).padStart(4, "0")}`;

/** How many tool results the conversation in a request body already holds. */
export function toolResultsSoFar(api, body) {
  if (api === "anthropic") {
    let n = 0;
    for (const m of body.messages ?? []) {
      if (m.role !== "user" || !Array.isArray(m.content)) continue;
      n += m.content.filter((c) => c?.type === "tool_result").length;
    }
    return n;
  }
  if (api === "chat") return (body.messages ?? []).filter((m, i, all) => m.role === "tool" || isTextObservation(m, all[i - 1])).length;
  // Responses: the input is a string or a list of items; tool results are function_call_output items.
  const input = Array.isArray(body.input) ? body.input : [];
  return input.filter((i) => ["function_call_output", "custom_tool_call_output", "computer_call_output"].includes(i?.type)).length;
}

/**
 * Some agent frameworks (smolagents' OpenAIModel) send a tool call as assistant text "Calling tools: [...]" and its
 * result as the next user message, "Observation: <result>", instead of tool messages. Those count as tool results.
 */
function isTextObservation(m, prev) {
  const text = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => (typeof x === "string" ? x : (x?.text ?? ""))).join("") : "");
  return m?.role === "user" && /^\s*Observation:/.test(text(m.content)) && prev?.role === "assistant" && /Calling tools:/.test(text(prev.content));
}

/** The text of every tool result in a request, so a test can check the sandbox's real output reached the model. */
export function toolResultTexts(api, body) {
  const flat = (c) =>
    typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => (typeof x === "string" ? x : (x?.text ?? x?.output ?? ""))).join("") : "";
  if (api === "anthropic")
    return (body.messages ?? []).flatMap((m) =>
      Array.isArray(m.content) ? m.content.filter((c) => c?.type === "tool_result").map((c) => flat(c.content)) : [],
    );
  if (api === "chat")
    return (body.messages ?? []).filter((m, i, all) => m.role === "tool" || isTextObservation(m, all[i - 1])).map((m) => flat(m.content));
  const input = Array.isArray(body.input) ? body.input : [];
  return input.filter((i) => i?.type === "function_call_output" || i?.type === "custom_tool_call_output").map((i) => flat(i.output));
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/**
 * True when `bytes` is a whole PNG a model could look at: every chunk's CRC checks out, it has an IHDR, IDAT data and
 * an IEND, and the image data inflates to exactly the size the header describes, with a valid filter on every row.
 * A PNG signature followed by zeros, a truncated file or random bytes all fail.
 */
export function isDecodablePng(bytes) {
  const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!Buffer.isBuffer(bytes) || bytes.length < 8 || SIG.some((b, i) => bytes[i] !== b)) return false;
  let off = 8;
  let ihdr = null;
  let ended = false;
  const idat = [];
  while (off + 12 <= bytes.length) {
    const len = bytes.readUInt32BE(off);
    if (off + 12 + len > bytes.length) return false;
    const type = bytes.toString("latin1", off + 4, off + 8);
    if (crc32(bytes.subarray(off + 4, off + 8 + len)) !== bytes.readUInt32BE(off + 8 + len)) return false;
    const data = bytes.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") ihdr = data;
    else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") {
      ended = true;
      break;
    }
    off += 12 + len;
  }
  if (!ihdr || ihdr.length !== 13 || !idat.length || !ended) return false;
  const width = ihdr.readUInt32BE(0);
  const height = ihdr.readUInt32BE(4);
  const depth = ihdr[8];
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ihdr[9]];
  if (!width || !height || width > 16384 || height > 16384 || !channels || ![1, 2, 4, 8, 16].includes(depth)) return false;
  let raw;
  try {
    raw = inflateSync(Buffer.concat(idat));
  } catch {
    return false;
  }
  if (ihdr[12] !== 0) return false; // interlaced: screenshots never are, and the size check below covers only one pass
  const stride = Math.ceil((width * channels * depth) / 8) + 1;
  if (raw.length !== height * stride) return false;
  for (let y = 0; y < height; y++) if (raw[y * stride] > 4) return false;
  return true;
}

// Every computer call this server has handed out, so a reply can be matched to a call even when a client sends only
// its new outputs (with previous_response_id) instead of the whole conversation.
const issuedComputerCalls = new Set();

/**
 * How many problems a computer-use request has with its screenshots: a call with no reply, a reply to a call nobody
 * made, two replies to one call, or a screenshot reply that isn't the provider's image wrapper around a PNG that
 * decodes (Claude: an `image` block with a base64 `image/png` source; OpenAI: a `computer_screenshot` with a
 * `data:image/png;base64,` URL). Any of these means the scripted clicks would run blind.
 */
export function resultsWithoutImages(api, body) {
  const png = (b64) => typeof b64 === "string" && /^[A-Za-z0-9+/=\s]+$/.test(b64) && isDecodablePng(Buffer.from(b64, "base64"));
  let problems = 0;
  if (api === "anthropic") {
    const blocks = (role, type) =>
      (body.messages ?? []).filter((m) => m.role === role).flatMap((m) => (Array.isArray(m.content) ? m.content.filter((c) => c?.type === type) : []));
    // Each tool call must get exactly one result; only a screenshot's result must hold an image.
    const calls = new Map(blocks("assistant", "tool_use").map((c) => [c.id, c.name === "screenshot" || c.input?.action === "screenshot"]));
    const replies = new Map();
    for (const r of blocks("user", "tool_result")) {
      if (!calls.has(r.tool_use_id)) problems++;
      else replies.set(r.tool_use_id, [...(replies.get(r.tool_use_id) ?? []), r]);
    }
    const isImage = (c) => c?.type === "image" && c.source?.type === "base64" && c.source?.media_type === "image/png" && png(c.source?.data);
    for (const [id, screenshot] of calls) {
      const got = replies.get(id) ?? [];
      if (got.length !== 1) problems++;
      else if (screenshot && !(Array.isArray(got[0].content) && got[0].content.some(isImage))) problems++;
    }
    return problems;
  }
  if (api === "responses") {
    const input = Array.isArray(body.input) ? body.input : [];
    const prefix = "data:image/png;base64,";
    const isShot = (o) => o?.type === "computer_screenshot" && typeof o.image_url === "string" && o.image_url.startsWith(prefix) && png(o.image_url.slice(prefix.length));
    // Every computer call's reply is a screenshot. Calls in this request (or handed out earlier, for clients that send
    // only new items) must each get exactly one.
    const calls = new Set(input.filter((i) => i?.type === "computer_call").map((i) => i.call_id));
    const replies = new Map();
    for (const o of input.filter((i) => i?.type === "computer_call_output")) {
      if (!calls.has(o.call_id) && !issuedComputerCalls.has(o.call_id)) problems++;
      else replies.set(o.call_id, (replies.get(o.call_id) ?? 0) + 1);
      if (!isShot(o.output)) problems++;
    }
    for (const id of calls) if (replies.get(id) !== 1) problems++;
    for (const [id, n] of replies) if (!calls.has(id) && n !== 1) problems++;
    return problems;
  }
  return 0;
}

/** The tool names a request offers, in order. */
function toolNames(api, body) {
  const tools = body.tools ?? [];
  if (api === "anthropic") return tools.map((t) => t.name).filter(Boolean);
  if (api === "chat") return tools.map((t) => t.function?.name ?? t.name).filter(Boolean);
  // Codex also sends tools as an `additional_tools` input item, grouped in namespaces.
  const extra = (Array.isArray(body.input) ? body.input : []).filter((i) => i?.type === "additional_tools").flatMap((i) => i.tools ?? []);
  const flatten = (ts) => ts.flatMap((t) => (t.type === "namespace" ? flatten(t.tools ?? []) : [t]));
  return flatten([...tools, ...extra]).map((t) => t.name ?? t.function?.name).filter(Boolean);
}

/** The text of the conversation's first user message, which `when` patterns match against. */
function firstUserText(api, body) {
  const flat = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => (typeof x === "string" ? x : (x?.text ?? ""))).join(" ") : "");
  if (api === "responses") {
    if (typeof body.input === "string") return body.input;
    const first = (body.input ?? []).find((i) => i?.role === "user");
    return flat(first?.content);
  }
  const first = (body.messages ?? []).find((m) => m.role === "user");
  return flat(first?.content);
}

/**
 * Picks the turn for a request and resolves `tool: "*"` to the request's first tool. A script is a list of turns, or
 * a list of { when: "<regex>", turns: [...] } branches matched against the first user message (the first branch
 * that matches wins), so parallel agents given different tasks can get different fixed replies.
 */
export function pickTurn(script, api, body) {
  let turns = script;
  if (script.some((s) => s && Array.isArray(s.turns))) {
    const text = firstUserText(api, body);
    const branch = script.find((s) => !s.when || new RegExp(s.when, "m").test(text)) ?? script[script.length - 1];
    turns = branch.turns;
  }
  const n = toolResultsSoFar(api, body);
  const turn = turns[Math.min(n, turns.length - 1)] ?? { text: "Done." };
  // Computer use: OpenAI computer actions, or Claude toolset calls (tool_use named by action, with toolset_name).
  if (turn.computer || turn.toolset) return turn;
  if (turn.tool === "*") {
    const first = toolNames(api, body)[0];
    if (!first) return { text: turn.fallbackText ?? "Done." };
    return { ...turn, tool: first };
  }
  // A scripted tool the request does not offer would make the client fail, so answer in text instead.
  if (turn.tool && !toolNames(api, body).includes(turn.tool)) {
    const offered = toolNames(api, body);
    if (offered.length === 0) return { text: turn.fallbackText ?? "Done." };
  }
  return turn;
}

const usage = { input_tokens: 12, output_tokens: 8 };

function anthropicMessage(body, turn) {
  const content = turn.tool
    ? [{ type: "tool_use", id: nextId("toolu"), name: turn.tool, input: turn.input ?? {}, ...(turn.toolset ? { toolset_name: turn.toolset } : {}) }]
    : [{ type: "text", text: turn.text ?? "" }];
  return {
    id: nextId("msg"),
    type: "message",
    role: "assistant",
    model: body.model ?? "claude-mock",
    content,
    stop_reason: turn.tool ? "tool_use" : "end_turn",
    stop_sequence: null,
    usage,
  };
}

function anthropicEvents(msg) {
  const ev = [];
  ev.push(["message_start", { type: "message_start", message: { ...msg, content: [], stop_reason: null, usage: { input_tokens: 12, output_tokens: 0 } } }]);
  msg.content.forEach((block, index) => {
    if (block.type === "text") {
      ev.push(["content_block_start", { type: "content_block_start", index, content_block: { type: "text", text: "" } }]);
      ev.push(["content_block_delta", { type: "content_block_delta", index, delta: { type: "text_delta", text: block.text } }]);
    } else {
      ev.push(["content_block_start", { type: "content_block_start", index, content_block: { type: "tool_use", id: block.id, name: block.name, input: {}, ...(block.toolset_name ? { toolset_name: block.toolset_name } : {}) } }]);
      ev.push(["content_block_delta", { type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify(block.input) } }]);
    }
    ev.push(["content_block_stop", { type: "content_block_stop", index }]);
  });
  ev.push(["message_delta", { type: "message_delta", delta: { stop_reason: msg.stop_reason, stop_sequence: null }, usage: { output_tokens: 8 } }]);
  ev.push(["message_stop", { type: "message_stop" }]);
  return ev;
}

function chatCompletion(body, turn) {
  const created = Math.floor(Date.now() / 1000);
  const message = turn.tool
    ? {
        role: "assistant",
        content: null,
        tool_calls: [{ id: nextId("call"), type: "function", function: { name: turn.tool, arguments: JSON.stringify(turn.input ?? {}) } }],
      }
    : { role: "assistant", content: turn.text ?? "" };
  return {
    id: nextId("chatcmpl"),
    object: "chat.completion",
    created,
    model: body.model ?? "gpt-mock",
    choices: [{ index: 0, message, logprobs: null, finish_reason: turn.tool ? "tool_calls" : "stop" }],
    usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 },
  };
}

function chatChunks(c) {
  const base = { id: c.id, object: "chat.completion.chunk", created: c.created, model: c.model };
  const m = c.choices[0].message;
  const chunks = [{ ...base, choices: [{ index: 0, delta: { role: "assistant", content: m.tool_calls ? null : "" }, finish_reason: null }] }];
  if (m.tool_calls) {
    const t = m.tool_calls[0];
    chunks.push({ ...base, choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: t.id, type: "function", function: { name: t.function.name, arguments: "" } }] }, finish_reason: null }] });
    chunks.push({ ...base, choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: t.function.arguments } }] }, finish_reason: null }] });
  } else {
    chunks.push({ ...base, choices: [{ index: 0, delta: { content: m.content }, finish_reason: null }] });
  }
  chunks.push({ ...base, choices: [{ index: 0, delta: {}, finish_reason: c.choices[0].finish_reason }], usage: c.usage });
  return chunks;
}

function responsesObject(body, turn) {
  const item = turn.computer
    ? // OpenAI's computer-use tool: one action, such as { type: "click", x, y } or { type: "screenshot" }.
      // `actions` is the current API's batch form; `action` is kept for older clients.
      (() => {
        const callId = nextId("call");
        issuedComputerCalls.add(callId);
        return { type: "computer_call", id: nextId("cu"), call_id: callId, action: turn.computer, actions: [turn.computer], pending_safety_checks: [], status: "completed" };
      })()
    : turn.tool && typeof turn.input === "string"
    ? // A freeform (custom) tool takes plain text, such as Codex's `exec`, which takes JavaScript.
      { type: "custom_tool_call", id: nextId("ctc"), call_id: nextId("call"), name: turn.tool, input: turn.input, status: "completed" }
    : turn.tool
    ? { type: "function_call", id: nextId("fc"), call_id: nextId("call"), name: turn.tool, arguments: JSON.stringify(turn.input ?? {}), status: "completed" }
    : {
        type: "message",
        id: nextId("msg"),
        status: "completed",
        role: "assistant",
        content: [{ type: "output_text", text: turn.text ?? "", annotations: [], logprobs: [] }],
      };
  return {
    id: nextId("resp"),
    object: "response",
    created_at: Math.floor(Date.now() / 1000),
    status: "completed",
    error: null,
    incomplete_details: null,
    instructions: body.instructions ?? null,
    max_output_tokens: body.max_output_tokens ?? null,
    model: body.model ?? "gpt-mock",
    output: [item],
    output_text: turn.tool ? "" : turn.text ?? "",
    parallel_tool_calls: true,
    previous_response_id: body.previous_response_id ?? null,
    reasoning: { effort: null, summary: null },
    store: false,
    temperature: 1,
    text: { format: { type: "text" } },
    tool_choice: body.tool_choice ?? "auto",
    tools: body.tools ?? [],
    top_p: 1,
    truncation: "disabled",
    usage: { input_tokens: 12, input_tokens_details: { cached_tokens: 0 }, output_tokens: 8, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 20 },
    user: null,
    metadata: {},
  };
}

function responsesEvents(r) {
  let n = 0;
  const ev = (type, data) => [type, { type, sequence_number: n++, ...data }];
  const out = [];
  const pending = { ...r, status: "in_progress", output: [], output_text: "", usage: null };
  out.push(ev("response.created", { response: pending }));
  out.push(ev("response.in_progress", { response: pending }));
  const item = r.output[0];
  if (item.type === "custom_tool_call") {
    out.push(ev("response.output_item.added", { output_index: 0, item: { ...item, input: "", status: "in_progress" } }));
    out.push(ev("response.custom_tool_call_input.delta", { item_id: item.id, output_index: 0, delta: item.input }));
    out.push(ev("response.custom_tool_call_input.done", { item_id: item.id, output_index: 0, input: item.input }));
    out.push(ev("response.output_item.done", { output_index: 0, item }));
  } else if (item.type === "computer_call") {
    out.push(ev("response.output_item.added", { output_index: 0, item: { ...item, status: "in_progress" } }));
    out.push(ev("response.output_item.done", { output_index: 0, item }));
  } else if (item.type === "function_call") {
    out.push(ev("response.output_item.added", { output_index: 0, item: { ...item, arguments: "", status: "in_progress" } }));
    out.push(ev("response.function_call_arguments.delta", { item_id: item.id, output_index: 0, delta: item.arguments }));
    out.push(ev("response.function_call_arguments.done", { item_id: item.id, output_index: 0, arguments: item.arguments }));
    out.push(ev("response.output_item.done", { output_index: 0, item }));
  } else {
    const text = item.content[0].text;
    out.push(ev("response.output_item.added", { output_index: 0, item: { ...item, content: [], status: "in_progress" } }));
    out.push(ev("response.content_part.added", { item_id: item.id, output_index: 0, content_index: 0, part: { type: "output_text", text: "", annotations: [] } }));
    out.push(ev("response.output_text.delta", { item_id: item.id, output_index: 0, content_index: 0, delta: text, logprobs: [] }));
    out.push(ev("response.output_text.done", { item_id: item.id, output_index: 0, content_index: 0, text, logprobs: [] }));
    out.push(ev("response.content_part.done", { item_id: item.id, output_index: 0, content_index: 0, part: { type: "output_text", text, annotations: [] } }));
    out.push(ev("response.output_item.done", { output_index: 0, item }));
  }
  out.push(ev("response.completed", { response: r }));
  return out;
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(body), "request-id": nextId("req") });
  res.end(body);
}

function sendEvents(res, events, { named = true, done = false } = {}) {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
  for (const [name, data] of events) res.write(`${named ? `event: ${name}\n` : ""}data: ${JSON.stringify(data)}\n\n`);
  if (done) res.write("data: [DONE]\n\n");
  res.end();
}

/**
 * Starts the scripted model on 127.0.0.1 and an unused port. Resolves to { url, port, requests, close }.
 * `requests` records every call (api, path, model, turn) so a test can check what the recipe asked.
 */
export function startMockModel(script, { host = "127.0.0.1", port = 0, requireImages = false } = {}) {
  const requests = [];
  const rejected = [];
  const server = createServer((req, res) => {
    let raw = "";
    req.setEncoding("utf8");
    req.on("data", (d) => (raw += d));
    req.on("end", () => {
      const path = (req.url ?? "").split("?")[0].replace(/\/+$/, "");
      // The runner reads this to check that a recipe called the model at all.
      if (req.method === "GET" && path === "/__requests") return sendJson(res, 200, requests);
      if (req.method === "GET" && /\/v1\/models$/.test(path)) {
        return sendJson(res, 200, { object: "list", data: [{ id: "mock-model", object: "model", created: 0, owned_by: "cookbook" }] });
      }
      if (req.method !== "POST") return sendJson(res, 404, { error: { type: "not_found", message: `no route ${req.method} ${path}` } });
      let body;
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {
        return sendJson(res, 400, { error: { type: "invalid_request_error", message: "body is not JSON" } });
      }
      const api = /\/messages$/.test(path) && !/chat/.test(path) ? "anthropic" : /\/chat\/completions$/.test(path) ? "chat" : /\/responses$/.test(path) ? "responses" : null;
      if (/\/messages\/count_tokens$/.test(path)) return sendJson(res, 200, { input_tokens: 12 });
      if (!api) return sendJson(res, 404, { error: { type: "not_found", message: `no route POST ${path}` } });
      if (requireImages && resultsWithoutImages(api, body) > 0) {
        rejected.push({ api, path });
        return sendJson(res, 400, { error: { type: "invalid_request_error", message: "a computer-use call has a missing, extra or invalid screenshot reply" } });
      }
      const turn = pickTurn(script, api, body);
      requests.push({
        api,
        path,
        model: body.model,
        stream: Boolean(body.stream),
        turn: turn.tool ? `tool ${turn.tool}` : "text",
        toolResults: toolResultTexts(api, body).map((t) => t.slice(0, 4000)),
      });
      if (api === "anthropic") {
        const msg = anthropicMessage(body, turn);
        return body.stream ? sendEvents(res, anthropicEvents(msg)) : sendJson(res, 200, msg);
      }
      if (api === "chat") {
        const c = chatCompletion(body, turn);
        return body.stream ? sendEvents(res, chatChunks(c).map((x) => ["", x]), { named: false, done: true }) : sendJson(res, 200, c);
      }
      const r = responsesObject(body, turn);
      return body.stream ? sendEvents(res, responsesEvents(r)) : sendJson(res, 200, r);
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      const { port: p } = server.address();
      resolve({
        url: `http://${host}:${p}`,
        port: p,
        requests,
        rejected,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

// `node tests/mock-llm.mjs '<script JSON or @file>' [port] [host]` serves a script by itself: for trying a recipe by
// hand, and inside the public sandbox the runner starts for agents that call the model from a sandbox.
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const arg = process.argv[2] ?? '[{"text":"Hello from the mock model."}]';
  const { readFileSync } = await import("node:fs");
  const script = JSON.parse(arg.startsWith("@") ? readFileSync(arg.slice(1), "utf8") : arg);
  const m = await startMockModel(script, { port: Number(process.argv[3] ?? 0), host: process.argv[4] ?? "127.0.0.1" });
  console.log(`mock model on ${m.url}  (ANTHROPIC_BASE_URL=${m.url} OPENAI_BASE_URL=${m.url}/v1)`);
}
