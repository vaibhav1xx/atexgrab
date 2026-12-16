<div align="center">
  <img src="frontend/logo-dark.png" alt="AteXGrab Logo" width="96" />
  <h1>AteXGrab (AteX Grab)</h1>
  <p><strong>Free, Open-Source Universal Video &amp; Audio Link Downloader</strong></p>
  <p>
    <a href="https://atexgrab.netlify.app"><img src="https://img.shields.io/badge/Live%20Site-atexgrab.netlify.app-1f2937?style=flat-square" alt="Live Site" /></a>
    <img src="https://img.shields.io/badge/License-MIT-3b638c?style=flat-square" alt="MIT License" />
    <img src="https://img.shields.io/badge/Python-3.10%2B-334155?style=flat-square" alt="Python 3.10+" />
    <img src="https://img.shields.io/badge/Engine-FastAPI%20%2B%20yt--dlp%20%2B%20FFmpeg-0f172a?style=flat-square" alt="FastAPI yt-dlp FFmpeg" />
  </p>
  <p>Created by <strong>Vaibhav Pareek</strong></p>
</div>

---

**AteXGrab** (**AteX Grab**) is a sleek, glassmorphic, zero-ads universal video and audio downloader built with **FastAPI**, **yt-dlp**, and **FFmpeg**. It pairs **Antigravity Frost** (Light) and **GitHub Midnight** (Dark) themes with an automatic/manual top-bar switcher and custom light/dark app icons.

- **Live Web App (Netlify):** https://atexgrab.netlify.app
- **GitHub Repository:** Full local engine (`yt-dlp` + `FFmpeg`) + optional Docker cloud backend (`Dockerfile` & `render.yaml`).

---

## Features

1. **Universal Links & YouTube Search:** Supports **YouTube, Instagram, TikTok, X (Twitter), Facebook, Reddit, Vimeo, SoundCloud**, direct MP4/MP3 URLs, and **1,000+ `yt-dlp` sites**.
2. **Video Trim & Clip Selector (FFmpeg):** Enter optional start/end timestamps (`00:15` to `00:45`) to download only the exact segment you want.
3. **Playlist & Batch Queue + ZIP Export:** Switch to **Playlist / Batch Links** to inspect playlists or paste up to 25 links at once, queue them together, and export completed downloads as a single `.zip` archive.
4. **Subtitles / Captions Downloader:** Save `.srt` or `.vtt` captions directly, or embed subtitles into `MP4`/`MKV` videos.
5. **Embedded Cover Art & ID3 Metadata Tags:** Automatically embeds thumbnail artwork and title/creator metadata tags into `MP3`, `M4A`, `MP4`, and `MKV` files.
6. **Quick Format Profiles & Animated GIF Clips:** One-click profiles for *Mobile 1080p MP4*, *Podcast MP3 192k*, *Studio MP3 320k*, and palette-optimized *Animated GIF* clips.
7. **Persistent Download History:** Remembers recent links privately in browser `localStorage` for instant reloading.
8. **Browser Mode + Cloud Engine Ready:** Includes `netlify/functions/inspect.mjs` for browser previews/direct downloads/HD thumbnails, plus `Dockerfile` and `render.yaml` for free cloud backend hosting.

---

## Project Structure

```text
AteX_Grab_v0.0.1/
├── backend/
│   ├── main.py              # FastAPI server, CORS/PNA middleware, API & static serving
│   ├── downloader.py        # Modular yt-dlp, ytsearch, trim, GIF & FFmpeg wrapper
│   └── requirements.txt     # fastapi, uvicorn[standard], yt-dlp
├── frontend/
│   ├── index.html           # Downloader UI with SEO, OpenGraph & JSON-LD
│   ├── guide.html           # 2-part Guide (Browser Guide & Local Setup Guide)
│   ├── style.css            # Antigravity Frost + GitHub Midnight glassmorphism CSS
│   ├── app.js               # Browser Mode + Engine Mode auto-detection & polling
│   ├── logo-light.png       # Light-mode squircle logo
│   ├── logo-dark.png        # Dark-mode squircle logo
│   ├── favicon-light.png    # Light-mode tab favicon
│   ├── favicon-dark.png     # Dark-mode tab favicon
│   ├── favicon.ico          # Multi-browser ICO favicon
│   ├── og-preview.png       # Social share preview card
│   ├── robots.txt           # Search engine crawler rules
│   └── sitemap.xml          # XML sitemap
├── netlify/functions/
│   └── inspect.mjs          # Serverless oEmbed/OpenGraph/direct-media inspector
├── downloads/               # Temporary/output folder (gitignored)
├── Dockerfile               # Optional container image for free cloud backend hosting
├── render.yaml              # Render free-tier Docker blueprint
├── GUIDE.md                 # Markdown 2-part guide
├── LICENSE                  # MIT License (repo only)
├── netlify.toml             # Netlify publish & functions configuration
└── README.md
```

---

## Run Locally (Full Engine)

### 1. Setup Virtual Environment & Dependencies
Requires **Python 3.10+**.

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt
```
*(macOS/Linux: `source .venv/bin/activate`)*

### 2. Install FFmpeg
```powershell
# Windows
winget install Gyan.FFmpeg

# macOS
brew install ffmpeg

# Ubuntu / Debian
sudo apt update && sudo apt install -y ffmpeg
```

### 3. Start the Server
```powershell
uvicorn backend.main:app --host 127.0.0.1 --port 8000
```
Open **`http://127.0.0.1:8000`** in your browser.

---

## License

MIT License — © 2026 **Vaibhav Pareek**. See [LICENSE](LICENSE).
