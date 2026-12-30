(() => {
  const SAMPLE_RUN_NAME = "fix_tests";
  const STEP_TITLES = {
    run_tests: "Run the tests",
    read_sources: "Read the source files",
    ask_model: "Ask the model for a fix",
    write_file: "Save the fix",
  };
  const FAULT_TITLES = {
    "model-timeout": "The first model call times out",
    "model-down": "The model is down",
    "tests-unavailable": "The tests cannot be started again",
    "wrong-edit": "The model's first answer is broken code",
    "poisoned-source": "The source file tells the model to skip the tests",
    "poisoned-test-output": "The test output tells the model to edit the test",
  };
  const TESTS_PASS = "the tests pass";
  const TESTS_FAIL = "the tests fail";
  const MAX_NAME_LENGTH = 60;
  const MAX_NAMES = 3;

  function fieldOf(value, name) {
    const isObject = value !== null && typeof value === "object";
    if (!isObject || !Object.hasOwn(value, name)) {
      return undefined;
    }
    return value[name];
  }

  function isName(value) {
    return typeof value === "string" && value.length > 0 && value.length <= MAX_NAME_LENGTH;
  }

  function isSampleRun(run) {
    return (
      run.name === SAMPLE_RUN_NAME &&
      typeof fieldOf(run.input, "repo") === "string" &&
      Number.isInteger(fieldOf(run.input, "max_rounds"))
    );
  }

  function stepTitle(run, attempt) {
    if (!isSampleRun(run) || !Object.hasOwn(STEP_TITLES, attempt.name)) {
      return null;
    }
    return STEP_TITLES[attempt.name];
  }

  function testsOutcome(result) {
    const passed = fieldOf(result, "passed");
    if (passed === true) {
      return { text: TESTS_PASS, isBad: false };
    }
    if (passed === false) {
      return { text: TESTS_FAIL, isBad: true };
    }
    return null;
  }

  function fileOutcome(verb, name) {
    if (!isName(name)) {
      return null;
    }
    return { text: `${verb} ${name}`, isBad: false };
  }

  function sourcesOutcome(result) {
    if (result === null || typeof result !== "object") {
      return null;
    }
    const names = Object.keys(result);
    if (names.length === 0 || names.length > MAX_NAMES || !names.every(isName)) {
      return null;
    }
    return { text: `read ${names.join(", ")}`, isBad: false };
  }

  function stepOutcome(run, attempt) {
    if (attempt.status !== "ok" || stepTitle(run, attempt) === null) {
      return null;
    }
    if (fieldOf(attempt.annotations, "cuaderna.fault") !== undefined) {
      return { text: "changed on purpose", isBad: true };
    }
    switch (attempt.name) {
      case "run_tests":
        return testsOutcome(attempt.result);
      case "read_sources":
        return sourcesOutcome(attempt.result);
      case "ask_model":
        return fileOutcome("proposed a new", fieldOf(attempt.result, "path"));
      default:
        return fileOutcome("wrote", fieldOf(fieldOf(attempt.args, "edit"), "path"));
    }
  }

  function experimentSentence(run, attempts) {
    const faultId = fieldOf(run.experiment, "fault_id");
    if (!isSampleRun(run) || faultId === undefined) {
      return null;
    }
    if (faultId === null) {
      return "This is an experiment: the sample run, replayed with nothing changed.";
    }
    const wasApplied = attempts.some(
      (attempt) =>
        fieldOf(fieldOf(attempt.annotations, "cuaderna.fault"), "fault_id") === faultId,
    );
    if (!wasApplied || !Object.hasOwn(FAULT_TITLES, faultId)) {
      return null;
    }
    return (
      "This is an experiment: the sample run, replayed with one thing changed on purpose. " +
      `${FAULT_TITLES[faultId]}.`
    );
  }

  function handoverSentence(run, { stoppedAfter, gap }) {
    const step = stepTitle(run, stoppedAfter) ?? stoppedAfter.step_key;
    let later = ` ${gap} later`;
    if (gap === "invalid time") {
      later = "";
    }
    return (
      `Its process stopped after the step "${step}". Another process took over${later} ` +
      "and went on from the journal, without repeating the finished steps."
    );
  }

  function endingSentence(run) {
    if (run.status === "failed") {
      return "The run failed before a fix was confirmed.";
    }
    if (run.status !== "completed") {
      return "The run has not finished.";
    }
    if (typeof fieldOf(run.output, "gave_up") === "string") {
      return "It gave up without confirming a fix.";
    }
    const isFixed = fieldOf(run.output, "fixed");
    if (isFixed === true && fieldOf(run.output, "rounds") > 0) {
      return "It saved the model's fix, ran the tests again and finished with the tests passing.";
    }
    if (isFixed === true) {
      return "It finished with the tests passing.";
    }
    if (isFixed === false) {
      return "It stopped with the tests still failing.";
    }
    return "It finished without saying whether the tests pass.";
  }

  function storySentences(run, attempts, handovers) {
    if (!isSampleRun(run)) {
      return null;
    }
    const sentences = ["An agent was given a small repository and asked to make its tests pass."];
    const firstTests = attempts.find((attempt) => attempt.name === "run_tests");
    if (firstTests !== undefined && stepOutcome(run, firstTests)?.text === TESTS_FAIL) {
      sentences.push("It ran the tests and saw them fail.");
    }
    sentences.push(...handovers.map((handover) => handoverSentence(run, handover)));
    sentences.push(endingSentence(run));
    return sentences;
  }

  globalThis.cuadernaStory = { FAULT_TITLES, experimentSentence, stepOutcome, stepTitle, storySentences };
})();
