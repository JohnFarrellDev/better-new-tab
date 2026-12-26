/**
 * Firefox puts the cursor in the address bar of a new tab, whatever the page focuses. It doesn't do
 * that to a tab an add-on opens, so the first page swaps its tab for one of those. The new tab loads
 * out of sight while the first stays on screen, so the swap doesn't delay what you see.
 */

/** Holds the id of the tab being replaced. localStorage, because the new page must read it at once. */
const REPLACING = 'replacingTab';

/** Call once the page is drawn, because loading the other tab would hold that up. `focus` puts the cursor where it belongs. */
export async function takeFocus(focus: () => void): Promise<void> {
  focus();
  const replaced = localStorage.getItem(REPLACING);
  if (replaced !== null) {
    localStorage.removeItem(REPLACING);
    return replace(Number(replaced), focus);
  }
  // Reloading, going back, or the Home button in a used tab: keep the tab and its history.
  const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  if (entry?.type !== 'navigate' || history.length > 1) return;
  const tab = await browser.tabs.getCurrent();
  if (tab?.id === undefined || !tab.active) return;
  // Opening a tab in a container needs the cookies permission, and swapping would lose the container.
  if (tab.cookieStoreId?.startsWith('firefox-container-')) return;
  localStorage.setItem(REPLACING, String(tab.id));
  try {
    await browser.tabs.create({ url: location.pathname, active: false, windowId: tab.windowId, index: tab.index + 1, pinned: tab.pinned });
  } catch (error) {
    // The page still works, with the cursor in the address bar.
    localStorage.removeItem(REPLACING);
    throw error;
  }
}

/** Show this tab in place of the one that opened it. */
async function replace(id: number, focus: () => void): Promise<void> {
  const page = location.origin + location.pathname;
  const [self, old] = await Promise.all([browser.tabs.getCurrent(), browser.tabs.get(id).catch(() => null)]);
  if (self?.id === undefined) return;
  // Already closed, left for another tab, or gone to another page: this tab isn't wanted.
  if (!old?.active || old.url !== page) return browser.tabs.remove(self.id);
  await browser.tabs.update(self.id, { active: true });
  // Firefox can drop focus that was set while the tab was hidden.
  focus();
  // Firefox leaves blank tabs out of Reopen Closed Tab.
  await browser.tabs.update(id, { url: 'about:blank', loadReplace: true });
  for (let tries = 0; tries < 50 && (await browser.tabs.get(id)).url === page; tries++) {
    await new Promise((done) => setTimeout(done, 20));
  }
  await browser.tabs.remove(id);
}
