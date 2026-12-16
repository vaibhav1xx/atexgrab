# AteXGrab User & Developer Guide

**Author:** Vaibhav Pareek  
**License:** MIT ([LICENSE](LICENSE))

## Quick Overview
AteXGrab is a dual-mode media downloader:
1. **Local Full-Stack Mode (`http://127.0.0.1:8000`)** — FastAPI serves both the frontend and the `yt-dlp` + `FFmpeg` engine on a single port.
2. **Hosted Web Mode (Netlify / GitHub Pages)** — The static frontend runs globally over HTTPS and connects cleanly to your local `http://127.0.0.1:8000` FastAPI engine via CORS + Private Network Access headers.

## Switching Themes
Use the theme dropdown in the top navigation bar to switch between:
- **Apple Obsidian** (Carbon dark + Apple blue)
- **GitHub Midnight** (GitHub Dark slate + `#58a6ff` / `#3fb950`)
- **Messenger Aurora** (Cosmic navy + electric blue/purple/magenta)
- **Antigravity Frost** (Crisp light mode)

## Connecting the Hosted Site to Your Local Engine
1. Start the local server:
   ```powershell
   .\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
   ```
2. Open your Netlify or GitHub Pages URL.
3. Click the **Engine** pill in the top-right navbar if you ever want to verify or customize the backend URL.
