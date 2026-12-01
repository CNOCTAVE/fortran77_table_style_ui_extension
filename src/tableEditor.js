'use strict';

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { validate } = require('./validator');
const { optionsFor } = require('./config');

function getNonce() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let nonce = '';
  for (let i = 0; i < 32; i++) nonce += chars[Math.floor(Math.random() * chars.length)];
  return nonce;
}

// 当前行满 80 列后溢出的字符处理：
// - 下一行已有续行标记 -> 插入到该标记之后（第 8 列），后续字符右移
// - 下一行没有续行标记（或不存在）-> 新建一行，行号 +1 并带续行标记
const CONTINUATION_MARK = '1';

function nextSequenceNumber(text) {
  const raw = text.slice(0, 6).trim();
  const n = /^\d+$/.test(raw) ? parseInt(raw, 10) + 1 : 1;
  return String(n).padStart(5, '0') + ' ';
}

function applyOverflow(document, webview, li, currentText, ch) {
  if (!ch || li < 0 || li >= document.lineCount) return;

  const edit = new vscode.WorkspaceEdit();
  const trimmedCurrent = String(currentText === undefined ? document.lineAt(li).text : currentText)
    .replace(/\s+$/, '');
  const next = li + 1;
  let currentReplacement = trimmedCurrent;
  let cascade = null;

  if (next < document.lineCount) {
    const text = document.lineAt(next).text;
    const hasContinuation = !!text[6] && text[6] !== ' ';
    if (hasContinuation) {
      const shifted = text.slice(0, 7) + ch + text.slice(7);
      edit.replace(document.uri, document.lineAt(next).range, shifted.slice(0, 80));
      if (shifted.length > 80) {
        cascade = { line: next, text: shifted.slice(0, 80), char: shifted[80] };
      }
    } else {
      const newText = nextSequenceNumber(trimmedCurrent) + CONTINUATION_MARK + ch;
      currentReplacement = trimmedCurrent + '\n' + newText;
    }
  } else {
    const newText = nextSequenceNumber(trimmedCurrent) + CONTINUATION_MARK + ch;
    currentReplacement = trimmedCurrent + '\n' + newText;
  }

  edit.replace(document.uri, document.lineAt(li).range, currentReplacement);

  return vscode.workspace.applyEdit(edit).then(applied => {
    if (!applied) return;
    webview.postMessage({ type: 'focusLine', line: next, col: 8 });
    if (cascade) {
      return applyOverflow(document, webview, cascade.line, cascade.text, cascade.char);
    }
  });
}

class TableEditorProvider {
  constructor(context) {
    this.context = context;
    this.overflowQueue = Promise.resolve();
  }

  resolveCustomTextEditor(document, webviewPanel) {
    const webview = webviewPanel.webview;
    webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'media')]
    };
    webview.html = this.getHtml(webview);

    const uriKey = document.uri.toString();
    const postUpdate = () => {
      webview.postMessage({
        type: 'update',
        text: document.getText(),
        diagnostics: validate(document.getText(), optionsFor(document.uri))
      });
    };

    const changeSub = vscode.workspace.onDidChangeTextDocument(e => {
      if (e.document.uri.toString() === uriKey) postUpdate();
    });
    webviewPanel.onDidDispose(() => changeSub.dispose());

    webview.onDidReceiveMessage(msg => {
      if (!msg) return;
      // webview 脚本加载完成后主动报到，避免在 JS 监听 message 之前丢失初始数据
      if (msg.type === 'ready') {
        postUpdate();
        return;
      }
      if (msg.type === 'editLine') {
        const li = msg.line;
        if (!Number.isInteger(li) || li < 0 || li >= document.lineCount) return;
        const line = document.lineAt(li);
        const next = String(msg.text).replace(/\s+$/, '');
        if (next === line.text) return;
        const edit = new vscode.WorkspaceEdit();
        edit.replace(document.uri, line.range, next);
        vscode.workspace.applyEdit(edit);
        return;
      }
      // 多行选区替换：删除选中行、插入重新按 80 列拆分后的行，行数可增可减
      if (msg.type === 'replaceLines' && Array.isArray(msg.lines)) {
        const start = msg.start;
        const end = msg.end;
        if (Number.isInteger(start) && Number.isInteger(end) && start >= 0 &&
            end >= start && end < document.lineCount) {
          const edit = new vscode.WorkspaceEdit();
          const range = new vscode.Range(
            document.lineAt(start).range.start,
            document.lineAt(end).range.end
          );
          const replacement = msg.lines.map(line => String(line).replace(/\s+$/, '')).join('\n');
          edit.replace(document.uri, range, replacement);
          vscode.workspace.applyEdit(edit);
        }
        return;
      }
      if (msg.type === 'chooseExportDir') {
        const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0]
          ? vscode.workspace.workspaceFolders[0].uri : undefined;
        vscode.window.showOpenDialog({
          title: '选择导出位置',
          canSelectFiles: false,
          canSelectFolders: true,
          canSelectMany: false,
          defaultUri: folder
        }).then(uris => {
          if (uris && uris.length > 0) {
            webview.postMessage({ type: 'exportDirChosen', path: uris[0].fsPath });
          }
        });
        return;
      }
      if (msg.type === 'exportPng') {
        const name = path.basename(String(msg.name || 'fortran77_table.png'));
        const fileName = /\.png$/i.test(name) ? name : name + '.png';
        const dir = msg.dir ? String(msg.dir) :
          (vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0]
            ? vscode.workspace.workspaceFolders[0].uri.fsPath : os.homedir());
        const target = path.join(dir, fileName);
        fs.promises.mkdir(dir, { recursive: true })
          .then(() => fs.promises.writeFile(target, Buffer.from(String(msg.data || ''), 'base64')))
          .then(() => {
            webview.postMessage({ type: 'exportDone', path: target });
            vscode.window.showInformationMessage(`表格图片已导出：${target}`);
          })
          .catch(err => {
            webview.postMessage({ type: 'exportError', message: err.message });
          });
        return;
      }
      if (msg.type === 'undoRedo') {
        vscode.commands.executeCommand(msg.redo ? 'redo' : 'undo');
        return;
      }
      // 多行替换合并为一次 WorkspaceEdit，在 VS Code 中形成单个撤销步骤
      if (msg.type === 'editLines' && Array.isArray(msg.changes)) {
        const edit = new vscode.WorkspaceEdit();
        for (const change of msg.changes) {
          const li = change.line;
          if (!Number.isInteger(li) || li < 0 || li >= document.lineCount) continue;
          const line = document.lineAt(li);
          const next = String(change.text).replace(/\s+$/, '');
          if (next !== line.text) edit.replace(document.uri, line.range, next);
        }
        vscode.workspace.applyEdit(edit);
        return;
      }
      // 一行已满 80 列时溢出的字符：转入下一行（续行）或新建续行
      if (msg.type === 'overflow') {
        // 串行处理，避免连续溢出时后一条在前一条编辑落盘前读到旧文档
        this.overflowQueue = this.overflowQueue
          .then(() => applyOverflow(document, webview, msg.line, msg.text, String(msg.char || '')))
          .catch(() => {});
        return;
      }
      if (msg.type === 'insertLine') {
        const li = msg.after;
        if (!Number.isInteger(li) || li < 0 || li >= document.lineCount) return;
        // 按光标位置拆分：光标之后的字符移到新行的代码区（第 8 列起）
        const current = document.lineAt(li);
        const text = current.text;
        const at = Number.isInteger(msg.atColumn) ? msg.atColumn : 8;
        const split = Math.max(0, Math.min(at - 1, text.length));
        const head = text.slice(0, split);
        const tail = text.slice(split);
        // 新行行号递增，第 7 列留空（无续行标记），原行尾部内容从代码区开始
        const newText = nextSequenceNumber(text) + ' ' + tail;
        const edit = new vscode.WorkspaceEdit();
        edit.replace(document.uri, current.range, head + '\n' + newText);
        vscode.workspace.applyEdit(edit).then(applied => {
          if (applied) webview.postMessage({ type: 'focusLine', line: li + 1, col: 8 });
        });
      }
    });
  }

  getHtml(webview) {
    const nonce = getNonce();
    const cssUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', 'table.css'));
    const jsUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', 'table.js'));
    const csp = `default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';`;

    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link href="${cssUri}" rel="stylesheet">
  <title>FORTRAN 77 固定格式表格</title>
</head>
<body>
  <span id="font-probe" aria-hidden="true">0000000000</span>
  <div class="toolbar">
    <span class="title">FORTRAN 77 &middot; 80 列固定格式</span>
    <span class="legend"><i class="swatch swatch-badchar"></i>不支持的字符（浅红）</span>
    <span class="legend"><i class="swatch swatch-dark"></i>错误所在行 / 列（深红）</span>
    <span class="legend"><i class="swatch swatch-cont"></i>续行标记</span>
    <button id="exportBtn" class="export-btn" type="button">导出图片</button>
  </div>
  <div class="subbar">字符集校验范围：第 1&ndash;72 列（第 73&ndash;80 列为注释/识别区）&middot; 单元格直接编辑，方向键/Tab 移动，Enter 插入新行</div>
  <div class="grid-wrap">
    <table id="grid">
      <colgroup>
        <col class="gutter-col">
        <col class="data-col" span="80">
      </colgroup>
      <thead>
        <tr class="zone-row">
          <th class="corner zone-corner">行</th>
          <th class="zone zone-seq" colspan="6">行号 1&ndash;6</th>
          <th class="zone zone-cont">续 7</th>
          <th class="zone zone-code" colspan="65">核心代码 8&ndash;72</th>
          <th class="zone zone-id" colspan="8">注释/序号 73&ndash;80</th>
        </tr>
        <tr class="num-row" id="numRow">
          <th class="corner num-corner">#</th>
        </tr>
      </thead>
      <tbody id="tbody"></tbody>
    </table>
  </div>
  <div id="exportModal" class="modal-backdrop">
    <div class="modal" role="dialog" aria-label="导出图片">
      <h3>导出图片</h3>
      <label class="modal-row" for="exportDir">导出位置
        <span class="modal-input-line">
          <input id="exportDir" type="text" placeholder="留空则保存到工作区根目录">
          <button id="chooseDirBtn" type="button">选择...</button>
        </span>
      </label>
      <label class="modal-row" for="exportName">文件名
        <input id="exportName" type="text" value="fortran77_table.png">
      </label>
      <div class="modal-actions">
        <button id="exportCancelBtn" type="button">取消</button>
        <button id="exportConfirmBtn" type="button" class="primary">导出</button>
      </div>
      <div id="exportStatus" class="modal-status"></div>
    </div>
  </div>
  <div id="tooltip" class="tooltip" role="tooltip"></div>
  <script nonce="${nonce}" src="${jsUri}"></script>
</body>
</html>`;
  }
}

function registerTableEditor(context) {
  return vscode.window.registerCustomEditorProvider(
    'fortran77.tableEditor',
    new TableEditorProvider(context),
    { webviewOptions: { retainContextWhenHidden: true } }
  );
}

module.exports = { registerTableEditor };
