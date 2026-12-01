'use strict';

const vscode = require('vscode');
const { validate } = require('./src/validator');
const { optionsFor, isFixedFormDocument } = require('./src/config');
const { registerTableEditor } = require('./src/tableEditor');

function toDiagnostics(doc, diag) {
  const { Diagnostic, DiagnosticSeverity, Position, Range } = vscode;
  const out = [];
  const clamp = (li, col) => {
    const len = doc.lineAt(li).text.length;
    return new Position(li, Math.max(0, Math.min(col - 1, len)));
  };
  const push = (line, startCol, endCol, severity, message) => {
    if (line < 0 || line >= doc.lineCount) return;
    const d = new Diagnostic(new Range(clamp(line, startCol), clamp(line, endCol)), message, severity);
    d.source = 'FORTRAN77';
    out.push(d);
  };

  for (const b of diag.badChars) {
    push(b.line, b.col, b.col + 1, DiagnosticSeverity.Error,
      `FORTRAN 77 不支持的字符 ${JSON.stringify(b.char)}（第 ${b.col} 列）`);
  }
  for (const li of diag.badSeq) {
    push(li, 1, 7, DiagnosticSeverity.Error, '第 1-6 列必须是行号（空白或数字）');
  }
  if (diag.nonIncreasingSeq !== null) {
    push(diag.nonIncreasingSeq, 1, 7, DiagnosticSeverity.Error, '行号必须严格递增');
  }
  for (const li of diag.overflowLines) {
    push(li, 81, 82, DiagnosticSeverity.Warning, '超过第 80 列，FORTRAN 77 固定格式会截断该行');
  }
  for (const li of diag.continuations) {
    push(li, 7, 8, DiagnosticSeverity.Information, '第 7 列非空：本行为上一行的续行');
  }
  return out;
}

function activate(context) {
  const collection = vscode.languages.createDiagnosticCollection('fortran77');
  context.subscriptions.push(collection);

  function updateDiagnostics(doc) {
    if (!isFixedFormDocument(doc)) {
      collection.delete(doc.uri);
      return;
    }
    const show = vscode.workspace.getConfiguration('fortran77', doc.uri).get('showProblems', true);
    if (!show) {
      collection.delete(doc.uri);
      return;
    }
    collection.set(doc.uri, toDiagnostics(doc, validate(doc.getText(), optionsFor(doc.uri))));
  }

  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument(updateDiagnostics),
    vscode.workspace.onDidChangeTextDocument(e => updateDiagnostics(e.document)),
    vscode.workspace.onDidCloseTextDocument(doc => collection.delete(doc.uri)),
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('fortran77')) {
        vscode.workspace.textDocuments.forEach(updateDiagnostics);
      }
    })
  );
  vscode.workspace.textDocuments.forEach(updateDiagnostics);

  context.subscriptions.push(registerTableEditor(context));

  context.subscriptions.push(vscode.commands.registerCommand('fortran77.openTableView', async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showInformationMessage('请先打开一个 FORTRAN 77 源文件。');
      return;
    }
    await vscode.commands.executeCommand('vscode.openWith', editor.document.uri, 'fortran77.tableEditor');
  }));
}

function deactivate() {}

module.exports = { activate, deactivate };
