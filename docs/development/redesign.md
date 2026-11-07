# North / «Север» interface refresh

The messenger's visual system lives in `client/src/styles/redesign.css`, imported after feature styles. It covers shared navigation, chat rows, messages, composer, profiles, settings, forms, authentication, menus and dialogs. Bank, support, admin and other utility screens inherit the shared tokens and controls; embedded games and media canvases retain their content-specific rendering.

- New accounts default to dark mode and the «Север» blue/slate theme.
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

The smoke script checks chat layout at 320, 390, 768, 1024 and 1568px; menu opening/Escape dismissal; settings sections; profile rendering; theme switching; document horizontal overflow; and uncaught browser errors. It does not validate message delivery, calls, payments or persistence against a real server.

During implementation, all workspace typechecks, the client production build, and fixture browser smoke passed. Full server integration tests could not run in the sandbox because the native better-sqlite3 binary was unavailable from the allowed download hosts.
