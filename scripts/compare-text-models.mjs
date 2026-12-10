import { gradeLesson } from "./grade-text-lesson.mjs";
// Fixed synthetic fixtures only. No app, database, retries, or user input.
const rates = { "gpt-6-luna": [0.1, 0.5], "gpt-5-mini": [0.25, 2], "gpt-6.1-terra": [1, 5] };
const args = process.argv.slice(2);
const live = args.includes("--live");
const models = [...new Set(args.filter(arg => arg !== "--live"))];
if (!models.length) models.push("gpt-6-luna");
if (models.length > 3 || models.some(model => !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,150}$/.test(model))) throw Error("Maximal drei gültige Modell-IDs angeben");
const cases = [
    ["Übersetze »Bücher« ins Kiswahili. Erkläre den Klassenwechsel im Deutschen.", "vitabu"],
    ["Ein Lernender schreibt »ninaenda« für »ich ging«. Korrigiere und erkläre die Zeitform auf Deutsch.", "nilienda"],
    ["Erstelle eine Lückenaufgabe für »Vielen Dank«: asante ___. Gib das fehlende Wort und eine deutsche Erklärung.", "sana"],
];
for (const model of models) {
    const [input, output] = Object.hasOwn(rates, model) ? rates[model] : [];
    console.log(model, "3 Anfragen, je max. 500 Ausgabetokens. Schätzung (250 Eingabetokens/Fall): USD",
        input === undefined ? "Preis unbekannt" : (3 * (250 * input + 500 * output) / 1e6).toFixed(6));
}
if (!live) process.exit(0);
if (!process.env.OPENAI_API_KEY) throw Error("OPENAI_API_KEY fehlt");
const headers = { Authorization: "Bearer " + process.env.OPENAI_API_KEY, "Content-Type": "application/json" };
async function checked(response) {
    if (response.ok) return response;
    const code = (await response.json().catch(() => null))?.error?.code;
    const known = ["model_not_found", "invalid_api_key", "insufficient_quota", "rate_limit_exceeded", "unsupported_parameter", "invalid_request_error"];
    throw new Error("HTTP " + response.status + (known.includes(code) ? " " + code : ""));
}
for (const model of models) {
  let phase = "Modellzugriff";
  try {
    await checked(await fetch("https://api.openai.com/v1/models/" + encodeURIComponent(model), {
        headers, redirect: "error", signal: AbortSignal.timeout(10000),
    }));
    for (const [prompt, expected] of cases) {
        phase = expected;
        const start = performance.now();
        const res = await fetch("https://api.openai.com/v1/responses", {
            method: "POST", redirect: "error", signal: AbortSignal.timeout(30000),
            headers,
            body: JSON.stringify({ model, input: prompt + " Im Feld answer steht ausschließlich das gesuchte Kiswahili-Wort. Verwende explanation für die Erklärung.", store: false, max_output_tokens: 500, reasoning: { effort: "low" },
                text: { format: { type: "json_schema", name: "lesson", strict: true, schema: { type: "object",
                    additionalProperties: false, required: ["answer", "explanation"],
                    properties: { answer: { type: "string" }, explanation: { type: "string" } } } } } }),
        });
        await checked(res);
        console.log({ model, fall: expected, http: res.status });
        const data = await res.json();
        if (data.status !== "completed") throw Error(model + " unvollständig");
        const raw = data.output.flatMap(item => item.content ?? []).filter(part => part.type === "output_text").map(part => part.text).join("");
        const lesson = JSON.parse(raw);
        const { input_tokens, output_tokens } = data.usage;
        const grade = gradeLesson(lesson, expected);
        console.log({ model: data.model, expected, ...grade, lesson, ms: Math.round(performance.now()-start),
            input_tokens, output_tokens, estimatedUsd: !Object.hasOwn(rates, model) ? "unbekannt" : (input_tokens*rates[model][0]+output_tokens*rates[model][1])/1e6 });
        if (grade.task !== "PASS") process.exitCode = 1;
    }
  } catch (error) {
    const reason = /^HTTP [0-9]{3}( [a-z_]+)?$/.test(error.message) ? error.message :
        error.name === "TimeoutError" ? "Timeout" : error instanceof SyntaxError ? "Ungültiges JSON" :
        error.message.endsWith(" unvollständig") ? "Antwort unvollständig" : "Transport- oder Antwortfehler";
    console.error({ model, phase, reason });
    process.exitCode = 1;
  }
}
