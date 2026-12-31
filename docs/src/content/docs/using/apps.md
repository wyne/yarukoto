---
title: Getting the apps
description: Install Yarukoto on your phone or computer and connect it to your server.
---

Yarukoto runs on iPhone, Android, the Mac and Windows, and in any browser. Every one of them
keeps a copy of your tasks on the device, so the app opens instantly and works offline. Changes
sync with your server whenever it's reachable.

- **iPhone and Android:** install Yarukoto from the App Store or Google Play.
- **In a browser:** open your server's address. The server hosts the web app itself, so there's
  nothing to install.
- **Mac:** [download Yarukoto for Mac](https://github.com/wyne/yarukoto/releases/latest/download/Yarukoto-mac.dmg),
  open the disk image and drag Yarukoto to Applications. It's signed and notarized by Apple.
- **Windows:** [download the installer](https://github.com/wyne/yarukoto/releases/latest/download/Yarukoto-windows-setup.exe)
  and run it. It installs for your account only, with no admin prompt. The installer isn't signed
  yet, so Windows shows "Windows protected your PC" the first time: choose **More info**, then
  **Run anyway**.

The desktop apps work like the web app, in their own window. Every release, with checksums and an
`.msi` for Windows, is on the [releases page](https://github.com/wyne/yarukoto/releases).
On a computer, open **Settings → General → Check for updates** at any time. The Mac also has
**Yarukoto → Check for Updates…** in its menu bar, and Windows offers the same command under
Ctrl+K.

The Mac app also checks once a day on its own. When it finds a release, an **Update** button
appears beside the settings gear, and at the top of Settings. Choosing it shows what's new, and
**Install Update** downloads the release, replaces the app and relaunches it.

On Windows, builds with in-place updates check at startup and daily while the app is running.
Choose **Update** beside the settings gear or in Settings and confirm to download the update.
Yarukoto verifies it, closes, runs the matching installer and restarts.

If Windows opens the release page instead, run the same installer format (`.exe` or `.msi`) you
originally installed. Older copies need this manual step to get the built-in updater. Your tasks
and sign-in stay in place.

On a computer, everything can be done from the keyboard: see [Keyboard shortcuts](/using/keyboard/).

On the Mac, Yarukoto also lives in the menu bar, with today's tasks and their count, split into
**Overdue** and **Today**. **Badge count** in **Settings → General** picks what that number and the
app icon's badge count. Choose a task
there to open it, or hold **Option** and choose it to mark it done. You can start a new one from
there too. Closing the window leaves it running in the menu bar
until you choose **Quit**. Both that and **Open at login** are in **Settings → General**.

On Windows, Yarukoto has an icon in the notification area at the right of the taskbar. Click it to
open the window, or right-click it for today's tasks and a new one. Choosing a task opens it, and
**Mark done** in the same menu checks one off. Closing the window leaves it
running there until you choose **Exit**, and the taskbar button shows how many tasks are due. Both
that and **Open at login** are in **Settings → General**. Windows 11 may tuck a new icon behind the
**^** at first; drag it onto the taskbar to keep it in view.

You need a [Yarukoto server](/getting-started/docker/) to connect to. To look around first, see
[Trying it without a server](#trying-it-without-a-server).

## Connecting to your server

The first screen offers three ways in. Which one fits depends on whether something is already
signed in.

**Scan a QR code** (phones). On a device that's already signed in, open the sidebar, tap the gear at
the bottom for Settings, choose **Add a device**, and tap **Show a QR to scan**. Scan it with the new
phone's camera. It opens Yarukoto and signs in with nothing to type, server address included. A QR
works once and expires after a few minutes.

**Sign in with a code.** Type your server's address and tap **Sign in with a code**. The app shows
a short code. On a device that's already signed in, open **Settings → Add a device**, tap **Enter a
code instead**, enter that code and tap **Approve** (or tap **Scan its QR instead**). Use this for a device without a camera, or when
the signed-in device is a computer.

**Use an access token.** Type the server's address and the `YARUKOTO_TOKEN` from the server's
`.env`. This signs in as the household owner. Use it for the very first device, when nothing else is
signed in yet. Every device after that should sign in with a QR or a code, so the token stays on the
server.

Each device that signs in with a QR or a code gets its own sign-in, which shows under
**Settings → Household → Devices** and can be signed out from there on its own.

:::caution[Android needs HTTPS]
The Android app only connects to servers at an `https://` address. Android blocks plain HTTP, so
`http://192.168.1.20:8080` works from an iPhone or a browser on your home network, but not from
an Android phone. Put the server behind [a reverse proxy with a certificate](/self-hosting/reverse-proxy/)
to use it from Android.
:::

## Trying it without a server

Tap **Explore with sample data** on the first screen to use the whole app with a set of example
tasks. Nothing leaves the device, and the sample data resets when the app reloads. To connect to a
real server afterwards, open Settings and choose **Leave sample data**.

## Signing out

**Sign out**, at the bottom of Settings (on a computer, on the **Server** tab), forgets the server
on this device and removes its copy of your tasks. It doesn't ask first, and changes that haven't synced yet are lost, so check that the sync
dot at the bottom of the sidebar says everything is synced before you sign out. To use a different
server but keep this one saved for later, choose **Switch server**, just above it, instead.

Signing out doesn't remove the device's sign-in from the server. To revoke it, sign the device
out under **Settings → Household → Devices** from another device. A device signed out that way
shows **Signed out** the next time it opens. Its tasks are still on it, and signing in again picks
up where it left off.
