import { executeGroqChatWithFallback } from "./groqClient.js";

export class AiError extends Error {
  constructor(message) {
    super(message);
    this.status = 502;
  }
}

/** Plain text completion. Throws AiError instead of inventing an answer. */
export async function askText({ messages, temperature = 0.3, max_tokens = 2048 }) {
  try {
    const { completion } = await executeGroqChatWithFallback({ messages, temperature, max_tokens });
    const content = completion.choices?.[0]?.message?.content?.trim();
    if (content) return content;
  } catch (error) {
    console.warn("AI request failed:", error.message);
  }
  throw new AiError("The AI service did not respond. Please try again in a moment.");
}

/** JSON completion. Rejects answers that were cut off, so half a file is never proposed. */
export async function askJson({ system, user, temperature = 0.2, max_tokens = 3000 }) {
  let completion;
  try {
    ({ completion } = await executeGroqChatWithFallback({
      messages: [
        { role: "system", content: system },
        { role: "user", content: user }
      ],
      temperature,
      max_tokens,
      response_format: { type: "json_object" }
    }));
  } catch (error) {
    console.warn("AI request failed:", error.message);
    throw new AiError("The AI service did not respond. Please try again in a moment.");
  }

  const choice = completion.choices?.[0];
  if (choice?.finish_reason === "length") {
    throw new AiError("The AI answer was cut off, so nothing was changed. Try a smaller request or a smaller file.");
  }

  try {
    const raw = choice?.message?.content || "";
    return JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] ?? raw);
  } catch {
    throw new AiError("The AI returned an answer Aethria could not read. Please try again.");
  }
}
