---
title: Browser extension
description: Add the page you're on to your Inbox from the browser toolbar.
---

The extension adds the page you're on to your Inbox, in Chrome, Edge, Dia and other browsers that
run Chrome extensions.

## Installing it

It isn't in the Chrome Web Store yet, so it's loaded from a folder:

1. Download [the Yarukoto source](https://github.com/wyne/yarukoto/archive/refs/heads/main.zip) and
   unzip it, or clone the repository. Keep the folder: the browser runs the extension from there.
2. Open your browser's extensions page (`chrome://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension` folder.

Pin Yarukoto in the toolbar so its button stays in view.

## Connecting it

The extension opens a page asking for a connection code.

1. In Yarukoto on the same computer, open **Settings → Household** and click **Connect browser
   extension**.
2. Click **Copy code**, paste it into the extension's page and click **Connect**.
3. Your browser asks to allow the extension to reach your server's address. It asks for that
   address only.

The code holds your server's address and a sign-in, works once, and expires after ten minutes. The
extension signs in as you, with the same access as your other devices. To disconnect it, click
**Disconnect** on its page, or sign out **Browser extension** under
[Devices](/using/household/#devices).

## Adding a page

Click the toolbar button, or press **⌥⇧A** on a Mac and **Alt+Shift+Y** on Windows and Linux. The
page's title is filled in and selected, so type to replace it or edit it, then press **Enter**.
**Esc** cancels.

The page's address goes in the task's notes, with any text you had selected quoted under it. The
title is kept exactly as written: dates and tags in it aren't read the way quick add reads them.

You can also right-click a page, a link or selected text and choose **Add to Yarukoto**. On a link,
the task is about the link rather than the page.

To change the shortcut, open `chrome://extensions/shortcuts`.
