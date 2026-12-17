# Orbia Desktop

Lightweight desktop client for **Orbia**, built with [Tauri 2](https://v2.tauri.app/).

Instead of bundling a separate browser engine, Orbia Desktop uses the operating system's native WebView to connect directly to your Orbia server. Updates deployed to your Orbia server are immediately available in the desktop app without rebuilding the client.

## Features

- **Standalone native window** — no browser tab clutter, no Chrome PWA focus-stealing or shortcut conflicts (`Cmd+J`, `Cmd+K`, `Cmd+W` belong to Orbia).
- **Server switcher** — configure your Orbia server URL on first launch and switch anytime from **Orbia → Switch Server…** (`Cmd+,` / `Ctrl+,`) or the system tray menu.
- **Optional global shortcuts** (disabled by default, configurable in **Settings & Server…** via `Cmd+,` / `Ctrl+,`):
  - **Show / Hide Orbia** from any app.
  - **Today's Journal** — bring Orbia to front and jump straight to Today's Journal.
- **Menubar / system tray** — quick access to show/hide, jump to Today's Journal, reload, or switch servers; closing the window hides it to the tray on macOS.
- **Window state memory** — remembers window size and position across restarts.
- **Smart external links** — external `target="_blank"` links open in your system default browser while keeping Orbia inside the app.

## Prerequisites

- Node.js 22+
- Rust toolchain (`rustup` / `cargo`)
- macOS: Xcode Command Line Tools (`xcode-select --install`)

## Development & Build

```bash
cd desktop
npm install
npm run dev      # run in development mode
npm run build    # build native installer (.app / .dmg on macOS)
```

Built macOS artifacts are written to `desktop/src-tauri/target/release/bundle/`.
