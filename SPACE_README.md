---
title: AteXGrab Engine
emoji: ⬇️
colorFrom: blue
colorTo: gray
sdk: docker
app_port: 7860
pinned: false
---

# AteXGrab Backend (Docker Space)

FastAPI + `yt-dlp` + `FFmpeg` backend for [AteXGrab](https://atexgrab.pages.dev).

## Optional Secret
If YouTube flags the shared Space IP with a bot check, add a Space Secret named `YTDLP_COOKIES_B64` containing a base64-encoded Netscape `cookies.txt` file.
