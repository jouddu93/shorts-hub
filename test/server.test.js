const test = require("node:test");
const assert = require("node:assert/strict");
const { parseYouTubeVideoId } = require("../server");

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
