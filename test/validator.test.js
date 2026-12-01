'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validate } = require('../src/validator');

// 辅助：构造“行号 + 代码”的固定格式行
function line(seq, code) {
  return (seq + '      ').slice(0, 6) + ' ' + (code || '');
}

test('合法固定格式行不产生任何错误', () => {
  const text = [
    line('00010', 'PROGRAM TEST'),
    line('00020', "WRITE(*,*) 'HELLO'"),
    line('00030', 'END')
  ].join('\n');
  const d = validate(text);
  assert.deepEqual(d.badChars, []);
  assert.deepEqual(d.badSeq, []);
  assert.equal(d.nonIncreasingSeq, null);
  assert.deepEqual(d.overflowLines, []);
});

test('规则1：不支持的字符被标出位置（默认允许小写）', () => {
  const text = line('00010', 'X = @Y#');
  const d = validate(text);
  // '@' 位于第 8+4=12 列，'#' 位于第 14 列
  assert.deepEqual(d.badChars.map(b => b.col), [12, 14]);
  assert.deepEqual(d.badChars.map(b => b.char), ['@', '#']);
});

test('规则1：严格模式下小写字母也不支持', () => {
  const d = validate(line('00010', 'x = 1'), { strictCharacterSet: true });
  assert.deepEqual(d.badChars.map(b => b.char), ['x']);
});

test('规则1：默认不校验第 73-80 列，开启后校验', () => {
  const code = 'X = 1'.padEnd(65, ' ') + '中文';
  const text = line('00010', code);
  assert.deepEqual(validate(text).badChars, []);
  assert.equal(validate(text, { checkIdentificationField: true }).badChars.length, 2);
});

test('规则2：第 1-6 列不是行号', () => {
  const d = validate('ABCDEF X = 1\n00020 X = 2');
  assert.deepEqual(d.badSeq, [0]);
});

test('规则2：整段空白的序号字段合法', () => {
  const d = validate('      X = 1');
  assert.deepEqual(d.badSeq, []);
});

test('规则3：只标出第一个非递增行号', () => {
  const text = [line('00010', 'A=1'), line('00020', 'A=2'), line('00015', 'A=3'), line('00012', 'A=4')].join('\n');
  const d = validate(text);
  assert.equal(d.nonIncreasingSeq, 2);
});

test('规则3：行号相等也算非递增', () => {
  const text = [line('00010', 'A=1'), line('00010', 'A=2')].join('\n');
  assert.equal(validate(text).nonIncreasingSeq, 1);
});

test('规则4：超过 80 列与续行标记', () => {
  const longLine = '       ' + 'X'.repeat(85); // 前 7 列留空，避免被识别为续行
  const continued = line('00020', 'X') + '\n      00030 CONT';
  const d = validate(longLine + '\n' + continued);
  assert.deepEqual(d.overflowLines, [0]);
  assert.deepEqual(d.continuations, [2]);
});
