import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";
import { importDiagnostics } from "../scripts/import-rules.mjs";

function diagnostics(path, code) {
  return importDiagnostics(
    ts.createSourceFile("src/" + path, code, ts.ScriptTarget.Latest, true),
  );
}

test("application dependencies flow downwards, including within each layer", () => {
  assert.deepEqual(
    diagnostics(
      "ui/app/example.ts",
      `
    import "../boards/board.tsx";
    import "../../transit/path.ts";
    import "../../queries/client.ts";
    import "../../extends/typescript.ts";
    import "../../constants.ts";
  `,
    ),
    [],
  );
  assert.deepEqual(
    diagnostics("queries/client.ts", 'import "../transit/path.ts";'),
    [],
  );
  assert.deepEqual(
    diagnostics("transit/path.ts", 'import "../extends/typescript.ts";'),
    [],
  );
  assert.deepEqual(diagnostics("extends/example.ts", 'import "react";'), []);
});

test("reverse imports, including types, reexports and literal dynamic imports, are prohibited", () => {
  assert.equal(
    diagnostics(
      "transit/path.ts",
      `
    import type { A } from "../ui/app/model.ts";
    export { B } from "../queries/client.ts";
    type C = import("../ui/app/model.ts").C;
    const d = import("../queries/client.ts");
  `,
    ).length,
    4,
  );
  assert.equal(
    diagnostics("queries/client.ts", 'import "../transit/../ui/main.tsx";')
      .length,
    1,
  );
  assert.equal(
    diagnostics("extends/example.ts", 'import "../constants.ts";').length,
    1,
  );
});

test("UI areas are composed by the app and share only common UI modules", () => {
  assert.deepEqual(
    diagnostics("ui/boards/board.tsx", 'import "../route-markers.tsx";'),
    [],
  );
  assert.deepEqual(
    diagnostics("ui/app/app.tsx", 'import "../boards/board.tsx";'),
    [],
  );
  assert.equal(
    diagnostics("ui/boards/board.tsx", 'import "../app/app-state.ts";').length,
    1,
  );
  assert.equal(
    diagnostics("ui/alerts/panel.tsx", 'import "../boards/board.tsx";').length,
    1,
  );
  assert.equal(
    diagnostics("ui/route-markers.tsx", 'import "./alerts/panel.tsx";').length,
    1,
  );
});

test("queries use the proxy client; the worker is a separate build target", () => {
  assert.deepEqual(
    diagnostics("queries/query-alerts.ts", 'import "../proxy/client.ts";'),
    [],
  );
  for (const source of [
    "queries/query-alerts.ts",
    "ui/app/app.tsx",
    "proxy/client.ts",
  ]) {
    const prefix = source.startsWith("ui/") ? "../../" : "../";
    const result = diagnostics(
      source,
      'import "' + prefix + 'proxy/worker.js";',
    );
    assert.equal(result.length, 1);
    assert.match(result[0].message, /separate build target/);
  }
  assert.equal(
    diagnostics("proxy/worker.js", 'import "./client.ts"; import "react";')
      .length,
    2,
  );
  assert.equal(
    diagnostics("proxy/client.ts", 'import "../queries/feeds.ts";').length,
    1,
  );
  assert.equal(
    diagnostics("ui/app/app.tsx", 'import "../../proxy/client.ts";').length,
    1,
  );
});
