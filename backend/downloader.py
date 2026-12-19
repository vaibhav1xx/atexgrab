"""Modular wrapper around yt-dlp and FFmpeg for AteXGrab."""

from __future__ import annotations

import base64
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
import uuid
import zipfile
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional
from urllib.parse import urlparse

import yt_dlp
from yt_dlp.utils import download_range_func


class DownloadCancelledError(Exception):
    """Raised inside yt-dlp progress hook when a user cancels a download."""


class InvalidURLError(ValueError):
    """Raised when the provided URL or parameter is invalid."""


def format_duration(seconds: Optional[float | int]) -> str:
    """Format seconds into HH:MM:SS or MM:SS."""
    if seconds is None or seconds < 0:
        return "Live / Unknown"
    total = int(round(seconds))
    hours, rem = divmod(total, 3600)
    minutes, secs = divmod(rem, 60)
    if hours > 0:
        return f"{hours:d}:{minutes:02d}:{secs:02d}"
    return f"{minutes:d}:{secs:02d}"


def format_bytes(num_bytes: Optional[float | int]) -> str:
    """Format byte counts into human-readable sizes."""
    if not num_bytes or num_bytes <= 0:
        return "Unknown size"
    value = float(num_bytes)
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if value < 1024.0 or unit == "TB":
            return f"{value:.1f} {unit}" if unit != "B" else f"{int(value)} B"
        value /= 1024.0
    return f"{value:.1f} TB"


def format_speed(speed_bps: Optional[float]) -> str:
    """Format download speed in bytes/sec."""
    if not speed_bps or speed_bps <= 0:
        return "--"
    return f"{format_bytes(speed_bps)}/s"


def format_eta(eta_seconds: Optional[float | int]) -> str:
    """Format ETA in seconds."""
    if eta_seconds is None or eta_seconds < 0:
        return "--"
    total = int(eta_seconds)
    hours, rem = divmod(total, 3600)
    minutes, secs = divmod(rem, 60)
    if hours > 0:
        return f"{hours:d}h {minutes:02d}m {secs:02d}s"
    if minutes > 0:
        return f"{minutes:d}m {secs:02d}s"
    return f"{secs:d}s"


def parse_timestamp(raw: Optional[str]) -> Optional[float]:
    """Parse SS, MM:SS, or HH:MM:SS timestamp strings into seconds."""
    if raw is None:
        return None
    text = raw.strip()
    if not text:
        return None
    parts = text.split(":")
    if len(parts) > 3:
        raise InvalidURLError(f"Invalid timestamp '{raw}'. Use SS, MM:SS, or HH:MM:SS.")
    try:
        nums = [float(p) for p in parts]
    except ValueError as exc:
        raise InvalidURLError(f"Invalid timestamp '{raw}'. Use numbers like 00:15 or 1:30.") from exc
    if any(n < 0 for n in nums):
        raise InvalidURLError("Trim timestamps cannot be negative.")
    if len(nums) == 1:
        return nums[0]
    if len(nums) == 2:
        return nums[0] * 60.0 + nums[1]
    return nums[0] * 3600.0 + nums[1] * 60.0 + nums[2]


def sanitize_url(raw_url: str) -> str:
    """Validate and normalize a user-supplied HTTP/HTTPS URL."""
    url = (raw_url or "").strip()
    if not url:
        raise InvalidURLError("Please paste a valid video or audio URL.")

    parsed = urlparse(url)
    if parsed.scheme.lower() not in {"http", "https"} or not parsed.netloc:
        raise InvalidURLError("URL must start with http:// or https:// and include a valid domain.")
    return url


def _resolve_cookies_file() -> Optional[str]:
    """Optional yt-dlp cookies file from YTDLP_COOKIES_FILE or base64 YTDLP_COOKIES_B64 env var."""
    file_path = os.environ.get("YTDLP_COOKIES_FILE", "").strip()
    if file_path and Path(file_path).is_file():
        return file_path

    b64_data = os.environ.get("YTDLP_COOKIES_B64", "").strip()
    if b64_data:
        try:
            target = Path(tempfile.gettempdir()) / "atexgrab_cookies.txt"
            target.write_bytes(base64.b64decode(b64_data))
            return str(target)
        except Exception:
            return None
    return None


def find_ffmpeg() -> dict[str, Any]:
    """Locate ffmpeg and ffprobe executables on PATH or common Windows paths."""
    ffmpeg_path = shutil.which("ffmpeg")
    ffprobe_path = shutil.which("ffprobe")

    if not ffmpeg_path and os.name == "nt":
        candidates = [
            Path("C:/ffmpeg/bin/ffmpeg.exe"),
            Path("C:/Program Files/ffmpeg/bin/ffmpeg.exe"),
            Path.home() / "scoop/shims/ffmpeg.exe",
            Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft/WinGet/Links/ffmpeg.exe",
        ]
        winget_pkgs = Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft/WinGet/Packages"
        if winget_pkgs.is_dir():
            candidates.extend(winget_pkgs.glob("Gyan.FFmpeg*/**/bin/ffmpeg.exe"))
            candidates.extend(winget_pkgs.glob("BtbN.FFmpeg*/**/bin/ffmpeg.exe"))

        for candidate in candidates:
            if candidate.is_file():
                ffmpeg_path = str(candidate)
                probe_candidate = candidate.with_name("ffprobe.exe")
                if probe_candidate.is_file():
                    ffprobe_path = str(probe_candidate)
                break

    return {
        "available": bool(ffmpeg_path),
        "ffmpeg_path": ffmpeg_path,
        "ffprobe_path": ffprobe_path,
        "location_dir": str(Path(ffmpeg_path).parent) if ffmpeg_path else None,
    }


def _clean_codec_name(codec: Optional[str]) -> str:
    """Shorten codec identifiers for clean UI display."""
    if not codec or codec == "none":
        return ""
    c = codec.lower()
    if c.startswith("avc1") or c == "h264":
        return "H.264"
    if c.startswith("hev1") or c.startswith("hvc1") or c == "hevc":
        return "H.265"
    if c.startswith("vp09") or c == "vp9":
        return "VP9"
    if c.startswith("av01") or c == "av1":
        return "AV1"
    if c.startswith("mp4a"):
        return "AAC"
    if c == "opus":
        return "Opus"
    return codec.split(".")[0].upper()


def _estimate_size(fmt: dict[str, Any]) -> Optional[int]:
    """Return filesize or approximate filesize in bytes if known."""
    size = fmt.get("filesize") or fmt.get("filesize_approx")
    if size:
        return int(size)
    tbr = fmt.get("tbr")
    duration = fmt.get("duration")
    if tbr and duration:
        return int((float(tbr) * 1000.0 / 8.0) * float(duration))
    return None


def _friendly_ytdlp_error(exc: Exception) -> str:
    """Convert raw yt-dlp exceptions into user-friendly error messages."""
    msg = str(exc)
    msg = re.sub(r"\x1b\[[0-9;]*m", "", msg)
    msg = re.sub(r"^ERROR:\s*", "", msg).strip()
    lower = msg.lower()
    if "unsupported url" in lower:
        return "This link is not from a supported site or does not point to downloadable media."
    if "private video" in lower or "login" in lower or "sign in" in lower:
        return "This content is private or requires authentication to access."
    if "video unavailable" in lower or "has been removed" in lower:
        return "This video is unavailable or has been removed."
    if "ffmpeg" in lower and ("not installed" in lower or "not found" in lower):
        return "FFmpeg is required for this format/conversion. Install FFmpeg or pick a single-file format."
    return msg or "Failed to process media URL."


@dataclass
class DownloadTask:
    """Represents the state of a single download task."""

    task_id: str
    url: str
    mode: str
    quality: str
    container: str
    title: str = "Preparing download..."
    trim_start: Optional[float] = None
    trim_end: Optional[float] = None
    embed_metadata: bool = True
    embed_thumbnail: bool = True
    embed_subtitles: bool = False
    subtitle_lang: str = "en"
    status: str = "queued"
    stage: str = "Queued..."
    progress: float = 0.0
    downloaded_bytes: int = 0
    total_bytes: Optional[int] = None
    speed_bps: Optional[float] = None
    eta_seconds: Optional[float] = None
    filename: Optional[str] = None
    filepath: Optional[Path] = None
    filesize: Optional[int] = None
    error: Optional[str] = None
    created_at: float = field(default_factory=time.time)
    updated_at: float = field(default_factory=time.time)
    cancel_event: threading.Event = field(default_factory=threading.Event)

    def to_dict(self) -> dict[str, Any]:
        """Serialize task status for JSON API responses."""
        return {
            "task_id": self.task_id,
            "url": self.url,
            "mode": self.mode,
            "quality": self.quality,
            "container": self.container,
            "title": self.title,
            "trim_start": self.trim_start,
            "trim_end": self.trim_end,
            "status": self.status,
            "stage": self.stage,
            "progress": round(self.progress, 1),
            "downloaded_bytes": self.downloaded_bytes,
            "downloaded_human": format_bytes(self.downloaded_bytes),
            "total_bytes": self.total_bytes,
            "total_human": format_bytes(self.total_bytes),
            "speed_bps": self.speed_bps,
            "speed_human": format_speed(self.speed_bps),
            "eta_seconds": self.eta_seconds,
            "eta_human": format_eta(self.eta_seconds),
            "filename": self.filename,
            "filesize": self.filesize,
            "filesize_human": format_bytes(self.filesize),
            "download_url": f"/api/file/{self.task_id}" if self.status == "completed" and self.filepath else None,
            "error": self.error,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }


class MediaDownloader:
    """Coordinates metadata inspection, search, playlists, subtitles, and background downloads."""

    def __init__(self, downloads_dir: Path, max_workers: int = 3) -> None:
        self.downloads_dir = downloads_dir
        self.downloads_dir.mkdir(parents=True, exist_ok=True)
        self._tasks: dict[str, DownloadTask] = {}
        self._lock = threading.Lock()
        self._executor = ThreadPoolExecutor(max_workers=max_workers, thread_name_prefix="atexgrab")

    def cleanup_expired_tasks(self, max_age_seconds: int = 1200) -> int:
        """Delete finished tasks and their temporary files older than max_age_seconds."""
        cutoff = time.time() - max_age_seconds
        removed_ids: list[str] = []
        with self._lock:
            for tid, task in list(self._tasks.items()):
                if task.status in {"completed", "error", "cancelled"} and task.updated_at < cutoff:
                    removed_ids.append(tid)
                    del self._tasks[tid]

        for tid in removed_ids:
            task_dir = self.downloads_dir / tid
            if task_dir.exists():
                shutil.rmtree(task_dir, ignore_errors=True)

        zip_dir = self.downloads_dir / "_zips"
        if zip_dir.is_dir():
            for zf in zip_dir.glob("*.zip"):
                try:
                    if zf.stat().st_mtime < cutoff:
                        zf.unlink(missing_ok=True)
                except OSError:
                    pass
        return len(removed_ids)

    def get_system_status(self) -> dict[str, Any]:
        """Return yt-dlp version and FFmpeg availability."""
        ffmpeg_info = find_ffmpeg()
        return {
            "status": "ok",
            "yt_dlp_version": yt_dlp.version.__version__,
            "ffmpeg": ffmpeg_info,
        }

    def search_media(self, raw_query: str, limit: int = 6) -> list[dict[str, Any]]:
        """Search YouTube via yt-dlp ytsearch for keyword/handle queries."""
        query = (raw_query or "").strip()
        if not query:
            raise InvalidURLError("Please enter a search term or paste a media URL.")

        safe_limit = max(1, min(int(limit), 10))
        ydl_opts: dict[str, Any] = {
            "quiet": True,
            "no_warnings": True,
            "extract_flat": True,
            "skip_download": True,
        }
        cookies_file = _resolve_cookies_file()
        if cookies_file:
            ydl_opts["cookiefile"] = cookies_file
        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                result = ydl.extract_info(f"ytsearch{safe_limit}:{query}", download=False)
        except Exception as exc:
            raise RuntimeError(_friendly_ytdlp_error(exc)) from exc

        entries = (result or {}).get("entries") or []
        items: list[dict[str, Any]] = []
        for entry in entries:
            if not entry:
                continue
            vid_id = entry.get("id") or ""
            url = entry.get("url") or entry.get("webpage_url") or (f"https://www.youtube.com/watch?v={vid_id}" if vid_id else "")
            if url and not url.startswith("http"):
                url = f"https://www.youtube.com/watch?v={url}"
            thumbs = entry.get("thumbnails") or []
            thumb = entry.get("thumbnail") or (thumbs[-1].get("url") if thumbs else None)
            if not thumb and vid_id:
                thumb = f"https://i.ytimg.com/vi/{vid_id}/hqdefault.jpg"
            duration = entry.get("duration")
            items.append(
                {
                    "id": vid_id,
                    "title": entry.get("title") or "Untitled Video",
                    "uploader": entry.get("uploader") or entry.get("channel") or "YouTube",
                    "duration": duration,
                    "duration_human": format_duration(duration) if duration else "--:--",
                    "thumbnail": thumb,
                    "url": url,
                    "view_count": entry.get("view_count"),
                }
            )
        return items

    def extract_playlist(self, raw_url: str, limit: int = 25) -> dict[str, Any]:
        """Inspect a playlist or multi-entry URL without downloading items."""
        url = sanitize_url(raw_url)
        safe_limit = max(1, min(int(limit), 50))
        ydl_opts: dict[str, Any] = {
            "quiet": True,
            "no_warnings": True,
            "extract_flat": "in_playlist",
            "skip_download": True,
            "playlistend": safe_limit,
        }
        cookies_file = _resolve_cookies_file()
        if cookies_file:
            ydl_opts["cookiefile"] = cookies_file
        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                info = ydl.extract_info(url, download=False)
        except Exception as exc:
            raise RuntimeError(_friendly_ytdlp_error(exc)) from exc

        if not info or "entries" not in info:
            raise RuntimeError("This URL does not appear to be a multi-item playlist.")

        raw_entries = [e for e in (info.get("entries") or []) if e]
        items: list[dict[str, Any]] = []
        for idx, entry in enumerate(raw_entries[:safe_limit], start=1):
            vid_id = entry.get("id") or ""
            entry_url = entry.get("url") or entry.get("webpage_url") or ""
            if entry_url and not entry_url.startswith("http") and vid_id:
                entry_url = f"https://www.youtube.com/watch?v={vid_id}"
            thumbs = entry.get("thumbnails") or []
            thumb = entry.get("thumbnail") or (thumbs[-1].get("url") if thumbs else None)
            if not thumb and vid_id and "youtu" in (info.get("webpage_url") or url):
                thumb = f"https://i.ytimg.com/vi/{vid_id}/mqdefault.jpg"
            duration = entry.get("duration")
            items.append(
                {
                    "index": idx,
                    "id": vid_id,
                    "title": entry.get("title") or f"Item #{idx}",
                    "uploader": entry.get("uploader") or entry.get("channel") or info.get("uploader") or "Creator",
                    "duration": duration,
                    "duration_human": format_duration(duration) if duration else "--:--",
                    "thumbnail": thumb,
                    "url": entry_url or url,
                }
            )

        return {
            "is_playlist": True,
            "title": info.get("title") or "Playlist",
            "uploader": info.get("uploader") or info.get("channel") or "Playlist",
            "count": len(items),
            "entries": items,
        }

    def extract_info(self, raw_url: str) -> dict[str, Any]:
        """Fetch metadata and build curated Video + Audio quality choices and subtitle options."""
        url = sanitize_url(raw_url)
        ffmpeg_info = find_ffmpeg()

        ydl_opts: dict[str, Any] = {
            "quiet": True,
            "no_warnings": True,
            "noplaylist": True,
            "skip_download": True,
            "extract_flat": False,
        }
        if ffmpeg_info["location_dir"]:
            ydl_opts["ffmpeg_location"] = ffmpeg_info["location_dir"]
        cookies_file = _resolve_cookies_file()
        if cookies_file:
            ydl_opts["cookiefile"] = cookies_file

        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                info = ydl.extract_info(url, download=False)
        except Exception as exc:
            raise RuntimeError(_friendly_ytdlp_error(exc)) from exc

        if not info:
            raise RuntimeError("No media information could be extracted from this URL.")

        if "entries" in info and info["entries"]:
            first_entry = next((entry for entry in info["entries"] if entry), None)
            if not first_entry:
                raise RuntimeError("This playlist or collection contains no downloadable items.")
            info = first_entry

        duration = info.get("duration")
        formats = info.get("formats") or []
        for fmt in formats:
            if duration and "duration" not in fmt:
                fmt["duration"] = duration

        video_options = self._build_video_options(formats, ffmpeg_info["available"])
        audio_options = self._build_audio_options(formats, ffmpeg_info["available"])
        subtitles = self._build_subtitle_options(info)

        thumbnails = info.get("thumbnails") or []
        thumbnail = info.get("thumbnail")
        if not thumbnail and thumbnails:
            thumbnail = thumbnails[-1].get("url")

        uploader = info.get("uploader") or info.get("channel") or info.get("creator") or "Unknown Creator"
        platform = info.get("extractor_key") or info.get("extractor") or "Web"

        return {
            "id": info.get("id") or "",
            "title": info.get("title") or "Untitled Media",
            "uploader": uploader,
            "platform": platform,
            "duration": duration,
            "duration_human": format_duration(duration),
            "thumbnail": thumbnail,
            "webpage_url": info.get("webpage_url") or url,
            "view_count": info.get("view_count"),
            "is_live": bool(info.get("is_live")),
            "ffmpeg_available": ffmpeg_info["available"],
            "video_options": video_options,
            "audio_options": audio_options,
            "subtitles": subtitles,
        }

    def _build_subtitle_options(self, info: dict[str, Any]) -> list[dict[str, Any]]:
        """Extract clean subtitle/caption language choices."""
        manual = info.get("subtitles") or {}
        auto = info.get("automatic_captions") or {}
        priority = ["en", "hi", "es", "fr", "de", "ja", "ko", "pt", "ar", "zh-Hans", "zh"]

        seen: set[str] = set()
        results: list[dict[str, Any]] = []

        def add_lang(code: str, tracks: list[dict[str, Any]], is_auto: bool) -> None:
            if code in seen or code == "live_chat":
                return
            seen.add(code)
            name = code
            if tracks and isinstance(tracks[0], dict) and tracks[0].get("name"):
                name = tracks[0]["name"]
            results.append({"code": code, "name": name, "auto": is_auto})

        for code in priority:
            if code in manual:
                add_lang(code, manual[code], False)
        for code, tracks in manual.items():
            add_lang(code, tracks, False)
        for code in priority:
            if code in auto:
                add_lang(code, auto[code], True)

        return results[:25]

    def _build_video_options(self, formats: list[dict[str, Any]], ffmpeg_available: bool) -> list[dict[str, Any]]:
        """Create a clean, deduplicated list of video quality presets."""
        audio_only = [
            f for f in formats
            if f.get("vcodec") == "none" and f.get("acodec") not in (None, "none")
        ]
        best_audio = max(
            audio_only,
            key=lambda f: (f.get("abr") or 0, _estimate_size(f) or 0),
            default=None,
        )
        best_audio_size = _estimate_size(best_audio) if best_audio else 0

        progressive = [
            f for f in formats
            if f.get("vcodec") not in (None, "none") and f.get("acodec") not in (None, "none")
        ]
        video_only = [
            f for f in formats
            if f.get("vcodec") not in (None, "none") and f.get("acodec") == "none"
        ]

        heights = sorted(
            {
                int(f["height"])
                for f in (progressive + video_only)
                if f.get("height") and int(f["height"]) >= 144
            },
            reverse=True,
        )

        options: list[dict[str, Any]] = []
        top_progressive = max(progressive, key=lambda f: (f.get("height") or 0, f.get("tbr") or 0), default=None)
        top_video = max(video_only, key=lambda f: (f.get("height") or 0, f.get("tbr") or 0), default=None)
        best_height = max(
            (top_video.get("height") or 0) if top_video else 0,
            (top_progressive.get("height") or 0) if top_progressive else 0,
        )
        best_size_est = None
        if ffmpeg_available and top_video:
            v_sz = _estimate_size(top_video)
            if v_sz:
                best_size_est = v_sz + (best_audio_size or 0)
        elif top_progressive:
            best_size_est = _estimate_size(top_progressive)

        options.append(
            {
                "id": "best",
                "label": f"Best Quality ({best_height}p)" if best_height else "Best Available Quality",
                "badge": "Recommended",
                "height": best_height or None,
                "fps": (top_video or top_progressive or {}).get("fps"),
                "codec": _clean_codec_name((top_video or top_progressive or {}).get("vcodec")) or "Auto",
                "size_bytes": best_size_est,
                "size_human": f"~{format_bytes(best_size_est)}" if best_size_est else "Auto size",
                "requires_ffmpeg": bool(top_video and not top_progressive) if not ffmpeg_available else False,
                "available": True,
                "note": "Highest resolution + best audio" if ffmpeg_available else "Best single-file stream",
            }
        )

        quality_labels = {
            2160: "4K UHD",
            1440: "2K QHD",
            1080: "Full HD",
            720: "HD",
            480: "SD",
            360: "Data Saver",
            240: "Low",
            144: "Minimal",
        }

        for h in heights:
            prog_at_h = [f for f in progressive if int(f.get("height") or 0) == h]
            vid_at_h = [f for f in video_only if int(f.get("height") or 0) == h]
            best_prog = max(prog_at_h, key=lambda f: (f.get("fps") or 0, f.get("tbr") or 0), default=None)
            best_vid = max(
                vid_at_h,
                key=lambda f: (
                    1 if str(f.get("vcodec") or "").startswith("avc1") else 0,
                    f.get("fps") or 0,
                    f.get("tbr") or 0,
                ),
                default=None,
            )

            chosen = best_vid if (ffmpeg_available and best_vid) else (best_prog or best_vid)
            if not chosen:
                continue

            requires_ffmpeg = best_prog is None
            available = ffmpeg_available or (best_prog is not None)
            est_size = _estimate_size(chosen)
            if chosen is best_vid and est_size and best_audio_size:
                est_size += best_audio_size

            fps = chosen.get("fps")
            fps_int = int(round(fps)) if fps and fps > 30 else None
            tag = quality_labels.get(h, f"{h}p")
            label = f"{h}p" + (f" {fps_int}fps" if fps_int else "")
            codec = _clean_codec_name(chosen.get("vcodec")) or "Auto"

            options.append(
                {
                    "id": str(h),
                    "label": label,
                    "badge": tag,
                    "height": h,
                    "fps": fps,
                    "codec": codec,
                    "size_bytes": est_size,
                    "size_human": f"~{format_bytes(est_size)}" if est_size else "Size unknown",
                    "requires_ffmpeg": requires_ffmpeg,
                    "available": available,
                    "note": (
                        "Requires FFmpeg to merge"
                        if (requires_ffmpeg and not ffmpeg_available)
                        else ("Single file" if best_prog and not ffmpeg_available else "Video + Audio merged")
                    ),
                }
            )

        return options

    def _build_audio_options(self, formats: list[dict[str, Any]], ffmpeg_available: bool) -> list[dict[str, Any]]:
        """Create audio extraction / download presets."""
        audio_only = [
            f for f in formats
            if f.get("vcodec") == "none" and f.get("acodec") not in (None, "none")
        ]
        best_audio = max(
            audio_only,
            key=lambda f: (f.get("abr") or 0, _estimate_size(f) or 0),
            default=None,
        )
        orig_size = _estimate_size(best_audio) if best_audio else None
        orig_ext = (best_audio.get("ext") or "m4a").upper() if best_audio else "M4A/WEBM"

        return [
            {
                "id": "mp3-320",
                "audio_format": "mp3",
                "bitrate": "320",
                "label": "MP3 — 320 kbps",
                "badge": "Studio Quality",
                "codec": "MP3",
                "size_human": "Converted via FFmpeg",
                "requires_ffmpeg": True,
                "available": ffmpeg_available,
                "note": "Universal compatibility, high bitrate" if ffmpeg_available else "Requires FFmpeg",
            },
            {
                "id": "mp3-192",
                "audio_format": "mp3",
                "bitrate": "192",
                "label": "MP3 — 192 kbps",
                "badge": "Podcast / Balanced",
                "codec": "MP3",
                "size_human": "Converted via FFmpeg",
                "requires_ffmpeg": True,
                "available": ffmpeg_available,
                "note": "Smaller file size, crisp audio" if ffmpeg_available else "Requires FFmpeg",
            },
            {
                "id": "m4a-best",
                "audio_format": "m4a",
                "bitrate": "0",
                "label": "M4A — Best AAC",
                "badge": "Apple / Mobile",
                "codec": "AAC",
                "size_human": "Converted via FFmpeg",
                "requires_ffmpeg": True,
                "available": ffmpeg_available,
                "note": "Clean AAC with cover art" if ffmpeg_available else "Requires FFmpeg",
            },
            {
                "id": "wav-lossless",
                "audio_format": "wav",
                "bitrate": "0",
                "label": "WAV — Uncompressed",
                "badge": "Editing",
                "codec": "PCM",
                "size_human": "Large lossless file",
                "requires_ffmpeg": True,
                "available": ffmpeg_available,
                "note": "Uncompressed audio for DAWs" if ffmpeg_available else "Requires FFmpeg",
            },
            {
                "id": "audio-best",
                "audio_format": "best",
                "bitrate": "0",
                "label": f"Original Audio ({orig_ext})",
                "badge": "No Re-encode",
                "codec": orig_ext,
                "size_human": f"~{format_bytes(orig_size)}" if orig_size else "Original size",
                "requires_ffmpeg": False,
                "available": True,
                "note": "Fastest download, works without FFmpeg",
            },
        ]

    def start_download(
        self,
        raw_url: str,
        mode: str = "video",
        quality: str = "best",
        container: str = "mp4",
        title_hint: Optional[str] = None,
        trim_start: Optional[str] = None,
        trim_end: Optional[str] = None,
        embed_metadata: bool = True,
        embed_thumbnail: bool = True,
        embed_subtitles: bool = False,
        subtitle_lang: str = "en",
    ) -> DownloadTask:
        """Queue a background yt-dlp download job and return the task object."""
        url = sanitize_url(raw_url)
        normalized_mode = "audio" if mode == "audio" else ("subtitle" if mode == "subtitle" else "video")
        normalized_container = (container or ("mp3" if normalized_mode == "audio" else "mp4")).lower()

        start_sec = parse_timestamp(trim_start)
        end_sec = parse_timestamp(trim_end)
        if start_sec is not None and end_sec is not None and end_sec <= start_sec:
            raise InvalidURLError("Trim end time must be greater than start time.")

        task_id = uuid.uuid4().hex[:12]
        task = DownloadTask(
            task_id=task_id,
            url=url,
            mode=normalized_mode,
            quality=quality or "best",
            container=normalized_container,
            title=title_hint or "Fetching media info...",
            trim_start=start_sec,
            trim_end=end_sec,
            embed_metadata=embed_metadata,
            embed_thumbnail=embed_thumbnail,
            embed_subtitles=embed_subtitles,
            subtitle_lang=(subtitle_lang or "en").strip(),
        )
        with self._lock:
            self._tasks[task_id] = task

        self._executor.submit(self._run_download, task)
        return task

    def start_batch_downloads(
        self,
        items: list[dict[str, str]],
        mode: str = "video",
        quality: str = "best",
        container: str = "mp4",
        embed_metadata: bool = True,
        embed_thumbnail: bool = True,
    ) -> list[DownloadTask]:
        """Queue up to 25 downloads in one batch."""
        if not items:
            raise InvalidURLError("No items selected for batch download.")
        created: list[DownloadTask] = []
        for item in items[:25]:
            url = item.get("url") or ""
            title = item.get("title")
            task = self.start_download(
                raw_url=url,
                mode=mode,
                quality=quality,
                container=container,
                title_hint=title,
                embed_metadata=embed_metadata,
                embed_thumbnail=embed_thumbnail,
            )
            created.append(task)
        return created

    def build_batch_zip(self, task_ids: list[str]) -> Path:
        """Package completed download files into a temporary ZIP archive."""
        completed_files: list[Path] = []
        with self._lock:
            for tid in task_ids:
                t = self._tasks.get(tid.strip())
                if t and t.status == "completed" and t.filepath and t.filepath.is_file():
                    completed_files.append(t.filepath)

        if not completed_files:
            raise RuntimeError("No completed files found for the selected tasks.")

        zip_dir = self.downloads_dir / "_zips"
        zip_dir.mkdir(parents=True, exist_ok=True)
        zip_path = zip_dir / f"AteXGrab-Batch-{uuid.uuid4().hex[:8]}.zip"

        seen_names: dict[str, int] = {}
        with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_STORED) as zf:
            for fp in completed_files:
                arcname = fp.name
                if arcname in seen_names:
                    seen_names[arcname] += 1
                    arcname = f"{fp.stem}_{seen_names[arcname]}{fp.suffix}"
                else:
                    seen_names[arcname] = 0
                zf.write(fp, arcname=arcname)

        return zip_path

    def get_task(self, task_id: str) -> Optional[DownloadTask]:
        """Fetch a task by ID."""
        with self._lock:
            return self._tasks.get(task_id)

    def list_tasks(self) -> list[dict[str, Any]]:
        """Return all tracked tasks newest-first."""
        with self._lock:
            tasks = sorted(self._tasks.values(), key=lambda t: t.created_at, reverse=True)
            return [t.to_dict() for t in tasks]

    def cancel_task(self, task_id: str) -> Optional[DownloadTask]:
        """Signal cancellation for an active task."""
        with self._lock:
            task = self._tasks.get(task_id)
            if not task:
                return None
            if task.status in {"queued", "downloading", "processing"}:
                task.cancel_event.set()
                task.stage = "Cancelling..."
                task.updated_at = time.time()
            return task

    def delete_task(self, task_id: str) -> bool:
        """Remove a task and delete its downloaded folder from disk."""
        with self._lock:
            task = self._tasks.get(task_id)
            if not task:
                return False
            if task.status in {"queued", "downloading", "processing"}:
                task.cancel_event.set()
            del self._tasks[task_id]

        task_dir = self.downloads_dir / task_id
        if task_dir.exists():
            shutil.rmtree(task_dir, ignore_errors=True)
        return True

    def _run_download(self, task: DownloadTask) -> None:
        """Worker thread executing yt-dlp download, optional GIF conversion, and hooks."""
        task_dir = self.downloads_dir / task.task_id
        task_dir.mkdir(parents=True, exist_ok=True)
        ffmpeg_info = find_ffmpeg()
        recorded_final_path: Optional[Path] = None

        def progress_hook(d: dict[str, Any]) -> None:
            if task.cancel_event.is_set():
                raise DownloadCancelledError("Download cancelled by user.")

            status = d.get("status")
            now = time.time()
            with self._lock:
                task.updated_at = now
                if status == "downloading":
                    task.status = "downloading"
                    downloaded = int(d.get("downloaded_bytes") or 0)
                    total = d.get("total_bytes") or d.get("total_bytes_estimate")
                    task.downloaded_bytes = downloaded
                    task.total_bytes = int(total) if total else None
                    task.speed_bps = d.get("speed")
                    task.eta_seconds = d.get("eta")
                    if total and total > 0:
                        task.progress = min(99.5, (downloaded / float(total)) * 100.0)
                    info_dict = d.get("info_dict") or {}
                    vcodec = info_dict.get("vcodec")
                    acodec = info_dict.get("acodec")
                    if task.mode == "audio":
                        task.stage = "Downloading audio stream..."
                    elif vcodec and vcodec != "none" and acodec == "none":
                        task.stage = "Downloading video stream..."
                    elif acodec and acodec != "none" and vcodec == "none":
                        task.stage = "Downloading audio stream..."
                    else:
                        task.stage = "Downloading media..."
                elif status == "finished":
                    task.status = "processing"
                    task.progress = 99.0
                    task.speed_bps = None
                    task.eta_seconds = 0
                    task.stage = "Finalizing stream..."

        def postprocessor_hook(d: dict[str, Any]) -> None:
            nonlocal recorded_final_path
            if task.cancel_event.is_set():
                raise DownloadCancelledError("Download cancelled by user.")
            status = d.get("status")
            with self._lock:
                task.updated_at = time.time()
                if status in {"started", "processing"}:
                    task.status = "processing"
                    task.stage = "Processing with FFmpeg (muxing / tags)..."
                elif status == "finished":
                    fp = (d.get("info_dict") or {}).get("filepath")
                    if fp:
                        recorded_final_path = Path(fp)

        try:
            with self._lock:
                task.status = "downloading"
                task.stage = "Resolving media streams..."
                task.updated_at = time.time()

            ydl_opts = self._build_ydl_options(
                task=task,
                task_dir=task_dir,
                ffmpeg_info=ffmpeg_info,
                progress_hook=progress_hook,
                postprocessor_hook=postprocessor_hook,
            )

            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                info = ydl.extract_info(task.url, download=True)
                if info:
                    if "entries" in info and info["entries"]:
                        info = next((e for e in info["entries"] if e), info)
                    with self._lock:
                        task.title = info.get("title") or task.title

            if task.cancel_event.is_set():
                raise DownloadCancelledError("Download cancelled by user.")

            final_file = self._resolve_output_file(task_dir, recorded_final_path, task.mode)
            if not final_file or not final_file.is_file():
                raise RuntimeError("Download finished, but no output file was produced.")

            # Convert to animated GIF if requested
            if task.mode == "video" and task.container == "gif":
                if not ffmpeg_info["ffmpeg_path"]:
                    raise RuntimeError("FFmpeg is required to create animated GIF clips.")
                with self._lock:
                    task.status = "processing"
                    task.stage = "Rendering optimized GIF with FFmpeg..."
                    task.updated_at = time.time()
                gif_path = final_file.with_suffix(".gif")
                cmd = [
                    ffmpeg_info["ffmpeg_path"],
                    "-y",
                    "-i",
                    str(final_file),
                    "-vf",
                    "fps=12,scale=480:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse",
                    str(gif_path),
                ]
                proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
                if proc.returncode != 0 or not gif_path.is_file():
                    raise RuntimeError("FFmpeg failed to convert clip to GIF.")
                try:
                    final_file.unlink()
                except OSError:
                    pass
                final_file = gif_path

            with self._lock:
                task.status = "completed"
                task.stage = "Ready to save"
                task.progress = 100.0
                task.filepath = final_file
                task.filename = final_file.name
                task.filesize = final_file.stat().st_size
                task.speed_bps = None
                task.eta_seconds = 0
                task.updated_at = time.time()

        except DownloadCancelledError:
            shutil.rmtree(task_dir, ignore_errors=True)
            with self._lock:
                task.status = "cancelled"
                task.stage = "Cancelled"
                task.error = "Download was cancelled."
                task.speed_bps = None
                task.eta_seconds = None
                task.updated_at = time.time()
        except Exception as exc:
            shutil.rmtree(task_dir, ignore_errors=True)
            with self._lock:
                task.status = "error"
                task.stage = "Failed"
                task.error = _friendly_ytdlp_error(exc)
                task.speed_bps = None
                task.eta_seconds = None
                task.updated_at = time.time()

    def _build_ydl_options(
        self,
        task: DownloadTask,
        task_dir: Path,
        ffmpeg_info: dict[str, Any],
        progress_hook: Any,
        postprocessor_hook: Any,
    ) -> dict[str, Any]:
        """Construct yt-dlp options for video, audio, GIF, trim, metadata, and subtitles."""
        ffmpeg_available = ffmpeg_info["available"]
        outtmpl = str(task_dir / "%(title).120B [%(id)s].%(ext)s")

        opts: dict[str, Any] = {
            "outtmpl": outtmpl,
            "noplaylist": True,
            "quiet": True,
            "no_warnings": True,
            "windowsfilenames": True,
            "progress_hooks": [progress_hook],
            "postprocessor_hooks": [postprocessor_hook],
            "retries": 3,
            "fragment_retries": 3,
        }
        if ffmpeg_info["location_dir"]:
            opts["ffmpeg_location"] = ffmpeg_info["location_dir"]
        cookies_file = _resolve_cookies_file()
        if cookies_file:
            opts["cookiefile"] = cookies_file

        # Standalone Subtitle Download Mode
        if task.mode == "subtitle":
            sub_fmt = task.container if task.container in {"srt", "vtt", "ass"} else "srt"
            opts["skip_download"] = True
            opts["writesubtitles"] = True
            opts["writeautomaticsub"] = True
            opts["subtitleslangs"] = [task.subtitle_lang or "en"]
            opts["subtitlesformat"] = f"{sub_fmt}/best"
            if ffmpeg_available:
                opts["postprocessors"] = [{"key": "FFmpegSubtitlesConvertor", "format": sub_fmt}]
            return opts

        # Trim / Clip Range (requires FFmpeg)
        if task.trim_start is not None or task.trim_end is not None:
            if not ffmpeg_available:
                raise RuntimeError("FFmpeg is required for trimming video/audio clips.")
            start = task.trim_start if task.trim_start is not None else 0.0
            end = task.trim_end if task.trim_end is not None else float("inf")
            opts["download_ranges"] = download_range_func(None, [(start, end)])
            opts["force_keyframes_at_cuts"] = True
        elif task.mode == "video" and task.container == "gif":
            if not ffmpeg_available:
                raise RuntimeError("FFmpeg is required to create animated GIFs.")
            # Cap default untrimmed GIF clips to first 6 seconds
            opts["download_ranges"] = download_range_func(None, [(0.0, 6.0)])
            opts["force_keyframes_at_cuts"] = True

        postprocessors: list[dict[str, Any]] = []

        if task.mode == "audio":
            quality = task.quality
            if quality == "audio-best" or not ffmpeg_available:
                if quality != "audio-best" and not ffmpeg_available:
                    raise RuntimeError(
                        "FFmpeg is required to convert audio to MP3/M4A/WAV. "
                        "Install FFmpeg or select 'Original Audio'."
                    )
                opts["format"] = "bestaudio/best"
                target_codec = "best"
            else:
                target_codec = "mp3"
                bitrate = "192"
                if quality.startswith("mp3-"):
                    target_codec = "mp3"
                    bitrate = quality.split("-", 1)[1]
                elif quality == "m4a-best":
                    target_codec = "m4a"
                    bitrate = "0"
                elif quality == "wav-lossless":
                    target_codec = "wav"
                    bitrate = "0"
                elif task.container in {"mp3", "m4a", "wav", "opus", "flac"}:
                    target_codec = task.container
                    bitrate = "192"

                opts["format"] = "bestaudio/best"
                pp: dict[str, Any] = {"key": "FFmpegExtractAudio", "preferredcodec": target_codec}
                if bitrate and bitrate != "0":
                    pp["preferredquality"] = bitrate
                postprocessors.append(pp)

            if ffmpeg_available and target_codec != "best":
                if task.embed_metadata:
                    opts["add_metadata"] = True
                    postprocessors.append({"key": "FFmpegMetadata", "add_metadata": True})
                if task.embed_thumbnail and target_codec in {"mp3", "m4a", "opus", "flac"}:
                    opts["writethumbnail"] = True
                    postprocessors.append({"key": "EmbedThumbnail", "already_have_thumbnail": False})
        else:
            height: Optional[int] = None
            if task.quality != "best":
                try:
                    height = int(task.quality)
                except ValueError:
                    height = None

            target_container = (
                task.container
                if task.container in {"mp4", "mkv", "webm"}
                else "mp4"
            )

            if ffmpeg_available:
                if height:
                    if target_container == "mp4":
                        opts["format"] = (
                            f"bestvideo[height<={height}][vcodec^=avc1]+bestaudio[ext=m4a]/"
                            f"bestvideo[height<={height}][ext=mp4]+bestaudio[ext=m4a]/"
                            f"bestvideo[height<={height}]+bestaudio/"
                            f"best[height<={height}]/best"
                        )
                    else:
                        opts["format"] = (
                            f"bestvideo[height<={height}]+bestaudio/"
                            f"best[height<={height}]/best"
                        )
                else:
                    if target_container == "mp4":
                        opts["format"] = (
                            "bestvideo[vcodec^=avc1]+bestaudio[ext=m4a]/"
                            "bestvideo[ext=mp4]+bestaudio[ext=m4a]/"
                            "bestvideo+bestaudio/best"
                        )
                    else:
                        opts["format"] = "bestvideo+bestaudio/best"
                opts["merge_output_format"] = target_container

                if task.container != "gif":
                    if task.embed_subtitles:
                        opts["writesubtitles"] = True
                        opts["writeautomaticsub"] = True
                        opts["subtitleslangs"] = [task.subtitle_lang or "en"]
                        postprocessors.append({"key": "FFmpegEmbedSubtitle", "already_have_subtitle": False})
                    if task.embed_metadata:
                        opts["add_metadata"] = True
                        postprocessors.append({"key": "FFmpegMetadata", "add_metadata": True})
                    if task.embed_thumbnail and target_container in {"mp4", "mkv"}:
                        opts["writethumbnail"] = True
                        postprocessors.append({"key": "EmbedThumbnail", "already_have_thumbnail": False})
            else:
                if height:
                    opts["format"] = f"best[height<={height}][vcodec!=none][acodec!=none]/best[vcodec!=none][acodec!=none]/best"
                else:
                    opts["format"] = "best[vcodec!=none][acodec!=none]/best"

        if postprocessors:
            opts["postprocessors"] = postprocessors
        return opts

    def _resolve_output_file(self, task_dir: Path, recorded_path: Optional[Path], mode: str) -> Optional[Path]:
        """Locate the completed media or subtitle file inside the task directory."""
        if recorded_path and recorded_path.is_file():
            if mode == "subtitle" or not recorded_path.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}:
                return recorded_path

        ignored_exts = {".part", ".ytdl", ".temp"}
        if mode != "subtitle":
            ignored_exts.update({".jpg", ".jpeg", ".png", ".webp", ".srt", ".vtt", ".ass"})

        candidates = [
            p
            for p in task_dir.iterdir()
            if p.is_file()
            and p.suffix.lower() not in ignored_exts
            and not p.name.endswith(".part")
        ]
        if not candidates:
            return None
        return max(candidates, key=lambda p: p.stat().st_size)
