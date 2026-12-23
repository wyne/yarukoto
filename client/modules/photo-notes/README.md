# Task notes

Notes open in a formatted editor on iOS, Mac, Android and web. The editor saves Markdown through the existing task draft. Choose **Markdown** to edit the source and access the full toolbar. Choose **Formatted** to return. Switching editors starts a new undo history.

The shared reader keeps the original delimiters, heading markers and link destinations alongside the styled text. Syntax without a matching style stays visible as source. Remote Markdown images never trigger a network request.

Links in a note are listed below the editor, where a tap opens them. Links in the text open too. With a mouse, the first click in a note places the caret, and once the note has focus a click on a link opens it. ⌘-click (Ctrl-click on Windows) always opens it. On a phone or tablet, a tap opens a link until the note has focus, and then places the caret. An address typed or pasted in becomes a link in the text the next time the note opens. Links and headings survive cut and paste within one note. Pasting into another note keeps the text without the link address.

A photo takes a whole line in every editor, whatever its width. Text before it ends on the line above and text after it starts on the line below, so the layout doesn't depend on whether the Markdown has line breaks there. The iOS and Android editors do this by drawing the photo inside a box as wide as the note, and the web with a full-width inline block.

A click or tap on a photo sends `onOpenPhoto` with its ID, and `PhotoViewer` shows it over the window. A press that moves on Mac and web, or is held on iOS, drags the photo instead. `exportPhoto` opens a save window on Mac and Android and the share sheet on iPhone. The web downloads the file.

## Local builds

Use a development checkout with dependencies installed at the repository root.

```sh
npm ci
cd client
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

## Photo storage and sync

The photo button and image input appear in sample mode and on servers advertising `notePhotos`. Sample tasks and their photos reset on relaunch. Use a test server for persistent notes.

Each photo has an immutable UUID. Markdown stores `![Photo](yarukoto-photo:<uuid>)`. The editor re-encodes the image as a JPEG up to 1600 pixels on the longest edge and 2 MiB. Native clients save bytes in the app's document directory and web uses IndexedDB. The cache is scoped to a connection and task. Changing accounts clears it.

The client saves the photo locally before committing its reference. The task outbox stages new photos individually with authenticated `POST /api/v1/note-photos` requests before pushing the task. The server attaches matching uploads inside the winning task transaction. A failed push retries from the local copy. If the server refuses a photo (too large for a proxy, for example), the task still syncs, the photo stays on the device, and the next edit to the task tries it again. An older server leaves tasks with pending photos queued. Other edits can still sync.

A note's text is readable at once and editable within two seconds, even while photos load. Opening a task fetches uncached photos from `GET /api/v1/note-photos?taskId=…&id=…`. The server checks current task visibility and the reference in the note. Detached photos are inaccessible and retained for undo until trash retention expires. The daily retention job removes abandoned uploads older than a day.

## Manual checks

1. Type two lines and select text across the line break. Apply bold and italic. Try keyboard shortcuts on desktop.
2. Drop or paste an image into the middle of a line. Add another with the picker. Check that the photos stay between the intended words as the pane gets narrower.
3. On Mac, drag a photo directly. On iOS, press and hold before moving. On web, drag the image. Undo and redo the move. Android uses the native rich-content receiver for incoming photos and does not implement direct in-note repositioning.
4. Put a narrow photo in the middle of a line. Check that it has its own line, and that typing before and after it works. Click or tap it, zoom, save a copy and close the viewer. Check that a drag still moves the photo without opening it.
5. In dark mode, type immediately after a photo, then move the caret away and back. Make sure the text still matches the rest of the note.
6. Reopen the task and check the image order. On a compatible server, open the task on another device, remove a photo and wait for sync. Confirm that the first device reflects the change.

## Browser regression checks

From the repository root with dependencies and Playwright Chromium installed, run

```sh
npm run build
cd client
npx expo export --platform web --output-dir dist-e2e --max-workers 3
npx playwright test e2e/notes.spec.ts e2e/photo-notes.spec.ts
```
