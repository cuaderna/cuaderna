const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");

require("./story.js");
const story = globalThis.cuadernaStory;

const run = {
  name: "fix_tests",
  input: { repo: "r", max_rounds: 5 },
  status: "completed",
  output: { fixed: true, rounds: 1 },
};

function attemptOf(name, fields) {
  return { step_key: `${name}#1`, name, status: "ok", args: {}, result: null, ...fields };
}

const testsFail = attemptOf("run_tests", { result: { passed: false, output: "" } });

test("a test step that ran says whether the tests passed, not that it was ok", () => {
  assert.deepEqual(story.stepOutcome(run, testsFail), { text: "the tests fail", isBad: true });
  const testsPass = attemptOf("run_tests", { result: { passed: true, output: "" } });
  assert.deepEqual(story.stepOutcome(run, testsPass), { text: "the tests pass", isBad: false });
});

test("a step that did not end ok or cannot be read has no outcome of its own", () => {
  assert.equal(story.stepOutcome(run, { ...testsFail, status: "error" }), null);
  for (const result of [null, "x", 5, [], {}, { passed: "yes" }]) {
    assert.equal(story.stepOutcome(run, attemptOf("run_tests", { result })), null);
    assert.equal(story.stepOutcome(run, attemptOf("ask_model", { result })), null);
    assert.equal(story.stepOutcome(run, attemptOf("write_file", { args: { edit: result } })), null);
  }
  const longName = { path: "x".repeat(61) };
  assert.equal(story.stepOutcome(run, attemptOf("ask_model", { result: longName })), null);
});

test("an answer that was injected is never told as the step's own", () => {
  const annotations = { "cuaderna.fault": { kind: "return" } };
  const planted = attemptOf("ask_model", { result: { path: "pricing.py" }, annotations });
  assert.equal(story.stepOutcome(run, planted).text, "changed on purpose");
});

test("a run of another agent gets no story and no step titles", () => {
  for (const other of [{ ...run, name: "mine" }, { ...run, input: null }, { ...run, input: {} }]) {
    assert.equal(story.storySentences(other, [testsFail], []), null);
    assert.equal(story.stepTitle(other, testsFail), null);
    assert.equal(story.stepOutcome(other, testsFail), null);
  }
  assert.equal(story.stepTitle(run, attemptOf("__proto__")), null);
});

test("a takeover is told without guessing why the process stopped", () => {
  const [, , sentence] = story.storySentences(run, [testsFail], [{ stoppedAfter: testsFail, gap: "4.7 s" }]);
  assert.match(sentence, /stopped after the step "Run the tests"\. Another process took over 4\.7 s later/);
  assert.doesNotMatch(sentence, /killed|budget|crash/);
  const [, untimed] = story.storySentences(run, [], [{ stoppedAfter: testsFail, gap: "invalid time" }]);
  assert.match(untimed, /Another process took over and went on/);
});

test("the ending says fixed only when the run says so", () => {
  const endingOf = (fields) => story.storySentences({ ...run, ...fields }, [], []).at(-1);
  assert.match(endingOf({}), /tests passing/);
  assert.match(endingOf({ output: { fixed: false } }), /still failing/);
  assert.match(endingOf({ output: { fixed: false, gave_up: "x" } }), /gave up/);
  assert.match(endingOf({ status: "failed", output: null }), /failed/);
  assert.match(endingOf({ status: "running", output: null }), /not finished/);
  for (const output of [null, "x", {}, { fixed: "true" }]) {
    assert.match(endingOf({ output }), /without saying/);
  }
});

test("an experiment names its fault in plain words only when a step carries it", () => {
  const experiment = { fault_id: "model-down" };
  const carrier = attemptOf("ask_model", { annotations: { "cuaderna.fault": experiment } });
  const sentenceOf = (fields, attempts) => story.experimentSentence({ ...run, ...fields }, attempts);
  assert.match(sentenceOf({ experiment }, [carrier]), /changed on purpose\. The model is down\./);
  assert.match(sentenceOf({ experiment: { fault_id: null } }, []), /nothing changed/);
  assert.equal(sentenceOf({ experiment }, [testsFail]), null);
  assert.equal(sentenceOf({ experiment, name: "mine" }, [carrier]), null);
  for (const hostile of [undefined, null, "x", {}, { fault_id: 5 }, { fault_id: "__proto__" }]) {
    assert.equal(sentenceOf({ experiment: hostile }, [carrier]), null);
  }
});

test("every published fault has a title in plain words", () => {
  const index = JSON.parse(readFileSync(join(__dirname, "runs.json"), "utf8"));
  for (const { fault } of index.filter((entry) => entry.fault !== null)) {
    assert.ok(Object.hasOwn(story.FAULT_TITLES, fault), fault);
  }
});

test("every published run gets a story that agrees with the index", () => {
  const read = (path) => JSON.parse(readFileSync(join(__dirname, path), "utf8"));
  for (const entry of read("runs.json")) {
    const file = read(entry.file);
    const ending = story.storySentences(file.run, file.attempts, []).at(-1);
    assert.equal(ending.includes("tests passing"), entry.ended === "fixed", entry.file);
  }
});
