# Task notes

Notes open in a formatted editor on iOS, Mac, Android and web. The editor saves Markdown through the existing task draft. Choose **Markdown** to edit the source, access the full toolbar or preview the result. Choose **Formatted** to return. Switching editors starts a new undo history.

The shared reader keeps the original delimiters, heading markers and link destinations alongside the styled text. Syntax without a matching style stays visible as source. Markdown images never trigger a network request.

Links in a note are listed below the editor, where a tap opens them. On the web, ⌘-click or Ctrl-click a link in the text to open it. Links and headings survive cut and paste within one note. Pasting into another note keeps the text without the link address.

## Local builds

Use a development checkout with dependencies installed at the repository root.

```sh
npm ci
cd client
export EXPO_PUBLIC_NOTES_PROTOTYPE=0
export APP_VARIANT=preview
```

Run one of the following from that shell. Native previews need a new build to include the local Expo view. The Mac script regenerates the iOS directory. When switching from Mac to iOS, regenerate the phone project too. Catalyst excludes the camera module used by the phone. Keep any manual changes to generated projects elsewhere before a clean prebuild.

```sh
# Mac
npm run mac -- --open

# iPhone simulator
npx expo prebuild --clean --platform ios
npx expo run:ios --configuration Release

# Android emulator
npx expo run:android --variant release

# Browser
npm run web
```

## Photo preview

For temporary inline photos, set `EXPO_PUBLIC_NOTES_PROTOTYPE=1` before bundling. Choose **Explore with sample data** and open any task. In this preview only, closing the task or changing tasks discards both text and photo edits. Local and connected tasks always use the default editor.

1. Type two lines and select text across the line break. Apply bold and italic. Try keyboard shortcuts on desktop.
2. Drop or paste an image into the middle of a line. Add another with the picker. Check that the photos stay between the intended words as the pane gets narrower.
3. On Mac, drag a photo directly. On iOS, press and hold before moving. On web, drag the image. Undo and redo the move. Android uses the native rich-content receiver for incoming photos and does not implement direct in-note repositioning.
4. In dark mode, type immediately after a photo, then move the caret away and back. Make sure the text still matches the rest of the note.
5. Open a different task and come back. Check that the original sample text is intact and no preview photos remain.

## Browser regression checks

From the repository root with dependencies and Playwright Chromium installed, run

```sh
npm run build
cd client
export EXPO_PUBLIC_NOTES_PROTOTYPE=1
npx expo export --platform web --output-dir dist-e2e --max-workers 3
npx playwright test e2e/notes.spec.ts e2e/photo-notes.spec.ts e2e/keyboard.spec.ts --grep 'formatted edits|sample notes|keyboard moves between'
```
