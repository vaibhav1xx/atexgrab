# AteXGrab — Universal Video & Audio Link Downloader

**Created by Vaibhav Pareek** • **MIT License**

AteXGrab is a clean, ad-free video and audio downloader built with **FastAPI**, **yt-dlp**, and **FFmpeg**, styled in **Antigravity Frost** with automatic system/browser dark mode (`prefers-color-scheme`).

- **Live Web App (Netlify):** https://atexgrab.netlify.app
- **GitHub Repository:** For users who want to run the complete `yt-dlp` + `FFmpeg` engine locally on their own machine (or deploy the backend container with `Dockerfile`).

---

## Features

- **Universal Link Support:** Supports **YouTube, Instagram, TikTok, X (Twitter), Facebook, Reddit, Vimeo, SoundCloud**, direct MP4/MP3 URLs, and **1,000+ `yt-dlp` sites**.
- **Video + Audio & Audio-Only Modes:** Download up to 4K/60fps (`MP4`, `MKV`, `WEBM`) or extract audio (`MP3` 320/192 kbps, `M4A`, `WAV`, or original stream) when running with the engine.
- **Browser Mode (Netlify Serverless):** Includes `netlify/functions/inspect.mjs` for instant browser-side link inspection, direct media downloads, and HD thumbnail downloads without requiring local setup.
- **YouTube Keyword Search:** Search YouTube directly from the input bar when connected to the local/cloud FastAPI engine.
- **Antigravity Frost + Auto Dark Mode:** Clean frosted light UI that switches automatically to dark mode when your PC or browser has dark mode enabled.
- **2-Part Interactive Guide:** Built-in `/guide.html` covering both **Browser Mode** and **Local Setup**.

---

## Project Structure

```text
AteX_Grab_v0.0.1/
├── backend/
│   ├── main.py              # FastAPI server, CORS/PNA middleware, API & static serving
│   ├── downloader.py        # Modular yt-dlp, ytsearch & FFmpeg wrapper
│   └── requirements.txt     # fastapi, uvicorn[standard], yt-dlp
├── frontend/
│   ├── index.html           # Downloader UI
│   ├── guide.html           # 2-part Guide (Browser Guide & Local Setup Guide)
│   ├── style.css            # Antigravity Frost + @media (prefers-color-scheme: dark)
│   ├── app.js               # Browser Mode + Engine Mode auto-detection & polling
│   ├── favicon.svg          # Vector favicon
│   └── favicon.ico          # Multi-browser ICO favicon
├── netlify/functions/
│   └── inspect.mjs          # Serverless oEmbed/OpenGraph/direct-media inspector
├── downloads/               # Temporary/output folder (gitignored)
├── Dockerfile               # Optional container image for free cloud backend hosting
├── GUIDE.md                 # Markdown 2-part guide
├── LICENSE                  # MIT License (repo only)
├── netlify.toml             # Netlify publish & functions configuration
└── README.md
```

---

## Run Locally (Full `yt-dlp` + `FFmpeg` Engine)

### 1. Setup Virtual Environment & Dependencies
Requires **Python 3.10+**.

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt
```

*(macOS/Linux: `source .venv/bin/activate`)*

### 2. Install FFmpeg
`FFmpeg` is required for merging separate 1080p/4K video + audio streams and converting audio to MP3, M4A, or WAV.

```powershell
# Windows
winget install Gyan.FFmpeg

# macOS
brew install ffmpeg

# Ubuntu / Debian
sudo apt update && sudo apt install -y ffmpeg
```

### 3. Start the Local Server
```powershell
uvicorn backend.main:app --host 127.0.0.1 --port 8000
```
Open **`http://127.0.0.1:8000`** in your browser.

---

## License

MIT License — © 2026 **Vaibhav Pareek**. See [LICENSE](LICENSE).
