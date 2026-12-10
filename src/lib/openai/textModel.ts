/** Shared Responses API models for learning tasks. Specialist models are independent. */
const overrides = {
    chat: "OPENAI_CHAT_MODEL",
    interpret: "OPENAI_INTERPRET_MODEL",
    translate: "OPENAI_SHORT_TRANSLATION_MODEL",
    coach: "OPENAI_COACH_MODEL",
    enrichment: "OPENAI_ENRICHMENT_MODEL",
} as const;

export function textModel(task: keyof typeof overrides) {
    return process.env[overrides[task]]?.trim() || process.env.OPENAI_MODEL?.trim() || "gpt-6-luna";
}

export function structuredResponseText(data: {
    status?: string;
    output_text?: string;
    output?: Array<{ content?: Array<{ type: string; text?: string }> }>;
}) {
    if (data.status && data.status !== "completed") return "";
    const parts = data.output?.flatMap(item => item.content ?? []) ?? [];
    if (parts.some(part => part.type === "refusal")) return "";
    return data.output_text ?? parts.filter(part => part.type === "output_text").map(part => part.text).join("");
}

export function logTextUsage(task: keyof typeof overrides, data: {
    model?: string; usage?: { input_tokens?: number; output_tokens?: number };
} | null) {
    if (typeof data?.model === "string" && Number.isInteger(data.usage?.input_tokens) && Number.isInteger(data.usage?.output_tokens)) {
        console.info("[openai] text usage", { task, model: data.model,
            inputTokens: data.usage?.input_tokens, outputTokens: data.usage?.output_tokens });
    }
}
