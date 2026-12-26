/**
 * Runs on the chat sites when they open with ?q=..., and sends the prompt if it was typed in Focus Tab.
 *
 * Any website can link to these addresses, so the background page is asked first. Prompts it doesn't
 * know are left alone. This is a content script: it can only import types.
 */
import type { ClaimPrompt } from './messages';

interface Site {
  editor: string;
  send: string;
  /** How long the site gets to fill in the prompt itself before this does it. */
  fillsWithin: number;
  /** True once the prompt has gone, so it is never sent twice. */
  sent: () => boolean;
}

const SITES: Record<string, Site> = {
  'claude.ai': {
    editor: '[data-testid="chat-input"][contenteditable="true"], .ProseMirror[contenteditable="true"]',
    send: 'button[aria-label="Send message" i]',
    fillsWithin: 3000,
    sent: () => location.pathname.startsWith('/chat/'),
  },
  'chatgpt.com': {
    editor: '#prompt-textarea[contenteditable="true"]',
    send: '#composer-submit-button, button[data-testid="send-button"]',
    fillsWithin: 3000,
    // Signed out, chats are at /uc/.
    sent: () => /^\/u?c\//.test(location.pathname) || document.querySelector('[data-message-author-role="user"]') !== null,
  },
  'gemini.google.com': {
    editor: 'rich-textarea .ql-editor[contenteditable="true"]',
    send: 'button.send-button, .send-button button, input-area-v2 button[aria-label="Send message"]',
    fillsWithin: 0,
    sent: () => /\/app\/\w+/.test(location.pathname) || document.querySelector('user-query') !== null,
  },
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor<T>(check: () => T, timeout: number): Promise<T | null> {
  const deadline = Date.now() + timeout;
  do {
    const result = check();
    if (result) return result;
    await sleep(100);
  } while (Date.now() < deadline);
  return null;
}

async function sendPrompt(site: Site, prompt: string): Promise<void> {
  const getEditor = () => document.querySelector<HTMLElement>(site.editor);
  // Only the start, ignoring whitespace: a site may turn part of the prompt into a link or chip.
  const normalise = (text: string) => text.replace(/\s+/g, '');
  const start = normalise(prompt).slice(0, 20);
  const isFilled = () => normalise(getEditor()?.textContent ?? '').startsWith(start);

  const fill = (editor: HTMLElement) => {
    editor.focus();
    getSelection()?.selectAllChildren(editor);
    document.execCommand('insertText', false, prompt);
    if (isFilled()) return;
    const paragraph = document.createElement('p');
    paragraph.textContent = prompt;
    editor.replaceChildren(paragraph);
    editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
  };

  const getSendButton = () =>
    [...document.querySelectorAll<HTMLButtonElement>(site.send)].find(
      (button) =>
        !button.disabled &&
        button.getAttribute('aria-disabled') !== 'true' &&
        !button.classList.contains('stop') &&
        button.getClientRects().length > 0,
    );

  // Not there if you need to sign in first.
  if (!(await waitFor(getEditor, 30_000))) return;
  const claim: ClaimPrompt = { type: 'claim-prompt', host: location.hostname, prompt };
  if (!(await browser.runtime.sendMessage(claim))) return;

  await waitFor(() => isFilled() || site.sent(), site.fillsWithin);
  // The site can redraw its box while it starts up, so make sure the text sticks.
  for (let attempt = 0; attempt < 10; attempt++) {
    if (site.sent()) return;
    const editor = getEditor();
    if (editor && !isFilled()) fill(editor);
    await sleep(400);
    if (isFilled()) break;
  }

  const button = await waitFor(getSendButton, 5000);
  if (site.sent() || !isFilled()) return;
  if (button) {
    button.click();
    if (await waitFor(() => site.sent() || !isFilled(), 3000)) return;
  }
  // The button wasn't found or did nothing.
  getEditor()?.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }),
  );
}

// Read now, before the site can drop it from the address.
const typed = new URLSearchParams(location.search).get('q')?.trim();
const here = SITES[location.hostname];
if (typed && here) sendPrompt(here, typed).catch((error: unknown) => console.error('Focus Tab could not send the prompt', error));
