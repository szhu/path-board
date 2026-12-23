import { globSync, readFileSync } from "node:fs";
import ts from "typescript";
import { importDiagnostics } from "./import-rules.mjs";
import { sourceDiagnostics } from "./source-rules.mjs";

const config = ts.readConfigFile("tsconfig.json", ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, ".");
const program = ts.createProgram(parsed.fileNames, parsed.options);
function report(file, diagnostics) {
  for (const diagnostic of diagnostics) {
    console.error(
      file +
        ":" +
        diagnostic.line +
        ":" +
        diagnostic.column +
        ": " +
        diagnostic.message,
    );
    process.exitCode = 1;
  }
}

for (const file of parsed.fileNames) {
  const source = program.getSourceFile(file);
  report(file, [
    ...sourceDiagnostics(program, source),
    ...importDiagnostics(source),
  ]);
}

for (const file of globSync("src/**/*.js")) {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  report(file, importDiagnostics(source));
}
