// Judge the requested field only. Explanation quality always requires a reader.
export function gradeLesson(lesson, expected) {
    if (!lesson || typeof lesson !== "object" || Object.keys(lesson).length !== 2 ||
        typeof lesson.answer !== "string" || typeof lesson.explanation !== "string") {
        return { structure: "FAIL", task: "BLOCKED", quality: "unrated" };
    }
    const answer = lesson.answer.normalize("NFC").trim().toLowerCase()
        .replace(/[.!]$/u, "").trim()
        .replace(/^(?:\*\*(.+)\*\*|`([^`]+)`|„([^“]+)“|«([^»]+)»|"([^"]+)")$/u,
            (_, ...groups) => groups.slice(0, 5).find(Boolean)).trim();
    let task = "REVIEW";
    if (!answer || !lesson.explanation.trim()) task = "FAIL";
    else if (answer === expected) task = "PASS";
    else if (expected === "sana" && answer === "asante sana") task = "FULL_PHRASE";
    return { structure: "PASS", task, quality: "manual_review" };
}
