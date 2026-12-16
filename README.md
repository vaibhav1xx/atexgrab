# AteXGrab — Universal Video & Audio Link Downloader

**Created by [Vaibhav Pareek](https://github.com/vaibhav1xx)** • **MIT License**

AteXGrab is a sleek, ad-free, local-first video and audio downloader powered by **FastAPI**, **yt-dlp**, and **FFmpeg**, paired with a modern SnapYT-inspired multi-theme interface (**Apple Obsidian**, **GitHub Midnight**, **Messenger Aurora**, and **Antigravity Frost**).

---

## Highlights

- **Universal Link & Search Input:** Paste any link from **YouTube, Instagram, TikTok, X (Twitter), Facebook, Reddit, Vimeo, SoundCloud**, or **1,000+ `yt-dlp`-supported sites** — or type keywords directly to search YouTube.
- **High-Definition Video & Studio Audio:** Download up to 4K/60fps (`MP4`, `MKV`, `WEBM`) or extract audio (`MP3` 320/192 kbps, `M4A`, `WAV`, or original stream).
- **Live Telemetry & Auto-Save:** Real-time progress bar, transfer size, speed, ETA, FFmpeg merge status, and automatic browser download trigger.
- **4 Curated Color Themes:** Instant switcher for *Apple Obsidian*, *GitHub Midnight*, *Messenger Aurora*, and *Antigravity Frost*.
- **Built-in Pages:** Includes dedicated **Guide** (`/guide.html`) and **License** (`/license.html`) pages right inside the site.
- **Netlify & GitHub Pages Compatible:** The static `frontend/` deploys cleanly to Netlify and GitHub Pages and connects to your local `127.0.0.1:8000` FastAPI engine via CORS + Private Network Access headers.

---

## Project Structure

```text
AteX_Grab_v0.0.1/
├── .github/workflows/
│   └── deploy-pages.yml     # Free GitHub Pages CI deployment for frontend/
├── backend/
│   ├── main.py              # FastAPI server, CORS/PNA middleware, API & static serving
│   ├── downloader.py        # Modular yt-dlp, ytsearch & FFmpeg wrapper
│   └── requirements.txt     # fastapi, uvicorn[standard], yt-dlp
├── frontend/
│   ├── index.html           # SnapYT-inspired Downloader UI
│   ├── guide.html           # Interactive Guide & Chrome Extension Roadmap page
│   ├── license.html         # MIT License & Open-Source Attribution page
│   ├── style.css            # 4-theme glassmorphism design system
│   ├── app.js               # URL/search handler, theme switcher, polling, download trigger
│   ├── favicon.svg          # Vector favicon
│   └── favicon.ico          # Multi-browser ICO favicon
├── downloads/               # Temporary/output folder (gitignored)
├── CHROME_EXTENSION_PLAN.md # Manifest V3 Chrome Web Store extension blueprint
├── GUIDE.md                 # Markdown user & developer guide
├── LICENSE                  # MIT License (Vaibhav Pareek)
├── netlify.toml             # Netlify publish config (publish = "frontend")
└── README.md
```

---

## Quick Start (Local Full-Stack)

### 1. Create a Virtual Environment & Install Dependencies
Requires **Python 3.10+**.

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt
```

### 2. Install FFmpeg
`FFmpeg` is required for merging separate 1080p/4K video + audio streams and converting audio to MP3/M4A/WAV.

```powershell
# Windows
winget install Gyan.FFmpeg

# macOS
brew install ffmpeg

# Ubuntu / Debian
sudo apt update && sudo apt install -y ffmpeg
```

*(Note: AteXGrab automatically detects WinGet FFmpeg installs even before a full shell restart — just restart the AteXGrab server if you installed FFmpeg while the server was already running.)*

### 3. Start the Server
```powershell
uvicorn backend.main:app --host 127.0.0.1 --port 8000
```
Open **`http://127.0.0.1:8000`** in your browser.

---

## Deploying to Netlify & GitHub Pages

1. **Netlify:** Point Netlify's publish directory to `frontend` (already configured in [netlify.toml](netlify.toml)).
2. **GitHub Pages:** Push to `main` and enable **Pages → GitHub Actions** in repository settings; [.github/workflows/deploy-pages.yml](.github/workflows/deploy-pages.yml) deploys `frontend/` automatically.
3. **Connecting Hosted UI to Local Engine:** Keep your local FastAPI server running on `127.0.0.1:8000` when using the hosted Netlify/GitHub Pages site, or click the **Engine** status pill in the navbar to point to any custom backend URL.

---

## Chrome Extension Roadmap

See [CHROME_EXTENSION_PLAN.md](CHROME_EXTENSION_PLAN.md) for the complete Manifest V3 architecture, Chrome Web Store policy compliance notes, and publishing checklist.

---

## License

Released under the **MIT License** — Copyright © 2026 **Vaibhav Pareek**. See [LICENSE](LICENSE).
