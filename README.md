# AteXGrab — Universal Video & Audio Link Downloader

**Created by Vaibhav Pareek** • **MIT License**

AteXGrab is a sleek, glassmorphic, ad-free universal video and audio downloader built with **FastAPI**, **yt-dlp**, and **FFmpeg**. It pairs **Antigravity Frost** (Light) and **GitHub Midnight** (Dark) themes with an automatic/manual top-bar switcher.

- **Live Web App (Netlify):** https://atexgrab.netlify.app
- **GitHub Repository:** Designed for users who want to run the complete `yt-dlp` + `FFmpeg` engine locally or host the backend container in the cloud.

---

## All Features

1. **Universal Links & YouTube Search:** Supports **YouTube, Instagram, TikTok, X (Twitter), Facebook, Reddit, Vimeo, SoundCloud**, direct MP4/MP3 URLs, and **1,000+ `yt-dlp` sites**.
2. **Video Trim & Clip Selector (FFmpeg):** Enter optional start/end timestamps (`00:15` to `00:45`) to download only the exact segment you want.
3. **Playlist & Batch Queue + ZIP Export:** Switch to **Playlist / Batch Links** to inspect playlists or paste up to 25 links at once, queue them together, and export completed downloads as a single `.zip` archive.
4. **Subtitles / Captions Downloader:** Save `.srt` or `.vtt` captions directly, or embed subtitles into `MP4`/`MKV` videos.
5. **Embedded Cover Art & ID3 Metadata Tags:** Automatically embeds thumbnail artwork and title/creator metadata tags into `MP3`, `M4A`, `MP4`, and `MKV` files.
6. **Quick Format Profiles & Animated GIF Clips:** One-click profiles for *Mobile 1080p MP4*, *Podcast MP3 192k*, *Studio MP3 320k*, and palette-optimized *Animated GIF* clips.
7. **Persistent Download History:** Remembers recent links privately in browser `localStorage` for instant reloading.
8. **Browser Mode + Cloud Engine Ready:** Includes `netlify/functions/inspect.mjs` for browser previews/direct downloads/HD thumbnails, plus `Dockerfile` and `render.yaml` for free cloud backend hosting.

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
