function getVideoEmbedUrl(video, { autoplay = false, origin = "" } = {}) {
  const candidates = [
    video?.url,
    video?.videoUrl,
    video?.videoId,
    video?.youtubeId,
  ].filter((value) => typeof value === "string" && value.trim());
  for (const candidate of candidates) {
    const value = candidate.trim();
    let url = null;
    try {
      url = new URL(value);
    } catch {}
    if (!url && /(?:youtube\.com|youtu\.be|tiktok\.com)/i.test(value)) {
      try {
        url = new URL(`https://${value}`);
      } catch {}
    }

    if (url) {
      const host = url.hostname.toLowerCase().replace(/^www\./, "");
      const segments = url.pathname.split("/").filter(Boolean);

      if (host === "tiktok.com" || host === "vm.tiktok.com" || host === "vt.tiktok.com") {
        const videoIndex = segments.indexOf("video");
        const playerIndex = segments.indexOf("player");
        const embedIndex = segments.indexOf("embed");
        const id =
          videoIndex >= 0
            ? segments[videoIndex + 1]
            : playerIndex >= 0
              ? segments[playerIndex + 2]
              : embedIndex >= 0
                ? segments[embedIndex + 2]
                : null;
        if (/^\d{8,25}$/.test(id || "")) {
          const query = autoplay
            ? "?autoplay=1&muted=1&loop=1&description=1&music_info=1"
            : "";
          return `https://tiktok.com/player/v1/${id}${query}`;
        }
        continue;
      }

      if (
        host === "youtube.com" ||
        host === "m.youtube.com" ||
        host === "youtu.be" ||
        host === "youtube-nocookie.com"
      ) {
        const id =
          host === "youtu.be"
            ? segments[0]
            : url.pathname === "/watch"
              ? url.searchParams.get("v")
              : ["shorts", "embed", "live", "v"].includes(segments[0])
                ? segments[1]
                : null;
        if (/^[\w-]{11}$/.test(id || "")) {
          const query = new URLSearchParams({ playsinline: "1", rel: "0" });
          if (autoplay) {
            query.set("autoplay", "1");
            query.set("mute", "1");
            query.set("loop", "1");
            query.set("playlist", id);
            query.set("enablejsapi", "1");
            if (origin) query.set("origin", origin);
          }
          return `https://youtube-nocookie.com/embed/${encodeURIComponent(id)}?${query}`;
        }
        continue;
      }
    }

    if (/^[\w-]{11}$/.test(value)) {
      const query = new URLSearchParams({ playsinline: "1", rel: "0" });
      if (autoplay) {
        query.set("autoplay", "1");
        query.set("mute", "1");
        query.set("loop", "1");
        query.set("playlist", value);
        query.set("enablejsapi", "1");
        if (origin) query.set("origin", origin);
      }
      return `https://youtube-nocookie.com/embed/${encodeURIComponent(value)}?${query}`;
    }
    if (/^\d{8,25}$/.test(value)) {
      const query = autoplay
        ? "?autoplay=1&muted=1&loop=1&description=1&music_info=1"
        : "";
      return `https://tiktok.com/player/v1/${value}${query}`;
    }
  }

  return null;
}

if (typeof window !== "undefined") window.getVideoEmbedUrl = getVideoEmbedUrl;
if (typeof module !== "undefined") module.exports = { getVideoEmbedUrl };
