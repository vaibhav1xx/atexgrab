"""FastAPI server for AteXGrab — Universal Video & Audio Link Downloader."""

from __future__ import annotations

import asyncio
import contextlib
import ipaddress
import mimetypes
import os
import re
import socket
import sys
import urllib.request
from pathlib import Path
from typing import Literal, Optional
from urllib.parse import quote, urlparse

from fastapi import BackgroundTasks, FastAPI, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).resolve().parent.parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from backend.downloader import InvalidURLError, MediaDownloader  # noqa: E402

FRONTEND_DIR = BASE_DIR / "frontend"
DOWNLOADS_DIR = Path(os.environ.get("DOWNLOADS_DIR", str(BASE_DIR / "downloads")))
downloader = MediaDownloader(downloads_dir=DOWNLOADS_DIR)


async def _periodic_cleanup() -> None:
    """Periodically clear expired temp media files so cloud disks stay clean."""
    while True:
        await asyncio.sleep(300)
        await asyncio.to_thread(downloader.cleanup_expired_tasks, 1200)


@contextlib.asynccontextmanager
async def lifespan(_app: FastAPI):
    cleanup_task = asyncio.create_task(_periodic_cleanup())
    try:
        yield
    finally:
        cleanup_task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await cleanup_task


app = FastAPI(
    title="AteXGrab",
    description="Universal Video & Audio Link Downloader powered by yt-dlp and FFmpeg",
    version="1.3.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    allow_private_network=True,
    expose_headers=["Content-Disposition"],
)


class InfoRequest(BaseModel):
    url: str = Field(..., min_length=1, description="Media page URL")


class SearchRequest(BaseModel):
    query: str = Field(..., min_length=1, description="Search keywords")
    limit: int = Field(6, ge=1, le=10)


class PlaylistRequest(BaseModel):
    url: str = Field(..., min_length=1, description="Playlist or multi-item URL")
    limit: int = Field(25, ge=1, le=50)


class DownloadRequest(BaseModel):
    url: str = Field(..., min_length=1, description="Media page URL")
    mode: Literal["video", "audio", "subtitle"] = "video"
    quality: str = "best"
    container: str = "mp4"
    title: Optional[str] = None
    trim_start: Optional[str] = None
    trim_end: Optional[str] = None
    embed_metadata: bool = True
    embed_thumbnail: bool = True
    embed_subtitles: bool = False
    subtitle_lang: str = "en"


class BatchItem(BaseModel):
    url: str
    title: Optional[str] = None


class BatchDownloadRequest(BaseModel):
    items: list[BatchItem] = Field(..., min_length=1, max_length=25)
    mode: Literal["video", "audio"] = "video"
    quality: str = "best"
    container: str = "mp4"
    embed_metadata: bool = True
    embed_thumbnail: bool = True


class BatchZipRequest(BaseModel):
    task_ids: list[str] = Field(..., min_length=1, max_length=50)


def _ascii_fallback_filename(filename: str) -> str:
    """Create an ASCII-safe fallback filename for Content-Disposition."""
    cleaned = re.sub(r"[^\x20-\x7e]", "_", filename)
    cleaned = cleaned.replace('"', "'").replace("\\", "_")
    return cleaned or "download"


def _file_download_response(filepath: Path, filename: str) -> FileResponse:
    """Build a FileResponse with UTF-8 RFC 5987 Content-Disposition headers."""
    media_type, _ = mimetypes.guess_type(str(filepath))
    fallback = _ascii_fallback_filename(filename)
    encoded = quote(filename, safe="")
    headers = {
        "Content-Disposition": f"attachment; filename=\"{fallback}\"; filename*=UTF-8''{encoded}",
        "Cache-Control": "no-store",
    }
    return FileResponse(
        path=str(filepath),
        media_type=media_type or "application/octet-stream",
        headers=headers,
    )


@app.get("/favicon.ico", include_in_schema=False)
async def favicon() -> Response:
    """Serve favicon.ico cleanly without 404s."""
    ico_path = FRONTEND_DIR / "favicon.ico"
    if ico_path.is_file():
        return FileResponse(str(ico_path), media_type="image/x-icon")
    svg_path = FRONTEND_DIR / "favicon.svg"
    if svg_path.is_file():
        return FileResponse(str(svg_path), media_type="image/svg+xml")
    return Response(status_code=204)


@app.get("/api/health")
async def health_check() -> dict:
    """Return server health, yt-dlp version, and FFmpeg availability."""
    return downloader.get_system_status()


@app.post("/api/info")
async def fetch_media_info(payload: InfoRequest) -> dict:
    """Inspect a URL using yt-dlp and return metadata, formats, and subtitle languages."""
    try:
        return await asyncio.to_thread(downloader.extract_info, payload.url)
    except InvalidURLError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Unexpected error: {exc}") from exc


@app.post("/api/search")
async def search_media_items(payload: SearchRequest) -> dict:
    """Search YouTube via yt-dlp when user enters keywords instead of a URL."""
    try:
        results = await asyncio.to_thread(downloader.search_media, payload.query, payload.limit)
        return {"results": results}
    except InvalidURLError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Search error: {exc}") from exc


@app.post("/api/playlist")
async def inspect_playlist(payload: PlaylistRequest) -> dict:
    """Extract entries from a playlist URL for batch selection."""
    try:
        return await asyncio.to_thread(downloader.extract_playlist, payload.url, payload.limit)
    except InvalidURLError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Playlist error: {exc}") from exc


@app.post("/api/download")
async def start_media_download(payload: DownloadRequest) -> dict:
    """Queue a new download task (video, audio, GIF, trimmed clip, or standalone subtitles)."""
    try:
        task = downloader.start_download(
            raw_url=payload.url,
            mode=payload.mode,
            quality=payload.quality,
            container=payload.container,
            title_hint=payload.title,
            trim_start=payload.trim_start,
            trim_end=payload.trim_end,
            embed_metadata=payload.embed_metadata,
            embed_thumbnail=payload.embed_thumbnail,
            embed_subtitles=payload.embed_subtitles,
            subtitle_lang=payload.subtitle_lang,
        )
        return task.to_dict()
    except InvalidURLError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to start download: {exc}") from exc


@app.post("/api/batch")
async def start_batch_download(payload: BatchDownloadRequest) -> dict:
    """Queue multiple URLs at once for batch downloading."""
    try:
        tasks = downloader.start_batch_downloads(
            items=[item.model_dump() for item in payload.items],
            mode=payload.mode,
            quality=payload.quality,
            container=payload.container,
            embed_metadata=payload.embed_metadata,
            embed_thumbnail=payload.embed_thumbnail,
        )
        return {"tasks": [t.to_dict() for t in tasks]}
    except InvalidURLError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to start batch download: {exc}") from exc


@app.post("/api/batch-zip")
async def export_batch_zip(payload: BatchZipRequest, background_tasks: BackgroundTasks) -> FileResponse:
    """Bundle completed batch task files into a downloadable ZIP archive."""
    try:
        zip_path = await asyncio.to_thread(downloader.build_batch_zip, payload.task_ids)
    except RuntimeError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    background_tasks.add_task(lambda p: p.unlink(missing_ok=True), zip_path)
    return _file_download_response(zip_path, zip_path.name)


@app.get("/api/progress/{task_id}")
async def get_download_progress(task_id: str) -> dict:
    """Poll live download progress for a specific task."""
    task = downloader.get_task(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Download task not found.")
    return task.to_dict()


@app.get("/api/tasks")
async def list_download_tasks() -> dict:
    """List recent and active download tasks."""
    return {"tasks": downloader.list_tasks()}


@app.post("/api/cancel/{task_id}")
async def cancel_download_task(task_id: str) -> dict:
    """Cancel an in-progress download task."""
    task = downloader.cancel_task(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Download task not found.")
    return task.to_dict()


@app.delete("/api/tasks/{task_id}")
async def delete_download_task(task_id: str) -> dict:
    """Delete a download task and remove its temporary files."""
    removed = downloader.delete_task(task_id)
    if not removed:
        raise HTTPException(status_code=404, detail="Download task not found.")
    return {"deleted": True, "task_id": task_id}


@app.get("/api/file/{task_id}")
async def download_completed_file(task_id: str) -> FileResponse:
    """Stream the completed media file to the browser as a download attachment."""
    task = downloader.get_task(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Download task not found.")
    if task.status != "completed" or not task.filepath or not task.filepath.is_file():
        raise HTTPException(status_code=409, detail="File is not ready for download.")

    filename = task.filename or task.filepath.name
    return _file_download_response(task.filepath, filename)


def _is_public_http_url(url: str) -> bool:
    """Validate public http/https URLs before fetching thumbnails."""
    parsed = urlparse(url)
    if parsed.scheme.lower() not in {"http", "https"} or not parsed.hostname:
        return False
    host = parsed.hostname.lower()
    if host in {"localhost", "127.0.0.1", "0.0.0.0", "::1"} or host.endswith(".local"):
        return False
    try:
        ip = ipaddress.ip_address(socket.gethostbyname(host))
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
            return False
    except OSError:
        return False
    return True


def _fetch_remote_image(url: str) -> tuple[bytes, str]:
    req = urllib.request.Request(url, headers={"User-Agent": "AteXGrab/1.2"})
    with urllib.request.urlopen(req, timeout=8) as res:
        ctype = (res.headers.get("Content-Type") or "image/jpeg").split(";")[0].strip().lower()
        if not ctype.startswith("image/"):
            raise HTTPException(status_code=415, detail="Remote URL is not an image.")
        data = res.read(10 * 1024 * 1024)
        return data, ctype


@app.get("/api/thumbnail-proxy")
async def thumbnail_proxy(url: str, filename: str = "thumbnail.jpg", inline: bool = False) -> Response:
    """Fetch remote thumbnails server-side to bypass CDN hotlink/CORP blocks or trigger download."""
    if not _is_public_http_url(url):
        raise HTTPException(status_code=400, detail="Invalid thumbnail URL.")
    try:
        data, ctype = await asyncio.to_thread(_fetch_remote_image, url)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to fetch thumbnail: {exc}") from exc

    safe_name = _ascii_fallback_filename(filename)
    disposition = "inline" if inline else f'attachment; filename="{safe_name}"'
    return Response(
        content=data,
        media_type=ctype,
        headers={"Content-Disposition": disposition, "Cache-Control": "no-store"},
    )


if FRONTEND_DIR.is_dir():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("backend.main:app", host="127.0.0.1", port=8000, reload=False)
