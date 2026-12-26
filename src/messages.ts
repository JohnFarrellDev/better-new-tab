import { MINUTE } from './time';

/** Sent by a visible tab to ask the background page to refresh calendars. */
export const REFRESH_CALENDARS = 'refresh-calendars';

const CALENDAR_MAX_AGE = 5 * MINUTE;

export function isStale(fetchedAt: number, now: number): boolean {
  // A time in the future means the computer's clock was put back.
  return now - fetchedAt > CALENDAR_MAX_AGE || fetchedAt > now;
}

/** Sent by sendPrompt.ts to ask whether a prompt was typed in Focus Tab. Each one is only confirmed once. */
export interface ClaimPrompt {
  type: 'claim-prompt';
  host: string;
  prompt: string;
}

export function isClaimPrompt(message: unknown): message is ClaimPrompt {
  return typeof message === 'object' && message !== null && 'type' in message && message.type === 'claim-prompt';
}
