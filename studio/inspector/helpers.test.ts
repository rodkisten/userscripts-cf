import { describe, expect, it } from 'vitest';
import { decodeBase64Utf8, encodeBase64UrlUtf8, detectLanguage, safeHttpUrl, referencesFor } from './helpers';
describe('workspace helpers', () => {
  it('roundtrips Unicode', () => expect(decodeBase64Utf8(encodeBase64UrlUtf8('🌻 código'))).toBe('🌻 código'));
  it('detects JSON and HTML', () => { expect(detectLanguage('{"a":1}')).toBe('json'); expect(detectLanguage('<div>ok</div>')).toBe('html'); });
  it('rejects non-http URLs', () => expect(safeHttpUrl('javascript:alert(1)', 'https://example.com')).toBeNull());
  it('discovers relative imports', () => expect(referencesFor({content:'import "./a.js"',name:'index.js',lang:'javascript',url:'https://example.com/index.js'}, '', 'https://example.com').map(x=>x.url)).toEqual(['https://example.com/a.js']));
});
