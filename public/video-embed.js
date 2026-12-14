function getVideoEmbedUrl(video) {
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
        if (/^\d{10,25}$/.test(id || "")) {
          return `https://tiktok.com/player/v1/${id}`;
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
          return `https://youtube-nocookie.com/embed/${encodeURIComponent(id)}?playsinline=1&rel=0`;
        }
        continue;
      }
    }

    if (/^[\w-]{11}$/.test(value)) {
      return `https://youtube-nocookie.com/embed/${encodeURIComponent(value)}?playsinline=1&rel=0`;
    }
    if (/^\d{10,25}$/.test(value)) {
      return `https://tiktok.com/player/v1/${value}`;
    }
  }

  return null;
}

if (typeof window !== "undefined") window.getVideoEmbedUrl = getVideoEmbedUrl;
if (typeof module !== "undefined") module.exports = { getVideoEmbedUrl };
