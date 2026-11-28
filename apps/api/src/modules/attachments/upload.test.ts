import { describe, expect, it } from 'vitest';
import { contentDisposition } from './attachments.routes.js';
import { sanitizeFileName, sniffImage, storedMimeType } from './upload.js';

const bytes = (...values: number[]) => Buffer.from(values);

describe('sniffImage', () => {
  it.each([
    ['png', bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0), 'image/png'],
    ['jpeg', bytes(0xff, 0xd8, 0xff, 0xe0), 'image/jpeg'],
    ['gif', Buffer.from('GIF89a'), 'image/gif'],
    ['webp', Buffer.from('RIFF\u0000\u0000\u0000\u0000WEBPVP8 '), 'image/webp'],
    ['html', Buffer.from('<html>'), null],
    ['riff that is not webp', Buffer.from('RIFF\u0000\u0000\u0000\u0000WAVE'), null],
    ['empty', Buffer.alloc(0), null],
  ])('%s', (_label, head, expected) => {
    expect(sniffImage(head)).toBe(expected);
  });
});

describe('storedMimeType', () => {
  it('keeps sniffed images and downgrades claimed ones', () => {
    expect(storedMimeType('application/octet-stream', 'image/png')).toBe('image/png');
    expect(storedMimeType('image/png', null)).toBe('application/octet-stream');
    expect(storedMimeType('image/svg+xml', null)).toBe('application/octet-stream');
  });

  it('keeps well-formed declared types and drops malformed ones', () => {
    expect(storedMimeType('Application/PDF', null)).toBe('application/pdf');
    expect(storedMimeType('text/html; charset=utf-8', null)).toBe('application/octet-stream');
    expect(storedMimeType('', null)).toBe('application/octet-stream');
  });
});

describe('sanitizeFileName', () => {
  it.each([
    ['report.pdf', 'report.pdf'],
    ['../../etc/passwd', 'passwd'],
    ['C:\\Users\\me\\secret.txt', 'secret.txt'],
    ['evil\u202etxt.exe', 'eviltxt.exe'],
    ['tab\there\u0000.txt', 'tabhere.txt'],
    ['..', 'file'],
    ['   ', 'file'],
    ['x'.repeat(300), 'x'.repeat(255)],
  ])('%j → %j', (input, expected) => {
    expect(sanitizeFileName(input)).toBe(expected);
  });
});

describe('contentDisposition', () => {
  it('gives an ASCII fallback and the exact UTF-8 name', () => {
    expect(contentDisposition('naïve "plan" (v2).txt', false)).toBe(
      `attachment; filename="na_ve _plan_ (v2).txt"; filename*=UTF-8''na%C3%AFve%20%22plan%22%20%28v2%29.txt`,
    );
    expect(contentDisposition('a.png', true)).toMatch(/^inline; /);
  });
});
