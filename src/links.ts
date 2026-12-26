/** Bookmark and calendar address rules. */

const HOSTNAME = /^(?:[a-z\d_](?:[a-z\d_-]*[a-z\d_])?)(?:\.[a-z\d_](?:[a-z\d_-]*[a-z\d_])?)*\.?$/;

/** Returns a full http(s) address, or null if the text isn't one. */
export function normaliseBookmarkUrl(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  const hasScheme = /^[a-z][a-z\d+.-]*:/i.test(trimmed);
  // "localhost:3000" and "example.com:8080/x" look like schemes but are a host and port.
  const hostAndPort = /^[^\s/:@]+:\d+(?:[/?#]|$)/.test(trimmed);
  const explicit = hasScheme && !hostAndPort;
  if (explicit && !/^https?:\/\//i.test(trimmed)) return null;
  let url: URL;
  try {
    url = new URL(explicit ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }
  const host = url.hostname;
  const isIpv6 = host.startsWith('[');
  if (!isIpv6 && !HOSTNAME.test(host)) return null;
  // A bare word is more likely a typo than an address, unless the scheme was typed out.
  if (!explicit && !isIpv6 && !host.includes('.') && host !== 'localhost') return null;
  return url.href;
}

export function defaultBookmarkName(url: string): string {
  return new URL(url).hostname.replace(/^www\./, '');
}

export type CalendarLink = { url: string } | { problem: string };

export function checkCalendarLink(text: string): CalendarLink {
  const trimmed = text.trim();
  let url: URL;
  try {
    url = new URL(trimmed.replace(/^webcals?:\/\//i, 'https://'));
  } catch {
    return { problem: `"${trimmed}" isn't a full link. Calendar links start with https:// or webcal://.` };
  }
  if (url.protocol !== 'https:') {
    return { problem: `The link for ${url.hostname || 'this calendar'} must start with https:// or webcal://.` };
  }
  if (/(^|\.)(outlook|office|office365|live)\.com$/.test(url.hostname) && /\.html?$/i.test(url.pathname)) {
    return {
      problem:
        'That is Outlook\'s HTML link, which only shows a web page. Copy the ICS link next to it, which ends in ".ics".',
    };
  }
  if (url.hostname === 'calendar.google.com' && !url.pathname.startsWith('/calendar/ical/')) {
    return {
      problem:
        'That is a link to a Google Calendar web page. Copy the "Secret address in iCal format" instead, which ends in ".ics".',
    };
  }
  return { url: url.href };
}

/** The host permission needed to read an address. Match patterns can't include a port. */
export function originPattern(url: string): string {
  return `https://${new URL(url).hostname}/*`;
}
