# North / «Север» interface refresh

The messenger's visual system lives in `client/src/styles/redesign.css`, imported after feature styles. It covers shared navigation, chat rows, messages, composer, profiles, settings, forms, authentication, menus and dialogs. Bank, support, admin and other utility screens inherit the shared tokens and controls; embedded games and media canvases retain their content-specific rendering.

- New accounts default to dark mode and the «Север» theme. Its dark phone palette uses violet accents at widths up to 767px.
- Existing explicit theme and color choices are preserved. Select «Север» in Profile → Appearance to use the reference wallpaper and accent.
- Desktop navigation uses the existing folder/account/badge logic inside a collapsible menu; mobile keeps the bottom tab bar and swipe gestures.
- The desktop settings frame becomes full-width on smaller displays. Form fields are single-column on phones; dialogs keep their bottom-sheet behavior.
- Light mode, safe-area insets, keyboard focus, Escape dismissal and reduced motion are supported.

## Verification

```sh
npm ci
npm run typecheck
npm run build -w client
```

Browser smoke test (fixture API, not an end-to-end backend test): install Playwright without saving it to project dependencies, install its Chromium, start `npm run dev -w client`, then run:

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node scripts/redesign-smoke.mjs
```

`SMOKE_URL` optionally changes the default localhost test URL; `CHROMIUM_PATH` selects an existing Chromium executable. System browser libraries must be installed in the test environment.

Start a fresh Vite process after editing sources and keep sources unchanged during the
fixture smoke runs. Some checks import the store directly to select screens; Vite HMR
can leave timestamped module URLs in the running app, creating a second store for an
untimestamped test import. A timeout after a direct store action in that situation is a
test setup problem: restart Vite and rerun the same assertions.

The smoke script checks chat layout at 320, 390, 768, 1024 and 1568px; menu opening/Escape dismissal; settings sections; profile rendering; theme switching; document horizontal overflow; and uncaught browser errors. It does not validate message delivery, calls, payments or persistence against a real server.

Verification on 2026-11-12 passed all workspace typechecks, the complete production build (client, documentation, SDK packaging and compression), all 346 server tests and the fixture browser smoke checks. The messaging tools smoke also uses a real isolated SQLite backend and two browser contexts, with only external email and AI providers mocked.

## Mobile polish follow-up

- The mobile chat header combines search and actions above a horizontally scrollable row of folders and quick filters. The navigation bar hides while the search input is focused.
- MainPage tracks VisualViewport height and vertical offset on phones. The first banner or header clears the top inset, and the composer is capped relative to the visible height. The redesign smoke test simulates viewport changes with a multiline draft. Check native keyboard dismissal and returning from a conversation on iOS separately.

- The four mobile tabs float above the list. TabBar measures its own height with ResizeObserver and sets --island-height on the sidebar. Scroll padding and trailing space keep the last row reachable above the device safe area.
- The glass fill and blur use --glass-fill and --glass-blur in redesign.css. Auto mode respects reduced transparency. Appearance can explicitly select glass or solid panels on this device. Browsers without backdrop-filter always use solid panels. Check the context menu over colorful avatars in both themes.
- Compound fields use a single external focus ring; the inner input no longer draws its own outline. Keyboard focus is retained on other controls.
- Appearance → «Разноцветные иконки» controls `Prefs.colorfulIcons` (boolean, off by default), persisted by the existing preferences API. Section icon colors are semantic and independent of the selected chat theme.
- On phones, a rightward swipe returns settings subpages to their parent, top-level sections to chats, nested group profiles to group info, and closes shared dialogs/context menus. Form inputs, toggles, sliders, media controls and horizontally scrolling regions retain their own gestures. Short swipes snap back; vertical scroll is not intercepted.
- Pending back callbacks and animation frames are cancelled when a screen changes/unmounts. A completed drag suppresses accidental click-through.

The fixture smoke test now includes real Chromium touch-event dispatch, persisted icon preference round-trips, compound-input focus styling, navigation padding, short/vertical/input gestures and cancellation during a screen change. This is not a replacement for testing Safari's native edge navigation on an iPhone.

## Logo concepts, coin-transfer confirmation and sticker metadata

Run `node scripts/generate-logo-concepts.mjs` to regenerate three standalone SVG concepts and the self-contained comparison page at `client/public/brand-concepts/index.html`. All are code-drawn evolutions of the existing speech-bubble/T mark. The production logos are intentionally unchanged pending a choice.

The peer profile and the bank dashboard no longer start the separate bank transfer workflow. The dashboard points to chat attachments instead. Chat attachments retain their message-producing `/api/chats/:id/send-coins` endpoint and now review a snapshot of the recipient, amount and comment before sending. The confirm step guards duplicate submits and prevents dismissal while a request is pending; failures retain the review for retry. Balance, top-ups, promo codes and history are unchanged.

Sticker bubbles now contain their time/checkmark row in normal flex layout, without inherited negative margins or vertical offsets from text messages.

With the Vite dev server and Playwright installed as above, run `node scripts/transfer-sticker-smoke.mjs`. The fixture test checks metadata bounds at 320, 390, 768 and 1568px, absence of the profile transfer action, review/back/Escape, duplicate-submit guarding, pending dismissal and the resulting chat card. No real money or backend transfers are performed.

## Single desktop account entry and stable section frame

Desktop account access now lives only in the persistent footer (name/avatar → profile editor, gear → settings). The duplicate account header, profile and settings links were removed from the dropdown. The footer keeps the settings unread badge and account-switching context/long-press menu. The top profile hero is omitted only from the desktop settings menu; mobile settings keep it. Profile preview remains available in the editor.

All desktop settings sections, including games/casino, use the same centered frame and sidebar width. The admin overlay follows the same frame dimensions on desktop; mobile remains full-screen. Sidebar labels wrap instead of truncating long names beside balances/statuses.

The fixture browser smoke asserts that the sidebar keeps its x-position and width across settings, premium games, casino and appearance at 1024/1280/1568px, that admin frame bounds align, that only one account footer exists, and that profile editing/account switching remain accessible.


## Shared interaction regression checks

`node scripts/ui-regressions-smoke.mjs` covers OTP edits without shifting later digits,
full-code autofill from any cell, nested dialog/menu Escape ownership, Tab containment,
focus restoration, short-screen menu bounds at 320/390/768/1568px, stale profile-preview
responses and long-press cleanup after unmount. It uses fixture API responses and
requires Vite, Playwright and Chromium. `PLAYWRIGHT_MODULE` can point to an external
Playwright installation for all three fixture smoke scripts.

Shared dialogs expose dialog semantics and keep keyboard focus inside the top overlay.
Menu placement tracks visual viewport changes; headers and action rows keep their space
when dialog content scrolls. Cancelled sheet gestures return to their current size.
Profile and media views ignore obsolete requests when the viewer or tab changes.

The shared regression script also covers batched attachment picks, upload retry, duplicate
send protection and recovering attachments/captions without overwriting newer input after
a failed request. It checks narrow light/dark layouts and menu navigation with arrows,
Home and End. Attachment queue side effects run outside React state updaters; removing
an attachment or leaving the composer cancels its upload and releases object URLs.
