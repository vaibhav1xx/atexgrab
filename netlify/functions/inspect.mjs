// Netlify Serverless Function (v2) — Browser Mode Link & Media Inspector
// Performs safe public oEmbed / OpenGraph / direct-media inspection without requiring a local engine.

const BLOCKED_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
  "::1",
  "169.254.169.254",
  "metadata.google.internal",
]);

function isPrivateOrBlockedHost(hostname) {
  const host = hostname.toLowerCase();
  if (BLOCKED_HOSTS.has(host) || host.endsWith(".local") || host.endsWith(".internal")) {
    return true;
  }
  if (/^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(host)) {
    return true;
  }
  return false;
}

function detectPlatform(urlObj) {
  const host = urlObj.hostname.toLowerCase().replace(/^www\./, "");
  if (host.includes("youtube.com") || host === "youtu.be") return "YouTube";
  if (host.includes("instagram.com")) return "Instagram";
  if (host.includes("tiktok.com")) return "TikTok";
  if (host === "x.com" || host.includes("twitter.com")) return "X / Twitter";
  if (host.includes("facebook.com") || host === "fb.watch") return "Facebook";
  if (host.includes("reddit.com") || host === "redd.it") return "Reddit";
  if (host.includes("vimeo.com")) return "Vimeo";
  if (host.includes("soundcloud.com")) return "SoundCloud";
  return host;
}

function extractYouTubeId(urlObj) {
  const host = urlObj.hostname.toLowerCase();
  if (host === "youtu.be") {
    return urlObj.pathname.slice(1).split("/")[0] || null;
  }
  if (urlObj.searchParams.has("v")) {
    return urlObj.searchParams.get("v");
  }
  const match = urlObj.pathname.match(/^\/(shorts|embed|live)\/([^/?#]+)/);
  return match ? match[2] : null;
}

function decodeHtmlEntities(str) {
  return (str || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function matchMeta(html, key) {
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']+)["']`, "i"),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${key}["']`, "i"),
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m && m[1]) return decodeHtmlEntities(m[1].trim());
  }
  return null;
}

function isDirectMediaExtension(urlStr) {
  return /\.(mp4|webm|mov|m4v|mp3|m4a|wav|ogg|flac)(\?.*)?$/i.test(urlStr);
}

async function fetchJsonWithTimeout(url, timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "AteXGrab/1.1 (+https://atexgrab.netlify.app)" },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export default async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204 });
  }

  // Action: proxy download for verified thumbnail/direct media or inspect JSON
  const reqUrl = new URL(req.url);
  if (req.method === "GET" && reqUrl.searchParams.get("action") === "download") {
    const target = reqUrl.searchParams.get("target") || "";
    const isInline = reqUrl.searchParams.get("inline") === "1";
    const filename = (reqUrl.searchParams.get("filename") || "atexgrab-media").replace(/["\\\r\n]/g, "_");
    let parsed;
    try {
      parsed = new URL(target);
    } catch {
      return Response.json({ detail: "Invalid target URL." }, { status: 400 });
    }
    if (!["http:", "https:"].includes(parsed.protocol) || isPrivateOrBlockedHost(parsed.hostname)) {
      return Response.json({ detail: "Target host is not permitted." }, { status: 400 });
    }

    const upstream = await fetch(parsed.toString(), {
      headers: { "User-Agent": "AteXGrab/1.2" },
    });
    if (!upstream.ok) {
      return Response.json({ detail: `Upstream returned ${upstream.status}` }, { status: 502 });
    }
    const contentType = (upstream.headers.get("content-type") || "application/octet-stream").toLowerCase();
    const isAllowedOctet = contentType.startsWith("application/octet-stream") && isDirectMediaExtension(parsed.toString());
    if (!contentType.startsWith("image/") && !contentType.startsWith("video/") && !contentType.startsWith("audio/") && !isAllowedOctet) {
      return Response.json({ detail: "Target is not a direct image, video, or audio file." }, { status: 415 });
    }

    return new Response(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": isInline ? "inline" : `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  }

  if (req.method !== "POST") {
    return Response.json({ detail: "Method not allowed." }, { status: 405 });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ detail: "Invalid JSON payload." }, { status: 400 });
  }

  const rawUrl = (body?.url || "").trim();
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return Response.json({ detail: "Please paste a valid http:// or https:// media URL." }, { status: 400 });
  }

  if (!["http:", "https:"].includes(parsed.protocol) || isPrivateOrBlockedHost(parsed.hostname)) {
    return Response.json({ detail: "URL must be a public http:// or https:// link." }, { status: 400 });
  }

  const platform = detectPlatform(parsed);

  // 1. Direct media file URL check
  if (isDirectMediaExtension(parsed.toString())) {
    const ext = parsed.pathname.split(".").pop()?.toLowerCase() || "mp4";
    const isAudio = ["mp3", "m4a", "wav", "ogg", "flac"].includes(ext);
    return Response.json({
      mode: "browser",
      platform: "Direct File",
      title: decodeURIComponent(parsed.pathname.split("/").pop() || `media.${ext}`),
      uploader: parsed.hostname,
      webpage_url: parsed.toString(),
      thumbnail: null,
      direct_media_url: parsed.toString(),
      direct_media_ext: ext,
      is_audio_file: isAudio,
      requires_local_engine: false,
    });
  }

  // 2. Try HEAD check to see if URL responds directly with video/* or audio/*
  try {
    const headRes = await fetch(parsed.toString(), { method: "HEAD", redirect: "follow" });
    const ct = headRes.headers.get("content-type") || "";
    if (ct.startsWith("video/") || ct.startsWith("audio/")) {
      const ext = ct.split("/")[1]?.split(";")[0] || "mp4";
      return Response.json({
        mode: "browser",
        platform: "Direct Stream",
        title: `Direct Media (${ext.toUpperCase()})`,
        uploader: parsed.hostname,
        webpage_url: parsed.toString(),
        thumbnail: null,
        direct_media_url: headRes.url || parsed.toString(),
        direct_media_ext: ext,
        is_audio_file: ct.startsWith("audio/"),
        requires_local_engine: false,
      });
    }
  } catch {
    // Continue to oEmbed / HTML inspection
  }

  // 3. Official oEmbed endpoints for fast, reliable metadata
  let title = null;
  let uploader = null;
  let thumbnail = null;
  let thumbnailFallback = null;

  if (platform === "YouTube") {
    const oembed = await fetchJsonWithTimeout(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(parsed.toString())}&format=json`
    );
    const vid = extractYouTubeId(parsed);
    if (oembed) {
      title = oembed.title || null;
      uploader = oembed.author_name || "YouTube";
      thumbnail = oembed.thumbnail_url || null;
    }
    if (vid) {
      const hq = `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
      thumbnailFallback = thumbnail || hq;
      const maxResUrl = `https://i.ytimg.com/vi/${vid}/maxresdefault.jpg`;
      try {
        const checkMax = await fetch(maxResUrl, { method: "HEAD" });
        thumbnail = checkMax.ok ? maxResUrl : thumbnailFallback;
      } catch {
        thumbnail = thumbnailFallback;
      }
    }
  } else if (platform === "Vimeo") {
    const oembed = await fetchJsonWithTimeout(
      `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(parsed.toString())}`
    );
    if (oembed) {
      title = oembed.title || null;
      uploader = oembed.author_name || "Vimeo";
      thumbnail = oembed.thumbnail_url || null;
    }
  } else if (platform === "TikTok") {
    const oembed = await fetchJsonWithTimeout(
      `https://www.tiktok.com/oembed?url=${encodeURIComponent(parsed.toString())}`
    );
    if (oembed) {
      title = oembed.title || null;
      uploader = oembed.author_name || "TikTok";
      thumbnail = oembed.thumbnail_url || null;
    }
  } else if (platform === "SoundCloud") {
    const oembed = await fetchJsonWithTimeout(
      `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(parsed.toString())}`
    );
    if (oembed) {
      title = oembed.title || null;
      uploader = oembed.author_name || "SoundCloud";
      thumbnail = oembed.thumbnail_url || null;
    }
  }

  // 4. Reddit JSON direct video extraction (for reddit.com / redd.it posts)
  let directMediaUrl = null;
  if (platform === "Reddit") {
    try {
      const cleanPath = parsed.pathname.replace(/\/+$/, "");
      const redditJson = await fetchJsonWithTimeout(`https://www.reddit.com${cleanPath}.json`);
      const postData = redditJson?.[0]?.data?.children?.[0]?.data;
      if (postData) {
        title = title || postData.title || null;
        uploader = uploader || (postData.author ? `u/${postData.author}` : "Reddit");
        const rVideo =
          postData.secure_media?.reddit_video?.fallback_url ||
          postData.media?.reddit_video?.fallback_url;
        if (rVideo) {
          directMediaUrl = rVideo;
        }
        const previewThumb = postData.preview?.images?.[0]?.source?.url;
        if (previewThumb) {
          thumbnail = thumbnail || decodeHtmlEntities(previewThumb);
        }
      }
    } catch {
      // Fallback to OpenGraph below
    }
  }

  // 5. OpenGraph / Twitter stream fallback & direct video detection
  if (!title || !thumbnail || !directMediaUrl) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      const htmlRes = await fetch(parsed.toString(), {
        signal: controller.signal,
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; AteXGrab/1.2; +https://atexgrab.netlify.app)",
          Accept: "text/html,application/xhtml+xml",
        },
      });
      clearTimeout(timer);

      if (htmlRes.ok) {
        const html = (await htmlRes.text()).slice(0, 250_000);
        title = title || matchMeta(html, "og:title") || matchMeta(html, "twitter:title");
        if (!title) {
          const tMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
          if (tMatch) title = decodeHtmlEntities(tMatch[1].trim());
        }
        thumbnail = thumbnail || matchMeta(html, "og:image") || matchMeta(html, "twitter:image");
        uploader = uploader || matchMeta(html, "og:site_name") || platform;

        const candidateVideo =
          matchMeta(html, "og:video:secure_url") ||
          matchMeta(html, "og:video:url") ||
          matchMeta(html, "og:video") ||
          matchMeta(html, "twitter:player:stream");
        if (candidateVideo && isDirectMediaExtension(candidateVideo)) {
          directMediaUrl = candidateVideo;
        }
        if (!directMediaUrl) {
          const srcMatch = html.match(/<(?:video|source)[^>]+src=["'](https?:\/\/[^"']+\.(?:mp4|webm|mov|m4v)(?:\?[^"']*)?)["']/i);
          if (srcMatch && srcMatch[1]) {
            directMediaUrl = decodeHtmlEntities(srcMatch[1]);
          }
        }
      }
    } catch {
      // Ignore HTML parse failures on protected sites
    }
  }

  return Response.json({
    mode: "browser",
    platform,
    title: title || `${platform} Media Link`,
    uploader: uploader || platform,
    webpage_url: parsed.toString(),
    thumbnail,
    thumbnail_fallback: thumbnailFallback || thumbnail,
    direct_media_url: directMediaUrl,
    direct_media_ext: directMediaUrl ? "mp4" : null,
    is_audio_file: false,
    requires_local_engine: !directMediaUrl,
  });
};
