import { describe, expect, it } from 'vitest';
import { checkCalendarLink, defaultBookmarkName, normaliseBookmarkUrl, originPattern } from '../src/links';

describe('bookmark addresses', () => {
  it.each([
    ['github.com/x', 'https://github.com/x'],
    ['  http://example.com ', 'http://example.com/'],
    ['HTTPS://Example.com/A', 'https://example.com/A'],
    ['example.com:8080/x', 'https://example.com:8080/x'],
    ['localhost:3000', 'https://localhost:3000/'],
    ['http://intranet/wiki', 'http://intranet/wiki'],
    ['http://192.168.1.1', 'http://192.168.1.1/'],
    ['bücher.example', 'https://xn--bcher-kva.example/'],
  ])('accepts %s', (input, output) => expect(normaliseBookmarkUrl(input)).toBe(output));

  it.each(['', 'github', 'javascript:alert(1)', 'JavaScript:alert(1)//example.com', 'data:text/html,x', 'file:///etc/passwd', 'about:config', 'mailto:a@example.com', 'https://', 'https://.', 'https://..com', 'two words.com', 'ftp://example.com'])(
    'rejects "%s"',
    (input) => expect(normaliseBookmarkUrl(input)).toBeNull(),
  );

  it('names a bookmark after its host', () => {
    expect(defaultBookmarkName('https://www.example.com/a')).toBe('example.com');
    expect(defaultBookmarkName('https://docs.example.com/')).toBe('docs.example.com');
  });
});

describe('calendar links', () => {
  const problem = (text: string) => (checkCalendarLink(text) as { problem: string }).problem;
  it('turns webcal into https', () => {
    expect(checkCalendarLink('webcal://example.com/a.ics')).toEqual({ url: 'https://example.com/a.ics' });
  });
  it('explains the common wrong links', () => {
    expect(problem('https://outlook.office365.com/owa/calendar/x/calendar.html')).toContain('ICS link');
    expect(problem('https://calendar.google.com/calendar/u/0?cid=abc')).toContain('Secret address');
    expect(problem('http://example.com/a.ics')).toContain('https://');
    expect(problem('nonsense')).toContain('full link');
  });
  it('asks for access to just that host', () => {
    expect(originPattern('https://example.com:8443/a.ics')).toBe('https://example.com/*');
  });
});
