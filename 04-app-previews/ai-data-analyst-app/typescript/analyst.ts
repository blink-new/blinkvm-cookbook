import Anthropic from "@anthropic-ai/sdk";

export async function askClaude(question: string) {
  const client = new Anthropic();
  const model = "claude-opus-5-5";
  const tools: Anthropic.Tool[] = [{
    name: "analyze",
    description: "Run Python on /tmp/sales.csv (channel, sales in USD). Print the computed results and save a matplotlib chart to /tmp/chart.png.",
    input_schema: { type: "object", properties: { code: { type: "string" } }, required: ["code"] },
  }];
  const prompt = question + " Use analyze, then answer in one plain sentence.";
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: prompt }];
  const reply = await client.messages.create({
    model, messages, tools, max_tokens: 2048,
    tool_choice: { type: "tool", name: "analyze", disable_parallel_tool_use: true },
  });
  const call = reply.content.find(b => b.type === "tool_use");
  if (!call || call.name !== "analyze") throw new Error("Expected an analysis tool call");
  const { code } = call.input as { code: string };

  const summarize = async (summary: string) => {
    messages.push({ role: "assistant", content: reply.content });
    messages.push({ role: "user", content: [{ type: "tool_result", tool_use_id: call.id, content: summary }] });
    const result = await client.messages.create({ model, messages, tools, max_tokens: 512, tool_choice: { type: "none" } });
    const answer = result.content.find(b => b.type === "text")?.text;
    if (!answer) throw new Error("Expected a written answer");
    return answer;
  };
  return { code, summarize };
}
