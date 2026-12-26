/** Where the search box can send what you type. */
import type { SearchEngine } from './types';

interface Engine {
  id: SearchEngine;
  name: string;
  /** The page to open, without the query. */
  page: string;
  /** Chat sites only fill in a prompt from the address, so sendPrompt.ts has to send it. */
  chat: boolean;
}

export const ENGINES: readonly Engine[] = [
  { id: 'claude', name: 'Claude', page: 'https://claude.ai/new', chat: true },
  { id: 'chatgpt', name: 'ChatGPT', page: 'https://chatgpt.com/', chat: true },
  { id: 'gemini', name: 'Gemini', page: 'https://gemini.google.com/app', chat: true },
  { id: 'google', name: 'Google', page: 'https://www.google.com/search', chat: false },
];

/** Falls back to Google, so an engine that is later removed doesn't break saved settings. */
export function findEngine(id: SearchEngine): Engine {
  return ENGINES.find((e) => e.id === id) ?? ENGINES[ENGINES.length - 1]!;
}

export function searchUrl(engine: Engine, text: string): string {
  const url = new URL(engine.page);
  url.searchParams.set('q', text);
  return url.href;
}

/** Long enough for a slow page, short enough that a forgotten prompt can't be sent much later. */
const PROMPT_MAX_AGE = 2 * 60_000;

/** Session storage key that marks a prompt as typed here, not in a link from some website. */
export function promptKey(host: string, text: string): string {
  return `prompt:${host}:${text}`;
}

export function isFreshPrompt(typedAt: unknown, now: number): boolean {
  return typeof typedAt === 'number' && typedAt <= now && now - typedAt <= PROMPT_MAX_AGE;
}
