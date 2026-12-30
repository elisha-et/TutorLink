import assert from "node:assert/strict";
import {meetingUrl} from "../web/src/meeting.js";

for (const url of ["https://meet.google.com/abc-defg-hij?authuser=0",
  "https://us02web.zoom.us/j/12345678901?pwd=test", "https://zoom.us/my/example",
  "https://meet.google.com/lookup/example","https://zoom.com/wc/join/123456789"]) {
  assert.equal(meetingUrl(url),url);
}
for (const url of [null,"","javascript:alert(1)","http://zoom.us/j/123456789",
  "https://meet.google.com.invalid/abc-defg-hij","https://zoom.us@example.invalid/j/123456789",
  "https://example.invalid@zoom.us/j/123456789","https://zoom.us/","https://examplezoom.us/j/123456789",
  "https://meet.google.com/redirect?url=example","https://zoom.us:444/j/123456789"]) {
  assert.equal(meetingUrl(url),null);
}
console.log("Meet and Zoom link checks passed");
