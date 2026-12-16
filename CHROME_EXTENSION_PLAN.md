# AteXGrab — Chrome Extension Implementation & Chrome Web Store Plan

**Author:** Vaibhav Pareek  
**Target Platform:** Google Chrome / Brave / Edge (Manifest V3)

---

## 1. Important Chrome Web Store Policy Note
Before submitting to the **Chrome Web Store**, note Google's **YouTube / Copyright Policy**:
- Chrome Web Store rejects extensions whose primary function is downloading YouTube videos directly or bypassing platform restrictions.
- **Recommended Dual-Track Strategy:**
  1. **Chrome Web Store Edition (`AteXGrab Link Bridge`):** A universal media-link inspector & local companion bridge that sends supported page URLs (user-initiated) to your local AteXGrab FastAPI server (`http://127.0.0.1:8000`) or Native Messaging Host, with non-YouTube public-domain / user-owned media workflows highlighted in store screenshots.
  2. **Full GitHub Releases Edition (`AteXGrab Pro Extension`):** Unpacked / `.crx` release on GitHub supporting all `yt-dlp` extractors including YouTube 4K + MP3 directly from the active tab.

---

## 2. Proposed Extension Folder Structure

```text
extension/
├── manifest.json            # Manifest V3 config
├── background.js            # Service worker: context menu, badge status, API bridge
├── popup/
│   ├── popup.html           # Compact glassmorphic popup UI
│   ├── popup.css            # Inherits AteXGrab theme tokens
│   └── popup.js             # Reads active tab URL, calls /api/info & /api/download
├── options/
│   ├── options.html         # Configure local/remote backend URL & default quality
│   └── options.js
└── icons/
    ├── icon16.png
    ├── icon32.png
    ├── icon48.png
    └── icon128.png
```

---

## 3. Manifest V3 Specification (`manifest.json`)

Use **least-privilege permissions** to pass Chrome Web Store review faster:

```json
{
  "manifest_version": 3,
  "name": "AteXGrab Companion",
  "version": "1.0.0",
  "description": "Send media links from any tab straight to your local AteXGrab engine with live progress.",
  "permissions": ["activeTab", "contextMenus", "storage", "notifications", "downloads"],
  "host_permissions": ["http://127.0.0.1:8000/*", "http://localhost:8000/*"],
  "action": {
    "default_popup": "popup/popup.html",
    "default_icon": {
      "16": "icons/icon16.png",
      "32": "icons/icon32.png",
      "48": "icons/icon48.png",
      "128": "icons/icon128.png"
    }
  },
  "background": {
    "service_worker": "background.js"
  },
  "options_page": "options/options.html"
}
```

---

## 4. Architecture & Data Flow

1. **Popup Detection (`popup.js`):**
   - Queries `chrome.tabs.query({ active: true, currentWindow: true })`.
   - Pre-fills the active page URL and calls `POST http://127.0.0.1:8000/api/info`.
   - Displays thumbnail, title, Video/Audio toggle, and quality pills.
2. **Background Service Worker (`background.js`):**
   - Registers a right-click context menu (`"Grab with AteXGrab"`) on links and pages.
   - Polls `/api/progress/{task_id}` for active jobs and triggers `chrome.downloads.download({ url: "http://127.0.0.1:8000/api/file/" + taskId })` upon completion.
   - Fires a `chrome.notifications.create(...)` toast when the file is saved.
3. **Optional Native Messaging Upgrade (No Manual Server Start):**
   - Register a lightweight Windows Native Messaging Host JSON manifest under `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.atexgrab.host` so clicking the extension auto-launches the FastAPI server on demand if it isn't running yet.

---

## 5. Chrome Web Store Submission Checklist

- [ ] Register a **Chrome Web Store Developer** account (\$5 one-time fee).
- [ ] Prepare `128x128` icon, `1280x800` screenshots (4–5 slides), and `440x280` promo tile.
- [ ] Host a public **Privacy Policy** URL (can be served on `https://<site>.netlify.app/privacy.html` or in the GitHub README — stating zero data collection, local-only processing).
- [ ] Provide clear **Single Purpose** description and permission justifications (`activeTab`, `storage`, `downloads`, `contextMenus`).
- [ ] Zip `extension/` (excluding dev files) and upload via the Chrome Web Store Developer Dashboard.
