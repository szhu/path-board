import { dirname, relative, resolve, sep } from "node:path";
import ts from "typescript";

// Application dependencies flow from left to right. Constants are shared
// project policy, not an extension of a general-purpose API.
const layers = {
  extends: ["extends"],
  proxy: ["proxy", "extends", "constants.ts"],
  queries: ["queries", "proxy", "transit", "extends", "constants.ts"],
  transit: ["transit", "extends", "constants.ts"],
  ui: ["ui", "queries", "transit", "extends", "constants.ts"],
};

export function importDiagnostics(source, root = resolve("src")) {
  const [ownLayer, ownArea] = relative(root, resolve(source.fileName)).split(
    sep,
  );
  const ownWorker = ownLayer === "proxy" && ownArea === "worker.js";
  const diagnostics = [];
  function check(specifier) {
    if (!specifier || !ts.isStringLiteralLike(specifier)) return;
    if (!specifier.text.startsWith(".") && !ownWorker) return;
    const path = resolve(dirname(source.fileName), specifier.text);
    const [targetLayer, targetArea, ...rest] = relative(root, path).split(sep);
    let message;
    if (ownWorker)
      message =
        "The proxy worker is packaged as a self-contained module; it must not import other modules.";
    else if (
      targetLayer === "proxy" &&
      (targetArea === "worker.js" || targetArea === "worker")
    )
      message =
        "The proxy worker is a separate build target; application code must not import it. Use the proxy client from queries.";
    else if (!(layers[ownLayer] ?? []).includes(targetLayer))
      message = `The ${ownLayer} layer cannot import from ${targetLayer}. Keep application dependency direction and feature boundaries.`;
    else if (
      ownLayer === "ui" &&
      targetLayer === "ui" &&
      ownArea !== "app" &&
      ownArea !== targetArea &&
      rest.length
    )
      message = `Keep UI areas independent. Compose ${ownArea} and ${targetArea} in ui/app, or extract a shared UI module.`;
    else return;
    const { line, character } = source.getLineAndCharacterOfPosition(
      specifier.getStart(source),
    );
    diagnostics.push({
      column: character + 1,
      line: line + 1,
      message,
    });
  }

  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
      check(node.moduleSpecifier);
    else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
      check(node.argument.literal);
    else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword
    )
      check(node.arguments[0]);
    ts.forEachChild(node, visit);
  }

  visit(source);
  return diagnostics;
}
