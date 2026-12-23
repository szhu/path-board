import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";
import { sourceDiagnostics } from "../scripts/source-rules.mjs";

function diagnostics(code) {
  const file = "fixture.tsx";
  const options = { jsx: ts.JsxEmit.ReactJSX, noLib: true };
  const host = ts.createCompilerHost(options);
  const original = host.getSourceFile;
  host.getSourceFile = (name, version) =>
    name === file
      ? ts.createSourceFile(name, code, version, true)
      : original(name, version);
  const program = ts.createProgram([file], options, host);
  return sourceDiagnostics(program, program.getSourceFile(file));
}

test("owned declarations and writes are checked; explicit external fields can be used", () => {
  const result = diagnostics(`
    interface External {
      /** @external */
      msg: string;
    }
    const external: External = { msg: "a" };
    external.msg = "b";
    external["msg"] = "c";
    const { msg: message } = external;
    interface Owned { msg: string }
    const owned: Owned = { msg: message };
    owned.msg = "b";
    owned["msg"] = "c";
    const read = owned.msg;
  `);
  assert.equal(result.length, 4);
  assert.ok(result.every((item) => item.message.includes("owned property")));
});

test("curly quotes are required in static human-facing JSX only", () => {
  const result = diagnostics(`
    const machine = "it's a value";
    const element = <div data-name="it's a value" aria-label="It's here">
      It's text
      {"It's literal"}
      <span title={"It's a title"}>It’s fine</span>
      {machine}
    </div>;
  `);
  assert.equal(result.length, 4);
  assert.ok(result.every((item) => item.message.includes("curly quotes")));
});

function groupingDiagnostics(code) {
  return diagnostics(code).filter((item) =>
    item.message.includes("uninterrupted group"),
  );
}

function longBody(name) {
  return `function ${name}() {
    one();
    two();
    three();
    four();
    five();
    six();
    seven();
    eight();
  }`;
}

test("grouping counts blocks at the same level, even with statements between them", () => {
  const first = longBody("first");
  const second = longBody("second");
  assert.equal(
    groupingDiagnostics(first + "\nconst value = 1;\n" + second).length,
    1,
  );
  assert.equal(
    groupingDiagnostics(first + "\nconst value = 1;\n\n" + second).length,
    0,
  );
  assert.equal(
    groupingDiagnostics(first + "\nconst value = 1;\nconst other = 2;").length,
    0,
  );
  assert.equal(groupingDiagnostics("const value = 1;\n" + first).length, 0);
  assert.equal(
    groupingDiagnostics(
      first.replace("    three();", "\n    three();") + "\n" + second,
    ).length,
    1,
  );
});

test("grouping counts block bodies independent of their enclosing statement", () => {
  const effect =
    longBody("first").replace("function first()", "useEffect(() =>") + ");";
  const map =
    longBody("second").replace(
      "function second()",
      "const values = items.map(() =>",
    ) + ");";
  assert.equal(groupingDiagnostics(effect + "\n" + map).length, 1);
  assert.equal(
    groupingDiagnostics(
      "if (ready) " +
        longBody("first").replace("function first() ", "") +
        "\n" +
        map,
    ).length,
    1,
  );
  assert.equal(
    groupingDiagnostics(
      "const table = {\n" +
        Array.from({ length: 50 }, (_, i) => `  key${i}: ${i},`).join("\n") +
        "\n};\n" +
        effect,
    ).length,
    0,
  );
  assert.equal(
    groupingDiagnostics(
      effect + "\nconst values = items.map((item) => item.name);",
    ).length,
    0,
  );
});

test("grouping counts nested block lines only once and separates nesting levels", () => {
  const first = `function first() {
    if (ready) {
      one();
      two();
      three();
    }
  }`;
  const second = `function second() {
    if (ready) {
      one();
      two();
      three();
    }
  }`;
  assert.equal(groupingDiagnostics(first + "\n" + second).length, 0);
  assert.equal(
    groupingDiagnostics(
      "function outer() {\n" +
        longBody("first") +
        "\n" +
        longBody("second") +
        "\n}",
    ).length,
    1,
  );
});

test("grouping does not cap a long block when another block shares its run", () => {
  const long = longBody("long").replace(
    "    eight();",
    "    eight();\n" +
      Array.from({ length: 10 }, () => "    more();").join("\n"),
  );
  const short = "function short() {\n  once();\n}";
  assert.equal(groupingDiagnostics(long + "\n" + short).length, 1);
  assert.equal(groupingDiagnostics(long + "\nconst only = 1;").length, 0);
});
