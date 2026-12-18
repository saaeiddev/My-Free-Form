# My Free Form

🌐 **Live website:** [https://saaeiddev.github.io/My-Free-Form/](https://saaeiddev.github.io/My-Free-Form/)


**An infinite creative workspace for everything on your mind.**

My Free Form is a browser-based, responsive canvas inspired by the freedom of digital whiteboards. Collect thoughts, arrange visual references, and keep documents and media together in one open-ended space.

## Included in this first release

- Infinite-style canvas with pan, zoom, fit-to-content and touch pinch zoom.
- Sticky notes with six color themes and editable text.
- Editable text blocks and visual shapes.
- Freehand drawing and object-to-object connectors.
- Upload and place images, videos, audio, PDFs and other files.
- In-canvas previews for common media and direct file downloads.
- Drag and drop files from your desktop or mobile device.
- Multiple boards, board renaming, duplicate board and auto-arrange.
- Search across notes and file names.
- Undo and redo for canvas operations.
- Export a complete `.mff` board file with uploaded attachments; import it on another device.
- Local-first persistence with IndexedDB.
- Installable app shell and basic offline access after the first successful load.
- Responsive desktop and mobile layouts.

## Run locally

No build step or package installation is required.

1. Download or clone this repository.
2. Serve the folder from a local web server (for example, VS Code Live Server).
3. Open the local URL in a modern browser.

The app uses IndexedDB and a service worker. These browser APIs work on HTTPS origins and localhost; opening `index.html` directly as a `file://` URL is not a supported setup.

## Publish with GitHub Pages

1. Open **Settings → Pages** in this repository.
2. Under **Build and deployment**, choose **Deploy from a branch**.
3. Select the `main` branch and `/ (root)`, then save.
4. Once GitHub Pages finishes publishing, the project site will be available at:

   `https://saaeiddev.github.io/My-Free-Form/`

## Data and privacy

This release stores boards and uploaded file blobs locally in the current browser using IndexedDB. The app does not send your files to a server. Browser storage can be cleared by browser settings, device cleanup tools or private browsing, so export important boards regularly.

The `.mff` format is a JSON-based portable board file. It contains board metadata, object positions, notes, drawings, connections and Base64-encoded file attachments.

## Current limitations

This is a functional first release, not a complete replacement for every Apple Freeform capability yet. Cloud accounts, cross-device sync, public share links, live multi-user collaboration, comments, permissions and server-side backups require a backend and are not enabled in this static GitHub Pages build. Very large board exports may also use substantial browser memory.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `V` | Select tool |
| `H` | Hand / pan tool |
| `N` | New sticky note |
| `T` | New text block |
| `Space + drag` | Pan the canvas |
| `Ctrl/Cmd + K` | Search the board |
| `Ctrl/Cmd + Z` | Undo |
| `Ctrl/Cmd + Shift + Z` | Redo |
| `Delete` | Delete selected object |
| `Ctrl/Cmd + S` | Save now |

---

Made for a little more room to think.
