'use strict';

const { allowedCharacterSet, TOTAL_COLUMNS, CODE_END, SEQ_END, CONT_COL } = require('./fortran77');

/**
 * 校验 FORTRAN 77 固定格式文本。返回纯数据，不依赖 VS Code API，
 * 便于在 webview 与 Problems 面板之间共用，也便于单元测试。
 *
 * 规则：
 *  1. 第 1-72 列出现 FORTRAN 77 字符集之外的字符 -> badChars（字符浅红，所在行列深红）
 *  2. 第 1-6 列不是合法行号（空白或纯数字） -> badSeq（行号浅红，整行深红）
 *  3. 行号非严格递增 -> nonIncreasingSeq（仅第一个，行号浅红，整行深红）
 *  4. 其它：超长行、续行标记等
 */
function validate(text, options = {}) {
  const allowed = allowedCharacterSet(options);
  const charCheckEnd = options.checkIdentificationField ? TOTAL_COLUMNS : CODE_END;

  const result = {
    badChars: [],        // { line, col, char } —— col 为 1 起始的列号
    badSeq: [],          // line 索引数组
    nonIncreasingSeq: null, // line 索引或 null
    overflowLines: [],   // 超过 80 列的行索引
    continuations: []    // 第 7 列非空的“续行”行索引（提示信息）
  };

  const lines = String(text).split(/\r?\n/);
  let previousSeq = null;
  let foundNonIncreasing = false;

  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];

    // 规则 1：字符集校验（默认不含 73-80 注释区）
    const limit = Math.min(line.length, charCheckEnd);
    for (let i = 0; i < limit; i++) {
      if (!allowed.has(line[i])) {
        result.badChars.push({ line: li, col: i + 1, char: line[i] });
      }
    }

    // 规则 4a：超过固定格式 80 列
    if (line.length > TOTAL_COLUMNS) {
      result.overflowLines.push(li);
    }

    // 规则 2：第 1-6 列必须是行号（整段空白或 1~6 位数字）
    const seqField = (line.slice(0, SEQ_END) + ' '.repeat(SEQ_END)).slice(0, SEQ_END);
    const trimmed = seqField.trim();
    const isNumber = /^\d{1,6}$/.test(trimmed);
    if (trimmed !== '' && !isNumber) {
      result.badSeq.push(li);
    }

    // 规则 3：行号严格递增，且只标记第一个非递增的行号
    if (isNumber) {
      const value = parseInt(trimmed, 10);
      if (!foundNonIncreasing && previousSeq !== null && value <= previousSeq) {
        result.nonIncreasingSeq = li;
        foundNonIncreasing = true;
      }
      previousSeq = value;
    }

    // 规则 4b：第 7 列非空表示续行
    if (line[CONT_COL - 1] && line[CONT_COL - 1] !== ' ') {
      result.continuations.push(li);
    }
  }

  return result;
}

module.exports = { validate };
