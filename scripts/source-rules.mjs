import ts from "typescript";

const abbreviation = /(msg|idx|ctx|evt)/i;
const humanAttributes = new Set([
  "alt",
  "aria-description",
  "aria-label",
  "placeholder",
  "title",
]);

function literalName(node) {
  if (node && (ts.isIdentifier(node) || ts.isStringLiteral(node)))
    return node.text;
}

const groupingThreshold = 18;

function blockLines(source, statement) {
  const lines = new Set();
  function visit(node) {
    if (ts.isBlock(node)) {
      const start = source.getLineAndCharacterOfPosition(
        node.getStart(source),
      ).line;
      const end = source.getLineAndCharacterOfPosition(node.end - 1).line;
      if (end > start) {
        // A containing block already accounts for every line of its
        // descendants.
        for (let line = start; line <= end; line++) lines.add(line);
        return;
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(statement);
  return lines.size;
}

function checkGrouping(source, statements, report) {
  let first;
  let previous;
  let count = 0;
  let lines = 0;
  function finish() {
    // Preserve: A run containing only one block-bearing statement cannot
    // trigger the rule.
    if (count >= 2 && lines >= groupingThreshold)
      report(
        first,
        "Several multiline blocks appear in an uninterrupted group. Review the surrounding code and consider inserting blank lines to make logical groupings clearer.",
      );
    first = undefined;
    count = 0;
    lines = 0;
  }
  for (const statement of statements) {
    // Preserve: Only a blank line at the current statement level resets the
    // group. Blank lines inside its blocks do not separate neighboring
    // statements.
    if (
      previous &&
      /\r?\n[ \t]*\r?\n/.test(
        source.text.slice(previous.end, statement.getStart(source)),
      )
    )
      finish();
    const contribution = blockLines(source, statement);
    if (contribution) {
      first ??= statement;
      count++;
      lines += contribution;
    }
    previous = statement;
  }
  finish();
}

export function sourceDiagnostics(program, source) {
  const checker = program.getTypeChecker();
  const diagnostics = [];
  function report(node, message) {
    const { line, character } = source.getLineAndCharacterOfPosition(
      node.getStart(source),
    );
    diagnostics.push({ column: character + 1, line: line + 1, message });
  }
  function external(declaration) {
    const file = declaration.getSourceFile();
    return (
      program.isSourceFileDefaultLibrary(file) ||
      program.isSourceFileFromExternalLibrary(file) ||
      ts
        .getJSDocTags(declaration)
        .some((tag) => tag.tagName.text === "external")
    );
  }
  function property(node, type, declaration) {
    const name = literalName(node);
    if (!name || !abbreviation.test(name)) return;
    const declarations =
      type?.getProperty(name)?.declarations ??
      (declaration ? [declaration] : []);
    if (declarations.length && declarations.every(external)) return;
    report(
      node,
      "Use message, index (or i), context, or event in owned property names",
    );
  }
  function quotes(node) {
    if (
      node &&
      (ts.isJsxText(node) || ts.isStringLiteralLike(node)) &&
      /['"]/.test(node.text)
    )
      report(node, "Use curly quotes in human-facing JSX text");
  }
  function visit(node) {
    if (
      ts.isSourceFile(node) ||
      ts.isBlock(node) ||
      ts.isModuleBlock(node) ||
      ts.isCaseClause(node) ||
      ts.isDefaultClause(node)
    )
      checkGrouping(source, node.statements, report);
    if (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node))
      property(node.name, checker.getContextualType(node.parent), node);
    else if (
      ts.isPropertyDeclaration(node) ||
      ts.isPropertySignature(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isMethodSignature(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isSetAccessorDeclaration(node)
    )
      property(node.name, undefined, node);
    else if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
    ) {
      const left = node.left;
      if (ts.isPropertyAccessExpression(left))
        property(left.name, checker.getTypeAtLocation(left.expression));
      else if (
        ts.isElementAccessExpression(left) &&
        ts.isStringLiteral(left.argumentExpression)
      )
        property(
          left.argumentExpression,
          checker.getTypeAtLocation(left.expression),
        );
    }
    if (ts.isJsxText(node)) quotes(node);
    else if (
      ts.isJsxAttribute(node) &&
      humanAttributes.has(literalName(node.name))
    ) {
      const value = node.initializer;
      quotes(value && ts.isJsxExpression(value) ? value.expression : value);
    } else if (
      ts.isJsxExpression(node) &&
      (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))
    )
      quotes(node.expression);
    ts.forEachChild(node, visit);
  }
  visit(source);
  return diagnostics;
}
