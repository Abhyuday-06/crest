import { test } from "node:test";
import assert from "node:assert/strict";
import { mailRuns, webTarget } from "./links.ts";

test("plain web addresses keep path brackets and separate surrounding punctuation", () => {
  const text = "Read (https://example.org/wiki/One_(two)).\nSee www.example.org/docs?x=1&y=2!";
  const runs = mailRuns({ text, truncated: false });
  assert.equal(runs.map((r) => r.text).join(""), text);
  assert.deepEqual(
    runs.filter((r) => r.url).map((r) => r.url),
    ["https://example.org/wiki/One_(two)", "https://www.example.org/docs?x=1&y=2"],
  );
});
test("a labelled link shows its real host and is never linkified twice", () => {
  const text = "💌 Visit https://wrong.example today";
  const start = text.indexOf("https:"),
    end = text.indexOf(" today");
  const runs = mailRuns({ text, truncated: false, links: [{ start, end, href: "https://real.example/p?a=2" }] });
  assert.equal(runs.length, 3);
  assert.deepEqual(runs[1], { text: "https://wrong.example", host: "real.example", url: "https://real.example/p?a=2" });
});
test("unsafe URLs, credentials and clipped addresses are not interactive", () => {
  for (const url of [
    "data:image/x",
    "javascript:alert(1)",
    "file:///x",
    "//example.org/x",
    "https://foo@evil.test",
    "https://x.test\n",
    "https://x.test/\u202ehidden",
    "https://x.test/\\foo",
  ])
    assert.equal(webTarget(url), undefined);
  assert.equal(
    mailRuns({ text: "Go to https://example.org/cut", truncated: true }).some((r) => r.url),
    false,
  );
});
test("long URLs keep their full target and a shorter caption", () => {
  const url = "https://example.com/confirm?token=" + "x".repeat(400);
  const [r] = mailRuns({ text: url, truncated: false });
  assert.equal(r.url, url);
  assert.ok(r.text.length < 80);
  assert.ok(r.text.startsWith("example.com/confirm"));
});
