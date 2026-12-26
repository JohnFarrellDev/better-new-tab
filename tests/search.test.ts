import { describe, expect, it } from 'vitest';
import { isClaimPrompt } from '../src/messages';
import { ENGINES, findEngine, isFreshPrompt, searchUrl } from '../src/search';
import { withDefaults } from '../src/storage';
import type { SearchEngine } from '../src/types';

describe('search', () => {
  it.each([
    ['claude', 'https://claude.ai/new?q='],
    ['chatgpt', 'https://chatgpt.com/?q='],
    ['gemini', 'https://gemini.google.com/app?q='],
    ['google', 'https://www.google.com/search?q='],
  ] as const)('opens %s', (id, start) => {
    const url = searchUrl(findEngine(id), 'a & b? #1 50% + ü');
    expect(url.startsWith(start)).toBe(true);
    expect(new URL(url).searchParams.get('q')).toBe('a & b? #1 50% + ü');
  });

  it('uses Google for settings with no engine, or an unknown one', () => {
    expect(withDefaults('settings', { focusMin: 30 }).searchEngine).toBe('google');
    expect(findEngine('altavista' as SearchEngine).id).toBe('google');
    expect(new Set(ENGINES.map((e) => e.id)).size).toBe(ENGINES.length);
  });

  it('only sends prompts typed in the last two minutes', () => {
    expect(isFreshPrompt(1000, 1000)).toBe(true);
    expect(isFreshPrompt(1000, 121_000)).toBe(true);
    expect(isFreshPrompt(1000, 121_001)).toBe(false);
    expect(isFreshPrompt(2000, 1000)).toBe(false);
    expect(isFreshPrompt(undefined, 1000)).toBe(false);
  });

  it('tells claims from other messages', () => {
    expect(isClaimPrompt({ type: 'claim-prompt', host: 'claude.ai', prompt: 'x' })).toBe(true);
    expect(isClaimPrompt('refresh-calendars')).toBe(false);
    expect(isClaimPrompt(null)).toBe(false);
  });
});
