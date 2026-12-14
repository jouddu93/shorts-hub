const test = require("node:test");
const assert = require("node:assert/strict");
const { parseYouTubeVideoId } = require("../server");
const { getVideoEmbedUrl } = require("../public/video-embed");

test("accepts Shorts, watch, embed, and short YouTube links", () => {
  assert.equal(parseYouTubeVideoId("https://youtube.com/shorts/AbCdEf12345"), "AbCdEf12345");
  assert.equal(parseYouTubeVideoId("https://www.youtube.com/watch?v=AbCdEf12345&t=12"), "AbCdEf12345");
  assert.equal(parseYouTubeVideoId("https://m.youtube.com/embed/AbCdEf12345"), "AbCdEf12345");
  assert.equal(parseYouTubeVideoId("https://youtu.be/AbCdEf12345"), "AbCdEf12345");
});

test("rejects links that are not valid HTTPS YouTube video URLs", () => {
  assert.equal(parseYouTubeVideoId("http://youtube.com/watch?v=AbCdEf12345"), null);
  assert.equal(parseYouTubeVideoId("https://youtube.com/shorts/not-video"), null);
  assert.equal(parseYouTubeVideoId("https://youtube.com.evil.example/shorts/AbCdEf12345"), null);
  assert.equal(parseYouTubeVideoId("not a URL"), null);
});

test("converts YouTube links and saved IDs to youtube-nocookie embeds", () => {
  assert.equal(
    getVideoEmbedUrl({ url: "https://youtube.com/shorts/AbCdEf12345" }),
    "https://youtube-nocookie.com/embed/AbCdEf12345?playsinline=1&rel=0",
  );
  assert.equal(
    getVideoEmbedUrl({ youtubeId: "AbCdEf12345" }),
    "https://youtube-nocookie.com/embed/AbCdEf12345?playsinline=1&rel=0",
  );
});

test("converts TikTok links and saved IDs to TikTok player embeds", () => {
  assert.equal(
    getVideoEmbedUrl({ url: "https://www.tiktok.com/@creator/video/1234567890123456789" }),
    "https://tiktok.com/player/v1/1234567890123456789",
  );
  assert.equal(
    getVideoEmbedUrl({ platform: "tiktok", videoId: "1234567890123456789" }),
    "https://tiktok.com/player/v1/1234567890123456789",
  );
  assert.equal(
    getVideoEmbedUrl({ youtubeId: "1234567890123456789" }),
    "https://tiktok.com/player/v1/1234567890123456789",
  );
});

test("does not turn unsupported links into iframe sources", () => {
  assert.equal(getVideoEmbedUrl({ url: "https://example.com/video/1234567890123456789" }), null);
});

test("accepts TikTok video links only", () => {
  const { parseTikTokVideoId } = require("../server");
  assert.equal(parseTikTokVideoId("https://www.tiktok.com/@scout2015/video/6718335390845095173"), "6718335390845095173");
  assert.equal(parseTikTokVideoId("https://tiktok.com.evil.example/@a/video/6718335390845095173"), null);
  assert.equal(parseTikTokVideoId("http://www.tiktok.com/@a/video/6718335390845095173"), null);
});
