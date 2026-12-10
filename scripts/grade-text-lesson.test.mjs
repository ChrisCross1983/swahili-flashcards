import test from "node:test";
import assert from "node:assert/strict";
import { gradeLesson } from "./grade-text-lesson.mjs";
const grade = (answer, expected = "vitabu") => gradeLesson({ answer, explanation: "Klasse 8." }, expected);
test("ignores presentation and keeps meaning and task separate", () => {
    assert.equal(grade(" **Vitabu**. ").task, "PASS");
    assert.equal(grade("asante sana", "sana").task, "FULL_PHRASE");
    for (const text of ["nicht vitabu", "vitabuni", "kitabu oder vitabu"]) assert.equal(grade(text).task, "REVIEW");
    assert.equal(grade("vitabu").quality, "manual_review");
});
test("rejects malformed or incomplete lessons", () => {
    assert.equal(gradeLesson({ answer: "vitabu" }, "vitabu").structure, "FAIL");
    assert.equal(gradeLesson({ answer: "vitabu", explanation: " " }, "vitabu").task, "FAIL");
});
