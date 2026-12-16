# AteXGrab — 2-Part User & Setup Guide

**© 2026 Vaibhav Pareek** • [MIT License](LICENSE)

---

## Part 1: Browser Guide (Using https://atexgrab.netlify.app)

No installation is required to use AteXGrab directly in your browser:

1. **Paste a Link:** Copy any direct media link (`.mp4`, `.webm`, `.mp3`, `.wav`, `.m4a`) or a link from YouTube, Vimeo, TikTok, or SoundCloud and click **Fetch Media**.
2. **Download Directly:**
   - Direct media URLs and pages exposing direct `og:video` streams can be downloaded directly via the **Download Direct Media** button.
   - Supported platforms show rich previews and let you save high-resolution cover artwork via **Download HD Thumbnail**.
3. **Automatic Light & Dark Mode:** Styled in **Antigravity Frost**, the interface automatically adapts to your PC or browser's Light/Dark theme (`prefers-color-scheme`).
4. **Full 4K / MP3 Extraction:** Platforms like YouTube split adaptive 1080p/4K video and audio streams that require `yt-dlp` + `FFmpeg` to merge. Run AteXGrab locally (Part 2 below) or deploy the included `Dockerfile` to a Python/Docker host and enter its URL in the navbar **Engine** modal.

---

## Part 2: Local Setup Guide (Full 1,000+ Site Engine)

Run AteXGrab locally on Windows, macOS, or Linux for full `yt-dlp` + `FFmpeg` support:

1. **Clone & Create Virtual Environment:**
   ```powershell
   git clone https://github.com/vaibhav1xx/atexgrab.git
   cd atexgrab
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -r backend\requirements.txt
   ```
2. **Install FFmpeg:**
   - Windows: `winget install Gyan.FFmpeg`
   - macOS: `brew install ffmpeg`
   - Ubuntu/Debian: `sudo apt update && sudo apt install -y ffmpeg`
3. **Start the Server:**
   ```powershell
   uvicorn backend.main:app --host 127.0.0.1 --port 8000
   ```
4. Open **`http://127.0.0.1:8000`** in your browser.
