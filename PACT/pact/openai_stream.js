// pact/openai_stream.js
import OpenAI from "openai";

const apiKey = process.env.OPENAI_API_KEY;
if (!apiKey) throw new Error("OPENAI_API_KEY not set");

const client = new OpenAI({ apiKey });

export async function streamOpenAIResponseSSE({ res, model, input, onDelta }) {
  const stream = await client.responses.create({
    model,
    input,
    stream: true,
  });

  for await (const event of stream) {
    if (event.type === "response.output_text.delta") {
      const delta = event.delta || "";
      if (delta) {
        onDelta?.(delta);
        res.write(`event: delta\ndata: ${JSON.stringify({ text: delta })}\n\n`);
      }
    }
    // You can add other event types later (tool calls, etc.)
  }
}
