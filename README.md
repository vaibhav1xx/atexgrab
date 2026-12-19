<div align="center">
  <img src="frontend/logo-dark.png" alt="AteXGrab Logo" width="96" />
  <h1>AteXGrab (AteX Grab)</h1>
  <p><strong>Free, Open-Source Universal Video &amp; Audio Link Downloader</strong></p>
  <p>
    <a href="https://atexgrab.pages.dev"><img src="https://img.shields.io/badge/Cloudflare%20Pages-atexgrab.pages.dev-1f2937?style=flat-square" alt="Cloudflare Pages" /></a>
    <a href="https://atexgrab.netlify.app"><img src="https://img.shields.io/badge/Netlify-atexgrab.netlify.app-3b638c?style=flat-square" alt="Netlify" /></a>
    <img src="https://img.shields.io/badge/License-MIT-334155?style=flat-square" alt="MIT License" />
    <img src="https://img.shields.io/badge/Engine-FastAPI%20%2B%20yt--dlp%20%2B%20FFmpeg-0f172a?style=flat-square" alt="FastAPI yt-dlp FFmpeg" />
  </p>
  <p>Created by <strong>Vaibhav Pareek</strong></p>
</div>

---

**AteXGrab** (**AteX Grab**) is a sleek, zero-ads universal video and audio downloader built with **FastAPI**, **yt-dlp**, and **FFmpeg**. It supports **Antigravity Frost** (Light) and **GitHub Midnight** (Dark) themes with custom light/dark logos and dynamic tab favicons.

## Features

- **Universal Links & YouTube Search:** YouTube, Instagram, TikTok, X (Twitter), Facebook, Reddit, Vimeo, SoundCloud, direct MP4/MP3 URLs, and 1,000+ `yt-dlp` sites.
- **Separate Video & Thumbnail Downloads:** Crisp preview with automatic fallback + inline proxy to avoid CDN hotlink blocks, playable `<video>` preview for direct streams.
- **More Options (Power Tools):**
  - Video trim & clip range (`SS`, `MM:SS`, `HH:MM:SS`)
  - Animated GIF clip export (FFmpeg palettegen)
  - Quick format presets (*1080p MP4*, *Podcast MP3*, *320k MP3*, *GIF*)
  - Subtitles/captions download (`.srt`/`.vtt`) & MP4/MKV embedding
  - Cover art & ID3 metadata tag embedding
  - Playlist & batch queue (up to 25 links) + ZIP export
  - Persistent local download history

---

## Project Structure

```text
AteX_Grab_v0.0.1/
├── backend/
│   ├── main.py              # FastAPI server, CORS/PNA, thumbnail proxy, auto temp cleanup
│   ├── downloader.py        # Modular yt-dlp, ytsearch, trim, GIF, cookies & FFmpeg wrapper
│   └── requirements.txt     # fastapi, uvicorn[standard], yt-dlp
├── frontend/
│   ├── index.html           # Clean minimal downloader UI
│   ├── guide.html           # Streamlined usage & local setup guide
│   ├── style.css            # Antigravity Frost (Light) + GitHub Midnight (Dark)
│   ├── app.js               # Auto-switching /api/inspect (CF Pages) or Netlify function + backend engine
│   ├── _headers             # Cloudflare Pages security headers
│   ├── logo-light.png / logo-dark.png
│   ├── favicon-light.png / favicon-dark.png / favicon.ico
│   ├── og-preview.png
│   ├── robots.txt
│   └── sitemap.xml
├── functions/api/
│   └── inspect.js           # Cloudflare Pages Function (/api/inspect)
├── netlify/functions/
│   └── inspect.mjs          # Netlify Function fallback
├── Dockerfile               # Non-root Docker image for free Render / Koyeb hosting
├── render.yaml              # Render free-tier Docker Blueprint
├── wrangler.jsonc           # Cloudflare Pages config
├── .dockerignore
├── LICENSE                  # MIT License (Vaibhav Pareek)
└── README.md
```

---

## Free Full-Stack Deployment (Cloudflare Pages + Render / Koyeb)

### 1. Deploy the Backend for Free (No Credit Card Required)
Both **Render** and **Koyeb** build directly from `Dockerfile` on their free tiers (512 MB RAM; services sleep when idle and wake in ~30–60s):

- **Render (Recommended — Blueprint ready):**
  1. Push this repo to GitHub (`vaibhav1xx/atexgrab`).
  2. Go to https://dashboard.render.com → **New → Blueprint** → select `vaibhav1xx/atexgrab`.
  3. Render reads `render.yaml` and deploys `atexgrab-engine` automatically. Copy the HTTPS URL (`https://atexgrab-engine.onrender.com`).
  *(If YouTube flags the shared cloud IP with a bot check, add an environment variable named `YTDLP_COOKIES_B64` with your base64-encoded Netscape `cookies.txt`.)*
- **Koyeb (Alternative free Docker host):**
  1. Go to https://app.koyeb.com → **Create Service → GitHub** → select `vaibhav1xx/atexgrab` → choose **Dockerfile** build → **Free** instance.
  2. Copy your Koyeb HTTPS URL.

### 2. Wire the Backend URL & Deploy Frontend to Cloudflare Pages
1. Set `DEFAULT_CLOUD_ENGINE = "https://<your-backend-url>"` in `frontend/app.js`.
2. Deploy to Cloudflare Pages (already created as **`atexgrab`** → `https://atexgrab.pages.dev`):
   ```powershell
   npx.cmd wrangler@latest login
   npx.cmd wrangler@latest pages deploy frontend --project-name atexgrab
   ```
   *(Or connect the GitHub repo `vaibhav1xx/atexgrab` in Cloudflare Dashboard → Workers & Pages → `atexgrab`.)*

---

## Run Locally

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt
winget install Gyan.FFmpeg
uvicorn backend.main:app --host 127.0.0.1 --port 8000
```
Open **`http://127.0.0.1:8000`**.

---

## License

MIT License — © 2026 **Vaibhav Pareek**. See [LICENSE](LICENSE).
