'use strict';

// FORTRAN 77 固定格式（按需求定义：1-6 行号、7 续行、8-72 代码、73-80 注释/序号）
const TOTAL_COLUMNS = 80;
const SEQ_END = 6;
const CONT_COL = 7;
const CODE_START = 8;
const CODE_END = 72;
const ID_START = 73;
const ID_END = 80;

const ZONES = [
  { id: 'seq', label: '行号', start: 1, end: SEQ_END },
  { id: 'cont', label: '续', start: CONT_COL, end: CONT_COL },
  { id: 'code', label: '代码', start: CODE_START, end: CODE_END },
  { id: 'id', label: '注释/序号', start: ID_START, end: ID_END }
];

// ANSI FORTRAN 77 字符集：A-Z、0-9 以及 13 个特殊字符（含空格）。
const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const DIGITS = '0123456789';
const SPECIAL = "=+-*/(),.':$ ";

function allowedCharacterSet(options = {}) {
  const set = new Set([...(UPPER + DIGITS + SPECIAL)]);
  if (!options.strictCharacterSet) {
    for (const ch of LOWER) set.add(ch);
  }
  return set;
}

function zoneOfColumn(col) {
  return ZONES.find(z => col >= z.start && col <= z.end) || null;
}

module.exports = {
  TOTAL_COLUMNS,
  SEQ_END,
  CONT_COL,
  CODE_START,
  CODE_END,
  ID_START,
  ID_END,
  ZONES,
  UPPER,
  LOWER,
  DIGITS,
  SPECIAL,
  allowedCharacterSet,
  zoneOfColumn
};
