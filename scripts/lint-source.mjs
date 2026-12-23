import ts from "typescript";
import { sourceDiagnostics } from "./source-rules.mjs";

const config = ts.readConfigFile("tsconfig.json", ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, ".");
const program = ts.createProgram(parsed.fileNames, parsed.options);
for (const file of parsed.fileNames) {
  const source = program.getSourceFile(file);
  for (const diagnostic of sourceDiagnostics(program, source)) {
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
