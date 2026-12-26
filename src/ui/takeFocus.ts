/**
 * Firefox puts the cursor in the address bar of a new tab, whatever the page focuses. It doesn't do
 * that to a tab an add-on opens, so the first page swaps its tab for one of those.
 */

/** Holds the id of the tab being replaced. localStorage, because the new page must read it at once. */
const REPLACING = 'replacingTab';

/** True if this tab is about to be replaced, so there is no point drawing the page. */
export async function takeFocus(): Promise<boolean> {
  const replaced = localStorage.getItem(REPLACING);
  if (replaced !== null) {
    localStorage.removeItem(REPLACING);
    closeOnceBlank(Number(replaced)).catch((error: unknown) => console.error(error));
    return false;
  }
  // Reloading, going back, or the Home button in a used tab: keep the tab and its history.
  const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  if (entry?.type !== 'navigate' || history.length > 1) return false;
  try {
    const tab = await browser.tabs.getCurrent();
    if (tab?.id === undefined || !tab.active) return false;
    // Opening a tab in a container needs the cookies permission, and swapping would lose the container.
    if (tab.cookieStoreId?.startsWith('firefox-container-')) return false;
    localStorage.setItem(REPLACING, String(tab.id));
    await browser.tabs.create({ url: location.pathname, windowId: tab.windowId, index: tab.index + 1, pinned: tab.pinned });
  } catch (error) {
    // The page still works, with the cursor in the address bar.
    localStorage.removeItem(REPLACING);
    console.error(error);
    return false;
  }
  // Firefox leaves blank tabs out of Reopen Closed Tab.
  location.replace('about:blank');
  return true;
}

async function closeOnceBlank(id: number): Promise<void> {
  const page = location.origin + location.pathname;
  for (let tries = 0; tries < 50 && (await browser.tabs.get(id)).url === page; tries++) {
    await new Promise((done) => setTimeout(done, 20));
  }
  await browser.tabs.remove(id);
}
