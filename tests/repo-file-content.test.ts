import { expect, test } from 'bun:test';

import {
  decodeRepoFileBase64,
  decodeRepoFileText,
  formatRepoFileSize,
  isBinaryRepoFile,
  repoFileExtension,
  resolveRepoFileLanguage,
} from '../app/utils/repoFileContent';

test('decodes GitHub base64 file bytes and rejects a payload that is not base64', () => {
  expect([...decodeRepoFileBase64('aGVsbG8Kd29ybGQ=')]).toEqual([
    104, 101, 108, 108, 111, 10, 119, 111, 114, 108, 100,
  ]);
  expect(decodeRepoFileText(decodeRepoFileBase64('aGVsbG8Kd29ybGQ='))).toBe('hello\nworld');
  expect([...decodeRepoFileBase64('***')]).toEqual([]);
  expect([...decodeRepoFileBase64('')]).toEqual([]);
  expect(decodeRepoFileText(new Uint8Array())).toBe('');
});

test('treats a NUL in the first 8000 bytes as binary and ignores one past that window', () => {
  expect(isBinaryRepoFile(Uint8Array.of(65, 0, 66))).toBe(true);
  expect(isBinaryRepoFile(Uint8Array.of(65, 66))).toBe(false);
  expect(isBinaryRepoFile(new Uint8Array())).toBe(false);

  const atWindowEnd = new Uint8Array(8000);
  atWindowEnd[7999] = 0;
  expect(isBinaryRepoFile(atWindowEnd)).toBe(true);

  const pastWindow = new Uint8Array(8001);
  pastWindow.fill(1);
  pastWindow[8000] = 0;
  expect(isBinaryRepoFile(pastWindow)).toBe(false);
});

test('formats file sizes in bytes, kilobytes, and megabytes', () => {
  expect(formatRepoFileSize(0)).toBe('0 B');
  expect(formatRepoFileSize(512)).toBe('512 B');
  expect(formatRepoFileSize(1024)).toBe('1.0 KB');
  expect(formatRepoFileSize(1536)).toBe('1.5 KB');
  expect(formatRepoFileSize(1024 * 1024)).toBe('1.0 MB');
  expect(formatRepoFileSize(2.5 * 1024 * 1024)).toBe('2.5 MB');
});

test('reads the lowercase extension a path contributes to language resolution', () => {
  expect(repoFileExtension('src/App.TS')).toBe('ts');
  expect(repoFileExtension('Makefile')).toBe('');
  expect(repoFileExtension('a.b.c')).toBe('c');
  expect(repoFileExtension('')).toBe('');
});

test('maps a file extension to a highlighter language', () => {
  expect(resolveRepoFileLanguage('ts')).toBe('typescript');
  expect(resolveRepoFileLanguage('TS')).toBe('typescript');
  expect(resolveRepoFileLanguage('yml')).toBe('yaml');
  expect(resolveRepoFileLanguage('h')).toBe('c');
  expect(resolveRepoFileLanguage('dockerfile')).toBe('dockerfile');
  expect(resolveRepoFileLanguage('unknown')).toBe('text');
  expect(resolveRepoFileLanguage('')).toBe('text');
});
