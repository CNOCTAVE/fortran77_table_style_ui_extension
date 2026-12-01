(function () {
  'use strict';

  const vscode = acquireVsCodeApi();
  const COLS = 80;
  const SEQ_END = 6;

  const numRow = document.getElementById('numRow');
  const tbody = document.getElementById('tbody');
  const fontProbe = document.getElementById('font-probe');
  let charWidthPx = 8;

  // 字体可能被其他插件动态改动。用探针实测一个等宽字符的宽度，
  // 再据此设置列宽和行高；ResizeObserver 会在字体变化时重新计算。
  function updateFontMetrics() {
    if (!fontProbe) return;
    const charWidth = fontProbe.getBoundingClientRect().width / 10;
    if (!charWidth || !isFinite(charWidth)) return;
    charWidthPx = charWidth;
    const style = document.documentElement.style;
    style.setProperty('--cell-w', (charWidth * 1.65).toFixed(2) + 'px');
    style.setProperty('--gutter-w', (charWidth * 4.2).toFixed(2) + 'px');
    style.setProperty('--row-h', (charWidth * 1.78).toFixed(2) + 'px');
  }

  if (fontProbe && typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(updateFontMetrics).observe(fontProbe);
  }
  updateFontMetrics();

  const state = {
    lines: [],       // 与文档一致的真实行文本（不补空格）
    marked: [],      // 上一次诊断着色的元素，便于清空
    diagnostics: null
  };

  // ---- 表头：列号 1..80 ----
  for (let c = 1; c <= COLS; c++) {
    const th = document.createElement('th');
    th.className = 'col-head';
    th.dataset.col = String(c);
    th.textContent = String(c);
    numRow.appendChild(th);
  }

  function createRow(li) {
    const tr = document.createElement('tr');
    tr.dataset.line = String(li);

    const head = document.createElement('th');
    head.className = 'row-head';
    head.textContent = String(li + 1);
    tr.appendChild(head);

    for (let c = 1; c <= COLS; c++) {
      const td = document.createElement('td');
      td.className = 'cell';
      td.dataset.col = String(c);

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'cell-input';
      input.spellcheck = false;
      input.autocomplete = 'off';
      input.setAttribute('aria-label', '第 ' + c + ' 列');
      td.appendChild(input);
      tr.appendChild(td);
    }
    return tr;
  }

  function cellAt(li, c) {
    const tr = tbody.rows[li];
    return tr ? tr.querySelector('td.cell[data-col="' + c + '"]') : null;
  }

  function inputsAt(li) {
    const tr = tbody.rows[li];
    return tr ? tr.querySelectorAll('input.cell-input') : [];
  }

  // caret: 'end'（字符之后，默认）或 'start'（字符之前）
  function focusCell(li, c, caret) {
    const td = cellAt(li, c);
    if (!td) return;
    const input = td.querySelector('input');
    input.focus();
    const pos = caret === 'start' ? 0 : input.value.length;
    input.setSelectionRange(pos, pos);
  }

  function syncLines(lines) {
    while (tbody.rows.length < lines.length) {
      tbody.appendChild(createRow(tbody.rows.length));
    }
    while (tbody.rows.length > lines.length) {
      tbody.deleteRow(tbody.rows.length - 1);
    }
    for (let li = 0; li < lines.length; li++) {
      const inputs = inputsAt(li);
      const text = lines[li];
      for (let c = 0; c < COLS; c++) {
        const value = text[c] || '';
        if (inputs[c].value !== value) inputs[c].value = value;
      }
    }
    state.lines = lines.slice();
  }

  function clearMarks() {
    for (const el of state.marked) {
      el.classList.remove(
        'err-row', 'err-col', 'in-err-row', 'in-err-col',
        'bad-char', 'bad-seq', 'overflow-row', 'cont-cell'
      );
      el.removeAttribute('data-tip');
    }
    state.marked.length = 0;
  }

  function mark(el, cls, tip) {
    if (!el) return;
    if (cls) el.classList.add(cls);
    if (tip) el.setAttribute('data-tip', tip);
    state.marked.push(el);
  }

  function markRowDark(li, tip) {
    const tr = tbody.rows[li];
    if (!tr) return;
    mark(tr, 'err-row');
    mark(tr.querySelector('.row-head'), null, tip);
    const cells = tr.querySelectorAll('td.cell');
    for (const td of cells) mark(td, 'in-err-row');
  }

  function markColDark(c, tip) {
    mark(numRow.querySelector('th.col-head[data-col="' + c + '"]'), 'err-col', tip);
    for (let li = 0; li < tbody.rows.length; li++) {
      mark(cellAt(li, c), 'in-err-col');
    }
  }

  function markSeqError(li) {
    const tr = tbody.rows[li];
    if (!tr) return;
    for (let c = 1; c <= SEQ_END; c++) mark(cellAt(li, c), 'bad-seq');
    markRowDark(li);
  }

  function applyDiagnostics(d) {
    clearMarks();
    state.diagnostics = d;
    if (!d) return;

    const rowTips = {};
    const colTips = {};
    const addRowTip = (li, msg) => { (rowTips[li] || (rowTips[li] = [])).push(msg); };
    const addColTip = (c, msg) => { (colTips[c] || (colTips[c] = [])).push(msg); };

    for (const b of d.badChars) {
      const charMsg = `FORTRAN 77 不支持的字符 ${JSON.stringify(b.char)}（第 ${b.col} 列）`;
      mark(cellAt(b.line, b.col), 'bad-char', charMsg); // 字符浅红
      addRowTip(b.line, `第 ${b.col} 列含不支持的字符 ${JSON.stringify(b.char)}`);
      addColTip(b.col, `第 ${b.col} 列含不支持的字符`);
    }
    for (const li of d.badSeq) {
      markSeqError(li);
      addRowTip(li, '第 1-6 列必须是行号（空白或数字）');
    }
    if (d.nonIncreasingSeq !== null && d.nonIncreasingSeq !== undefined) {
      markSeqError(d.nonIncreasingSeq);
      addRowTip(d.nonIncreasingSeq, '行号必须严格递增，此处行号未大于上一行');
    }
    for (const li of d.overflowLines) {
      const tr = tbody.rows[li];
      if (tr) mark(tr.querySelector('.row-head'), 'overflow-row', '超过第 80 列，固定格式会截断该行');
    }
    for (const li of d.continuations) {
      mark(cellAt(li, 7), 'cont-cell', '第 7 列非空：本行为上一行的续行');
    }

    // 行号头、列号头显示汇总原因
    for (const li of Object.keys(rowTips)) {
      const tr = tbody.rows[li];
      if (tr) mark(tr.querySelector('.row-head'), null, rowTips[li].join('；'));
    }
    for (const c of Object.keys(colTips)) {
      mark(numRow.querySelector('th.col-head[data-col="' + c + '"]'), null, colTips[c].join('；'));
    }

    // 行/列深红标识（放到最后，保证提示属性不被覆盖）
    for (const b of d.badChars) {
      markRowDark(b.line, rowTips[b.line] ? rowTips[b.line].join('；') : null);
      markColDark(b.col, colTips[b.col] ? colTips[b.col].join('；') : null);
    }
    for (const li of d.badSeq) {
      markRowDark(li, rowTips[li] ? rowTips[li].join('；') : null);
    }
    if (d.nonIncreasingSeq !== null && d.nonIncreasingSeq !== undefined) {
      const li = d.nonIncreasingSeq;
      markRowDark(li, rowTips[li] ? rowTips[li].join('；') : null);
    }
  }

  function sendLine(li) {
    vscode.postMessage({ type: 'editLine', line: li, text: state.lines[li] || '' });
  }

  // 多行替换一次性提交，保证在 VS Code 中只产生一个撤销步骤
  function sendLines(changes) {
    vscode.postMessage({ type: 'editLines', changes: changes });
  }

  function nextSequenceNumber(text) {
    const raw = text.slice(0, 6).trim();
    const n = /^\d+$/.test(raw) ? parseInt(raw, 10) + 1 : 1;
    return String(n).padStart(5, '0') + ' ';
  }

  // 用当前行文本刷新整行单元格（插入后需要整体右移一格）
  function refreshRow(li) {
    const inputs = inputsAt(li);
    const text = state.lines[li] || '';
    for (let c = 0; c < COLS; c++) {
      const value = text[c] || '';
      if (inputs[c].value !== value) inputs[c].value = value;
    }
  }

  // 在指定列按光标位置插入字符：before=true 插在原字符之前，否则之后。
  // 该列及其后的字符整体右移一格；超过第 80 列的部分转入续行。返回 {li, c}。
  function insertChar(li, c, ch, before) {
    let text = state.lines[li] || '';
    if (c > text.length) text = text.padEnd(c, ' ');
    const index = before ? c - 1 : c; // 0 基准插入点
    const shifted = text.slice(0, index) + ch + text.slice(index);
    state.lines[li] = shifted.slice(0, COLS);
    refreshRow(li);

    const wrappedAt = sendOverflowOrLine(li, shifted);
    if (wrappedAt !== null) return { li: wrappedAt, c: 8 };
    return { li: li, c: Math.min(COLS, index + 1) };
  }

  // 删除指定列字符，后续字符整体左移一格
  function deleteAt(li, c) {
    const text = state.lines[li] || '';
    if (c > text.length) return;
    state.lines[li] = text.slice(0, c - 1) + text.slice(c);
    refreshRow(li);
    sendLine(li);
  }

  let pendingFocus = null;
  let composingInput = null;   // 正在使用输入法的单元格
  let skipNextInput = false;   // compositionend 之后浏览器可能再发一次 input

  // 鼠标拖选（可跨行，按文档线性顺序）
  let selAnchor = null;
  let selEnd = null;
  let isDragging = false;
  let dragMoved = false;
  let clickBefore = false;

  function currentSelection() {
    if (!selAnchor || !selEnd) return null;
    const first = selAnchor.li <= selEnd.li ? selAnchor : selEnd;
    const last = selAnchor.li <= selEnd.li ? selEnd : selAnchor;
    if (first.li === last.li) {
      return {
        li: first.li, lastLi: last.li,
        from: Math.min(first.c, last.c), to: Math.max(first.c, last.c)
      };
    }
    return { li: first.li, lastLi: last.li, from: first.c, to: last.c };
  }

  function clearSelection() {
    for (const td of tbody.querySelectorAll('td.cell-selected')) {
      td.classList.remove('cell-selected');
    }
    selAnchor = null;
    selEnd = null;
  }

  function paintSelection() {
    for (const td of tbody.querySelectorAll('td.cell-selected')) {
      td.classList.remove('cell-selected');
    }
    const sel = currentSelection();
    if (!sel) return;
    for (let r = sel.li; r <= sel.lastLi; r++) {
      const from = r === sel.li ? sel.from : 1;
      const to = r === sel.lastLi ? sel.to : COLS;
      for (let c = from; c <= to; c++) {
        const td = cellAt(r, c);
        if (td) td.classList.add('cell-selected');
      }
    }
  }

  // 删除选区内容并写入新文本（选区塌陷到起始单元格）。
  // 跨行时：首行保留选区之前的内容，中间行整行清空，末行保留选区之后的内容。
  function applyToSelection(sel, text) {
    const startLi = sel.li;
    const endLi = sel.lastLi;

    if (startLi === endLi) {
      let line = state.lines[startLi] || '';
      if (sel.to > line.length) line = line.padEnd(sel.to, ' ');
      const shifted = line.slice(0, sel.from - 1) + text + line.slice(sel.to);
      state.lines[startLi] = shifted.slice(0, COLS);
      refreshRow(startLi);
      const wrappedAt = sendOverflowOrLine(startLi, shifted);
      clearSelection();
      if (wrappedAt !== null) return { li: wrappedAt, c: 8 };
      return { li: startLi, c: Math.min(COLS, sel.from - 1 + text.length) };
    }

    // 把选区首行之前与末行之后的内容合并，再按 80 列重新拆行：
    // 行数随内容自动增加或减少，超出的部分成为带续行标记的新行。
    const firstLine = state.lines[startLi] || '';
    const lastLine = state.lines[endLi] || '';
    const merged = firstLine.slice(0, sel.from - 1) + text + lastLine.slice(sel.to);

    const rows = [merged.slice(0, COLS)];
    let rest = merged.slice(COLS);
    let seq = firstLine.slice(0, 6);
    while (rest.length > 0) {
      seq = nextSequenceNumber(seq);
      rows.push((seq + '1' + rest.slice(0, 73)).slice(0, COLS));
      rest = rest.slice(73);
    }

    state.lines.splice(startLi, endLi - startLi + 1, ...rows);
    syncLines(state.lines);
    vscode.postMessage({
      type: 'replaceLines', start: startLi, end: endLi, lines: rows
    });
    clearSelection();
    return { li: startLi, c: Math.min(COLS, sel.from - 1 + text.length) };
  }

  // 整段溢出字符一次性打包成若干续行，避免逐字符各占一行
  function pushOverflow(li, currentText, overflow) {
    const lines = state.lines.slice();
    const rows = [currentText.slice(0, COLS)];
    let seq = currentText.slice(0, 6);
    let targetEnd = li;
    let firstWrapped = -1;
    let rest = '';

    if (li + 1 < lines.length && lines[li + 1][6] && lines[li + 1][6] !== ' ') {
      // 下一行是续行：溢出字符插到续行标记之后、原代码之前，原代码整体右移
      const next = lines[li + 1];
      const inserted = next.slice(0, 7) + overflow + next.slice(7);
      rows.push(inserted.slice(0, COLS));
      seq = next.slice(0, 6);
      targetEnd = li + 1;
      firstWrapped = li + 1;
      // 被挤出第 80 列的尾部继续写入后续续行
      rest = inserted.slice(COLS);
    } else {
      rest = overflow;
    }

    while (rest.length > 0) {
      if (firstWrapped < 0) firstWrapped = targetEnd + 1;
      seq = nextSequenceNumber(seq);
      rows.push((seq + '1' + rest.slice(0, 73)).slice(0, COLS));
      rest = rest.slice(73);
    }

    lines.splice(li, targetEnd - li + 1, ...rows);
    syncLines(lines);
    vscode.postMessage({ type: 'replaceLines', start: li, end: targetEnd, lines: rows });
    return firstWrapped;
  }

  // 返回承接溢出的行号（无溢出时返回 null）
  function sendOverflowOrLine(li, shifted) {
    const overflow = shifted.slice(COLS);
    if (overflow.length > 0) return pushOverflow(li, shifted.slice(0, COLS), overflow);
    sendLine(li);
    return null;
  }

  // 输入法组合期间不触碰 input.value，也不拦截任何按键，否则会破坏 IME 状态导致卡死
  tbody.addEventListener('compositionstart', function (e) {
    const input = e.target;
    if (input.classList && input.classList.contains('cell-input')) composingInput = input;
  });

  tbody.addEventListener('compositionend', function (e) {
    const input = e.target;
    if (!input.classList || !input.classList.contains('cell-input')) return;
    composingInput = null;
    skipNextInput = true;
    setTimeout(function () { skipNextInput = false; }, 0);

    const td = input.parentElement;
    const tr = td.parentElement;
    const li = Number(tr.dataset.line);
    const c = Number(td.dataset.col);
    const sel = currentSelection();
    if (sel) {
      const pos = applyToSelection(sel, input.value);
      focusCell(pos.li, pos.c, 'end');
      return;
    }
    let pos = { li: li, c: c };
    for (const ch of input.value) pos = insertChar(pos.li, pos.c, ch, true);
    focusCell(pos.li, pos.c, 'end');
  });

  // ---- 鼠标拖选单元格 ----
  tbody.addEventListener('mousedown', function (e) {
    const input = e.target;
    if (!input.classList || !input.classList.contains('cell-input')) return;
    if (e.button !== 0) return;
    const td = input.parentElement;
    const tr = td.parentElement;
    const li = Number(tr.dataset.line);
    const c = Number(td.dataset.col);
    const rect = input.getBoundingClientRect();
    clickBefore = e.clientX < rect.left + rect.width / 2;
    isDragging = true;
    dragMoved = false;
    selAnchor = { li: li, c: c };
    selEnd = { li: li, c: c };
    paintSelection();
    e.preventDefault();
    input.focus();
  });

  tbody.addEventListener('mouseover', function (e) {
    if (!isDragging) return;
    const input = e.target;
    if (!input.classList || !input.classList.contains('cell-input')) return;
    const td = input.parentElement;
    const tr = td.parentElement;
    const c = Number(td.dataset.col);
    const li = Number(tr.dataset.line);
    if (!selAnchor) return;
    if (selEnd && selEnd.li === li && selEnd.c === c) return;
    dragMoved = true;
    selEnd = { li: li, c: c };
    paintSelection();
  });

  window.addEventListener('mouseup', function () {
    if (!isDragging) return;
    isDragging = false;
    const sel = currentSelection();
    if (sel && dragMoved) {
      focusCell(selAnchor.li, selAnchor.c, 'end');
    } else {
      // 先取出锚点，clearSelection() 会把 selAnchor 清空
      const c = selAnchor ? selAnchor.c : 1;
      const li = selAnchor ? selAnchor.li : 0;
      const before = clickBefore;
      clearSelection();
      focusCell(li, c, before ? 'start' : 'end');
    }
  });

  // 输入法等非 keydown 途径产生的输入：同样按插入语义处理
  tbody.addEventListener('input', function (e) {
    const input = e.target;
    if (!input.classList || !input.classList.contains('cell-input')) return;
    if (e.isComposing || composingInput === input) return;
    if (skipNextInput) { skipNextInput = false; return; }
    const td = input.parentElement;
    const tr = td.parentElement;
    const li = Number(tr.dataset.line);
    const c = Number(td.dataset.col);
    let pos = { li: li, c: c };
    for (const ch of input.value) pos = insertChar(pos.li, pos.c, ch, true);
    focusCell(pos.li, pos.c, 'end');
  });

  // 可打印字符按光标位置插入；方向键可先在当前单元格内移动光标
  tbody.addEventListener('keydown', function (e) {
    const input = e.target;
    if (!input.classList || !input.classList.contains('cell-input')) return;
    const td = input.parentElement;
    const tr = td.parentElement;
    const li = Number(tr.dataset.line);
    const c = Number(td.dataset.col);

    // 输入法组合中（keyCode 229 / Process / 正在 composing）完全交给 IME，不拦截
    if (e.isComposing || e.keyCode === 229 || e.key === 'Process' || composingInput) return;

    // 撤销/重做交给 VS Code，避免被 input 的原生撤销吞掉
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const key = e.key.toLowerCase();
      if (key === 'z' || key === 'y') {
        e.preventDefault();
        vscode.postMessage({ type: 'undoRedo', redo: key === 'y' || e.shiftKey });
        return;
      }
    }

    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      const sel = currentSelection();
      if (sel) {
        // 有选区：输入的字符直接替换整段选区
        const target = applyToSelection(sel, e.key);
        focusCell(target.li, target.c, 'end');
      } else {
        // 空格子或光标在字符之前 -> 插在本列；否则插在下一列
        const before = input.value.length === 0 || input.selectionStart === 0;
        const target = insertChar(li, c, e.key, before);
        focusCell(target.li, target.c, 'end');
      }
      return;
    }

    switch (e.key) {
      case 'ArrowLeft':
        e.preventDefault();
        clearSelection();
        if (input.value.length > 0 && input.selectionStart > 0) {
          input.setSelectionRange(0, 0);
        } else {
          focusCell(li, Math.max(1, c - 1), 'end');
        }
        break;
      case 'ArrowRight':
        e.preventDefault();
        clearSelection();
        if (input.value.length > 0 && input.selectionStart < input.value.length) {
          input.setSelectionRange(input.value.length, input.value.length);
        } else {
          focusCell(li, Math.min(COLS, c + 1), 'start');
        }
        break;
      case 'ArrowUp':
        e.preventDefault();
        clearSelection();
        focusCell(Math.max(0, li - 1), c, 'end');
        break;
      case 'ArrowDown':
        e.preventDefault();
        clearSelection();
        focusCell(Math.min(tbody.rows.length - 1, li + 1), c, 'end');
        break;
      case 'Tab':
        e.preventDefault();
        clearSelection();
        focusCell(li, e.shiftKey ? Math.max(1, c - 1) : Math.min(COLS, c + 1), 'end');
        break;
      case 'Enter':
        e.preventDefault();
        clearSelection();
        // 光标在字符之后 -> 从下一列拆分；之前 -> 从本列拆分
        const atColumn = c + (input.value.length > 0 && input.selectionStart === input.value.length ? 1 : 0);
        vscode.postMessage({ type: 'insertLine', after: li, atColumn: atColumn });
        break;
      case 'Escape':
        e.preventDefault();
        clearSelection();
        break;
      case 'Backspace':
      case 'Delete':
        e.preventDefault();
        {
          const sel = currentSelection();
          if (sel) {
            const target = applyToSelection(sel, '');
            focusCell(target.li, target.c, 'end');
          } else if (e.key === 'Backspace') {
            if (input.value.length > 0 && input.selectionStart === input.value.length) {
              deleteAt(li, c);
              focusCell(li, c, 'end');
            } else if (c > 1) {
              deleteAt(li, c - 1);
              focusCell(li, c - 1, 'end');
            } else if (input.value.length > 0) {
              deleteAt(li, c);
              focusCell(li, c, 'start');
            }
          } else if (input.value.length > 0) {
            deleteAt(li, c);
            focusCell(li, c, 'end');
          }
        }
        break;
    }
  });

  // 整行粘贴：从当前列开始依次填入字符
  tbody.addEventListener('paste', function (e) {
    const input = e.target;
    if (!input.classList || !input.classList.contains('cell-input')) return;
    const text = (e.clipboardData || window.clipboardData).getData('text');
    if (!text) return;
    e.preventDefault();

    const td = input.parentElement;
    const tr = td.parentElement;
    const li = Number(tr.dataset.line);
    const c = Number(td.dataset.col);
    const chars = text.replace(/\r?\n/g, '');
    const sel = currentSelection();
    if (sel) {
      const target = applyToSelection(sel, chars);
      focusCell(target.li, target.c, 'end');
      return;
    }
    let line = state.lines[li] || '';
    if (c > line.length) line = line.padEnd(c, ' ');
    const index = c - 1;
    const shifted = line.slice(0, index) + chars + line.slice(index);
    state.lines[li] = shifted.slice(0, COLS);
    refreshRow(li);
    const wrappedAt = sendOverflowOrLine(li, shifted);
    if (wrappedAt !== null) focusCell(wrappedAt, 8, 'end');
    else focusCell(li, Math.min(COLS, index + chars.length), 'end');
  });

  window.addEventListener('message', function (e) {
    const msg = e.data;
    if (!msg) return;

    if (msg.type === 'update') {
      syncLines(String(msg.text).split(/\r?\n/));
      applyDiagnostics(msg.diagnostics);
      if (pendingFocus) {
        const target = pendingFocus;
        pendingFocus = null;
        focusCellSafe(target.line, target.col);
      }
      return;
    }

    if (msg.type === 'focusLine') {
      if (!focusCellSafe(msg.line, msg.col)) pendingFocus = { line: msg.line, col: msg.col };
      return;
    }

    if (msg.type === 'exportDirChosen') {
      exportDirInput.value = msg.path || '';
      exportStatus.textContent = '';
      return;
    }
    if (msg.type === 'exportDone') {
      exportStatus.textContent = '已导出：' + msg.path;
      return;
    }
    if (msg.type === 'exportError') {
      exportStatus.textContent = '导出失败：' + msg.message;
    }
  });

  function focusCellSafe(li, c) {
    if (!cellAt(li, c)) return false;
    focusCell(li, c);
    return true;
  }

  // ---- 导出为 PNG ----
  function renderTablePng() {
    const grid = document.getElementById('grid');
    const style = getComputedStyle(grid);
    const fontSize = parseFloat(style.fontSize) || 13;
    const fontFamily = style.fontFamily || 'monospace';
    const cw = charWidthPx * 1.65;
    const rh = charWidthPx * 1.78;
    const gw = charWidthPx * 4.2;
    const pad = 2;
    const width = Math.ceil(gw + COLS * cw + pad * 2);
    const height = Math.ceil(rh * (2 + state.lines.length) + pad * 2);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    const bg = '#1e1e1e';
    const fg = '#d4d4d4';
    const gridLine = '#4a4a4a';
    const muted = '#9d9d9d';
    const lightRed = '#ffb3b3';
    const darkRed = 'rgba(139,0,0,0.22)';
    const darkRedSolid = '#8b0000';
    const blue = '#b9d5ff';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';

    const d = state.diagnostics || {};
    const badChars = new Set((d.badChars || []).map(b => b.line + ':' + b.col));
    const badSeq = new Set(d.badSeq || []);
    const overflowLines = new Set(d.overflowLines || []);
    const continuations = new Set(d.continuations || []);
    const errRows = new Set();
    const errCols = new Set();
    for (const b of (d.badChars || [])) { errRows.add(b.line); errCols.add(b.col); }
    for (const li of badSeq) errRows.add(li);
    if (d.nonIncreasingSeq !== null && d.nonIncreasingSeq !== undefined) errRows.add(d.nonIncreasingSeq);

    function cellBox(x, y, w, h, fill, stroke) {
      ctx.fillStyle = fill;
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    }

    // 分区表头
    const zones = [
      { label: '行号 1-6', from: 1, to: 6, fill: 'rgba(120,160,255,0.16)' },
      { label: '续', from: 7, to: 7, fill: 'rgba(255,190,100,0.20)' },
      { label: '代码 8-72', from: 8, to: 72, fill: 'rgba(255,255,255,0.06)' },
      { label: '注释/序号 73-80', from: 73, to: 80, fill: 'rgba(100,150,100,0.10)' }
    ];
    cellBox(pad, pad, gw, rh, '#252526', gridLine);
    ctx.font = (fontSize * 0.82) + 'px ' + fontFamily;
    ctx.fillStyle = muted;
    ctx.fillText('行', pad + gw / 2, pad + rh / 2);
    for (const z of zones) {
      const x = pad + gw + (z.from - 1) * cw;
      const span = z.to - z.from + 1;
      const w = span * cw;
      cellBox(x, pad, w, rh, z.fill, gridLine);
      // 单列分区（第 7 列）空间有限，缩小字号避免文字挤压到相邻分区
      ctx.font = (fontSize * (span === 1 ? 0.6 : 0.82)) + 'px ' + fontFamily;
      ctx.fillStyle = fg;
      ctx.fillText(z.label, x + w / 2, pad + rh / 2);
    }

    // 列号表头
    ctx.font = (fontSize * 0.78) + 'px ' + fontFamily;
    cellBox(pad, pad + rh, gw, rh, '#252526', gridLine);
    ctx.fillStyle = muted;
    ctx.fillText('#', pad + gw / 2, pad + rh * 1.5);
    for (let c = 1; c <= COLS; c++) {
      const x = pad + gw + (c - 1) * cw;
      const fill = errCols.has(c) ? darkRedSolid : '#252526';
      cellBox(x, pad + rh, cw, rh, fill, gridLine);
      ctx.fillStyle = errCols.has(c) ? '#fff' : muted;
      ctx.fillText(String(c), x + cw / 2, pad + rh * 1.5);
    }

    // 数据行
    ctx.font = fontSize + 'px ' + fontFamily;
    for (let li = 0; li < state.lines.length; li++) {
      const y = pad + rh * (2 + li);
      const text = state.lines[li] || '';
      const headFill = errRows.has(li) ? darkRedSolid : (overflowLines.has(li) ? '#a35400' : '#252526');
      cellBox(pad, y, gw, rh, headFill, gridLine);
      ctx.fillStyle = (errRows.has(li) || overflowLines.has(li)) ? '#fff' : muted;
      ctx.fillText(String(li + 1), pad + gw / 2, y + rh / 2);

      for (let c = 1; c <= COLS; c++) {
        const x = pad + gw + (c - 1) * cw;
        const key = li + ':' + c;
        let fill = bg;
        if (errRows.has(li) || errCols.has(c)) fill = darkRed;
        if (continuations.has(li) && c === 7) fill = blue;
        if (badSeq.has(li) && c <= 6) fill = lightRed;
        if (badChars.has(key)) fill = lightRed;
        cellBox(x, y, cw, rh, fill, gridLine);
        const ch = text[c - 1] || '';
        if (ch) {
          ctx.fillStyle = badChars.has(key) || (badSeq.has(li) && c <= 6) ? '#5a0000' : fg;
          ctx.fillText(ch, x + cw / 2, y + rh / 2);
        }
      }
    }

    // 分区边界加粗
    ctx.strokeStyle = fg;
    ctx.lineWidth = 2;
    for (const col of [7, 8, 73]) {
      const x = pad + gw + (col - 1) * cw;
      ctx.beginPath();
      ctx.moveTo(x, pad);
      ctx.lineTo(x, pad + rh * (2 + state.lines.length));
      ctx.stroke();
    }

    return canvas.toDataURL('image/png');
  }

  const exportModal = document.getElementById('exportModal');
  const exportDirInput = document.getElementById('exportDir');
  const exportNameInput = document.getElementById('exportName');
  const exportStatus = document.getElementById('exportStatus');

  document.getElementById('exportBtn').addEventListener('click', function () {
    exportModal.classList.add('open');
    exportStatus.textContent = '';
  });
  document.getElementById('exportCancelBtn').addEventListener('click', function () {
    exportModal.classList.remove('open');
  });
  document.getElementById('chooseDirBtn').addEventListener('click', function () {
    exportStatus.textContent = '请在 VS Code 对话框中选择目录';
    vscode.postMessage({ type: 'chooseExportDir' });
  });
  document.getElementById('exportConfirmBtn').addEventListener('click', function () {
    try {
      const dataUrl = renderTablePng();
      exportStatus.textContent = '正在导出...';
      vscode.postMessage({
        type: 'exportPng',
        dir: exportDirInput.value.trim(),
        name: exportNameInput.value.trim(),
        data: (dataUrl.split(',')[1] || '')
      });
    } catch (err) {
      exportStatus.textContent = '导出失败：' + err.message;
    }
  });

  // ---- 校验错误悬浮提示 ----
  const tooltip = document.getElementById('tooltip');

  function hideTooltip() {
    if (tooltip) tooltip.style.display = 'none';
  }

  function showTooltip(text, e) {
    if (!tooltip || !text) return;
    tooltip.textContent = text;
    tooltip.style.display = 'block';
    const x = e.clientX + 14;
    const y = e.clientY + 14;
    const maxX = window.innerWidth - tooltip.offsetWidth - 8;
    const maxY = window.innerHeight - tooltip.offsetHeight - 8;
    tooltip.style.left = Math.max(4, Math.min(x, maxX)) + 'px';
    tooltip.style.top = Math.max(4, Math.min(y, maxY)) + 'px';
  }

  document.addEventListener('mousemove', function (e) {
    const el = e.target && e.target.closest ? e.target.closest('[data-tip]') : null;
    if (!el || !el.dataset.tip) { hideTooltip(); return; }
    showTooltip(el.dataset.tip, e);
  });
  document.addEventListener('mouseleave', hideTooltip);

  // 脚本与 message 监听器都已就绪，向扩展请求初始文档内容
  vscode.postMessage({ type: 'ready' });
})();
