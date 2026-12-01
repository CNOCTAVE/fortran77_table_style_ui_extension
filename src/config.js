'use strict';

const vscode = require('vscode');

function optionsFor(uri) {
  const cfg = vscode.workspace.getConfiguration('fortran77', uri || null);
  return {
    strictCharacterSet: cfg.get('strictCharacterSet', false),
    checkIdentificationField: cfg.get('checkIdentificationField', false)
  };
}

function isFixedFormDocument(doc) {
  if (doc.uri.scheme !== 'file' && doc.uri.scheme !== 'untitled') return false;
  if (/\.(f|for|f77|ftn|F|FOR|F77|FTN)$/.test(doc.uri.fsPath)) return true;
  return /(fortran|f77)/i.test(doc.languageId || '');
}

module.exports = { optionsFor, isFixedFormDocument };
