# Focus Tab

A calm new tab page for Firefox 140 and later. It has a search box for Claude, ChatGPT, Gemini or Google, and shows your next meeting, the next 90 minutes, a focus timer and today's Todoist tasks.

Your Todoist token is only ever sent to `api.todoist.com`. Calendars are fetched straight from the links you give. Searches go only to the site you pick. Everything is stored in your Firefox profile, unencrypted, and there is no other server.

## Set up Firefox from scratch

### 1. Build it

You need Node 22.12 or later.

```sh
npm install
npm run build
```

The finished add-on is in `dist/`.

### 2. Install it

**To try it out**, until Firefox restarts:

1. Open `about:debugging#/runtime/this-firefox`.
2. Choose **Load Temporary Add-on** and pick `dist/manifest.json`.

**To keep it, in any Firefox**, have Mozilla sign it. "Unlisted" means it is signed for your own use and doesn't appear on the add-ons site.

1. Sign in at [addons.mozilla.org](https://addons.mozilla.org/developers/addon/api/key/) and create API credentials.
2. Run this with your own values. It uploads the built add-on to Mozilla. Your Todoist token and settings are not part of it.

   ```sh
   export WEB_EXT_API_KEY="user:12345:67"
   export WEB_EXT_API_SECRET="..."
   npm run sign
   ```

3. Open `about:addons`, choose the gear, **Install Add-on From File**, and pick the `.xpi` in `web-ext-artifacts/`.

Mozilla signs each version number once, so raise `version` in `public/manifest.json` before signing again. If you fork this, also change the `id` there: an id belongs to the account that first signs it.

**To keep it without signing**, use Firefox Developer Edition, Nightly or ESR. Ordinary Firefox ignores this setting.

1. In `about:config`, set `xpinstall.signatures.required` to `false`.
2. Run `npm run build`, then install `focus-tab.xpi` from your Windows Documents folder as in step 3 above.

### 3. Let it be your new tab page

Open a new tab. Firefox says that an extension has changed the page: choose **Keep changes**.

To use it as your homepage too:

1. Open `about:debugging#/runtime/this-firefox` and copy Focus Tab's **Internal UUID**.
2. In Firefox's settings, open **Home**, choose **Custom URLs** for the homepage, and enter `moz-extension://<internal UUID>/index.html`.

The UUID is different in every Firefox profile.

### 4. Connect your accounts

Choose **Settings** at the top right of the page.

| What | Where to find it |
| --- | --- |
| Todoist token | Todoist: Settings, Integrations, Developer, API token |
| Google Calendar link | Google Calendar on the web: Settings, your calendar, Integrate calendar, **Secret address in iCal format** |
| Outlook link | Outlook on the web: Settings, Calendar, Shared calendars, Publish a calendar, then the **ICS** link (not HTML) |

When you save a calendar link, Firefox asks whether Focus Tab may access that site. Choose **Allow**. You can review this later in `about:addons`, Focus Tab, **Permissions**.

Treat the token and calendar links like passwords: anyone who has one can use it.

If your employer blocks publishing a calendar, add your weekly slots under **Regular meetings**.

### 5. Choose where to search

New tabs open with the cursor in the search box: type and press Enter. Under **Settings**, **Search**, choose whether it starts on Claude, ChatGPT, Gemini or Google. The choices under the box change it for one search.

Sign in to the chat sites first. Focus Tab sends the prompt for you, so you don't need a userscript. It only sends what you typed in Focus Tab, never a prompt in a link from another site.

### 6. Allow notifications

The timer tells you when a session or break ends through your system's notifications. If none appear, check that Firefox may send them and that do not disturb is off:

- **Windows:** Settings, System, Notifications
- **macOS:** System Settings, Notifications, Firefox
- **Linux:** your desktop's notification settings

## Develop

| Command | What it does |
| --- | --- |
| `npm run watch` | Rebuild `dist/` on every change. Reload the add-on in `about:debugging` to see it. |
| `npm run typecheck` | Check types |
| `npm test` | Run the unit tests in the Europe/London time zone |
| `npm run build` | Check types, build `dist/`, and put a copy and an installable `focus-tab.xpi` in `C:\Users\John\Documents` |
| `npm run lint:ext` | Check `dist/` against Mozilla's rules |
| `FIREFOX=/path/to/firefox npm run bench -- new=focus-tab.xpi old=old.xpi` | Time new tabs in a headless Firefox with a throwaway profile, comparing builds |
| `npm run package` | Build a `.zip` in `web-ext-artifacts/` |
| `npm run sign` | Build and have Mozilla sign it as unlisted |

`lint:ext` should report no errors. Its one warning is expected: it says that Firefox for Android needs version 142, which this add-on doesn't target.

## How the code fits together

There are two pages and a content script. The pages talk almost entirely through `browser.storage.local`. A tab writes a change, and every open tab and the background page hear about it from `storage.onChanged`.

- **The new tab page** (`index.html`, `src/ui/`) is plain HTML and TypeScript with no framework. `index.html` holds everything that doesn't change, `page.ts` fills in the rest, and `vite.config.ts` puts them together as one page and one script. It shows what is in storage, changes the timer when you click, and talks to Todoist.
- **The background page** (`background.html`, `src/background.ts`) ends timer phases, fetches calendars and confirms which prompts were typed in Focus Tab. There is only one, so you get one notification however many tabs are open. Firefox unloads it when idle and an alarm wakes it.
- **The content script** (`src/sendPrompt.ts`) runs on the chat sites when they open with `?q=`, and presses Send. If a site changes its page and prompts stop sending, update its selectors there.

The rules live in plain functions with no browser calls, which is what the tests cover:

| File in `src/` | Holds |
| --- | --- |
| `pomodoro.ts` | Timer transitions. A running timer stores its end time, a paused one stores the time left. |
| `tasks.ts` | Sorting, due labels, Markdown stripping, project tabs |
| `calendar.ts` | iCalendar parsing, repeats, time zones, join links, keeping old events when a feed fails |
| `meetings.ts` | Turning weekly slots into events |
| `agenda.ts` | Current and next events, clashes, timeline rows |
| `search.ts` | Search engines, their addresses, and how long a typed prompt stays valid |
| `links.ts` | Rules for bookmark addresses and calendar links |
| `time.ts` | Wording for times and durations |

`todoist.ts` is the Todoist client, and `storage.ts` reads settings over their defaults so ones saved by older versions still work.

Five details are easy to break:

- Firefox only allows `permissions.request` straight from a click. In `SettingsPanel.tsx`, nothing may be awaited before it.
- A task list that was loading while you ticked or added something is out of date, so `useTodoist.ts` discards it. `tasks.editedAt` lets tabs notice each other's changes.
- `sendPrompt.ts` must build to one file with no imports, because content scripts can't load modules. Import only types there.
- New tabs draw before `browser.storage` can answer, from a copy that `storage.ts` keeps in `localStorage`. Save through `write()` so the copy keeps up.
- `page.ts` runs before anything appears. Until the first draw it must not focus anything, measure anything or call `browser.*`, which together cost more than drawing does. Run `npm run bench` after changing it.
- Firefox keeps the cursor in the address bar of a new tab, so `takeFocus.ts` swaps that tab for one the add-on opens. The page must draw before the swap, and the new tab must load in the background, or every new tab takes twice as long to appear. Tabs opened in a container aren't swapped and start in the address bar.
