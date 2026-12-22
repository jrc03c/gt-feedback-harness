import { test } from "node:test"
import assert from "node:assert/strict"
import {
  buildExportHtml,
  collectExport,
  exportFilename,
} from "../../src/export.js"
import { createFakeStore } from "../fixtures/fake-store.js"

const program = { id: "p-1", gt_key: "abc1234", label: "Sleep <study>" }
const format = iso => `at ${iso}`
const item = (id, extra = {}) => ({
  id,
  session_id: "s-1",
  created_at: "2026-10-16T01:02:00Z",
  text: "hello",
  annotations: [],
  context: {},
  screenshot_path: null,
  image_size: null,
  resolved_at: null,
  ...extra,
})
const session = (id, items, extra = {}) => ({
  id,
  reviewer_name: "Alice",
  mode: "test",
  started_at: "2026-10-16T01:00:00Z",
  items,
  ...extra,
})
const build = (sessions, extra = {}) =>
  buildExportHtml({
    program,
    sessions,
    exportedAt: "2026-12-22T00:00:00Z",
    timeZone: "America/Chicago",
    format,
    ...extra,
  })
const count = (text, needle) => text.split(needle).length - 1

test("the header names the program, the export time, and the counts", () => {
  const html = build([
    session("s-1", [item("i-1"), item("i-2", { resolved_at: "x" })]),
    session("s-2", []),
  ])
  assert.match(html, /<h1>Sleep &lt;study&gt; <small>abc1234<\/small><\/h1>/)
  assert.match(
    html,
    /exported at 2026-12-22T00:00:00Z \(times are in America\/Chicago\)/,
  )
  assert.match(
    html,
    /2 items \(1 unresolved\) from 1 session; 2 sessions in total/,
  )
})

test("sessions without items are left out", () => {
  const html = build([
    session("s-1", [item("i-1")]),
    session("s-2", [], { reviewer_name: "Nobody" }),
  ])
  assert.equal(count(html, '<section class="session">'), 1)
  assert.doesNotMatch(html, /Nobody/)
})

test("resolved items are marked so the checkbox can hide them", () => {
  const html = build([
    session("s-1", [item("i-1"), item("i-2", { resolved_at: "x" })]),
  ])
  assert.match(html, /<article class="item" id="item-i-1">/)
  assert.match(html, /<article class="item resolved" id="item-i-2">/)
  assert.equal(count(html, '<span class="badge">Resolved</span>'), 1)
  assert.match(html, /id="hide-resolved"/)
})

test("text a reviewer typed cannot become markup or close the data block", () => {
  const nasty = '</script><img src=x onerror="alert(1)">&'
  const html = build([
    session(
      "s-1",
      [item("i-1", { text: nasty, context: { variables: { v: nasty } } })],
      { reviewer_name: nasty },
    ),
  ])
  assert.doesNotMatch(html, /<img src=x/)
  assert.equal(count(html, "</script>"), 1)
  assert.match(
    html,
    /&lt;\/script&gt;&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;&amp;/,
  )
})

test("the embedded JSON carries the feedback without the image data", () => {
  const html = build([
    session("s-1", [
      item("i-1", {
        text: "a < b",
        imageDataUrl: "data:image/webp;base64,AAAA",
      }),
    ]),
  ])
  const json = html.match(
    /<script type="application\/json" id="feedback-data">(.*)<\/script>/,
  )[1]
  const data = JSON.parse(json)
  assert.equal(data.program.gt_key, "abc1234")
  assert.equal(data.sessions[0].items[0].text, "a < b")
  assert.equal("imageDataUrl" in data.sessions[0].items[0], false)
})

test("a screenshot is embedded with its overlay, and each overlay has its own arrow marker", () => {
  const callout = n => ({
    id: `c${n}`,
    type: "callout",
    anchor: [10, 10],
    box: { x: 50, y: 50, w: 120, h: 40 },
    text: "look",
  })
  const shot = n =>
    item(`i-${n}`, {
      screenshot_path: `s-1/i-${n}.webp`,
      image_size: { width: 400, height: 300, scale: 2 },
      imageDataUrl: "data:image/webp;base64,AAAA",
      annotations: [callout(n)],
    })
  const html = build([session("s-1", [shot(1), shot(2)])])
  assert.equal(
    count(
      html,
      '<img src="data:image/webp;base64,AAAA" width="400" height="300"',
    ),
    2,
  )
  assert.match(html, /style="max-width: 400px"/)
  assert.match(html, /id="harness-arrow-0"/)
  assert.match(html, /url\(#harness-arrow-1\)/)
  assert.doesNotMatch(html, /harness-arrow"/)
})

test("an item whose screenshot is missing says so; one without a screenshot does not", () => {
  const html = build([
    session("s-1", [
      item("i-1", { screenshot_path: "s-1/i-1.webp" }),
      item("i-2"),
    ]),
  ])
  assert.equal(count(html, "Screenshot unavailable"), 1)
})

test("the file loads nothing from the network and runs no script", () => {
  const html = build([
    session("s-1", [
      item("i-1", {
        screenshot_path: "s-1/i-1.webp",
        image_size: { width: 400, height: 300 },
        imageDataUrl: "data:image/webp;base64,AAAA",
        annotations: [
          {
            id: "p",
            type: "pen",
            points: [
              [0, 0],
              [5, 5],
            ],
          },
        ],
        context: { lines: [{ from: 1, to: 2, program: "main" }], runId: "r" },
      }),
    ]),
  ])
  const urls = [...html.matchAll(/(?:src|href)="([^"]*)"/g)].map(m => m[1])
  assert.deepEqual(urls, ["data:image/webp;base64,AAAA"])
  assert.doesNotMatch(html, /url\((?!#)/)
  assert.equal(count(html, "<script"), 1)
  assert.match(
    html,
    /<dt>Lines<\/dt><dd>main: lines 1-2<\/dd><dt>Run id<\/dt><dd>r<\/dd>/,
  )
})

test("collectExport gathers items and screenshots, counting the ones that fail", async () => {
  const store = createFakeStore({
    programs: [{ id: "p-1", gt_key: "abc1234", label: null }],
    sessions: [
      { id: "s-1", program_id: "p-1", started_at: "2026-10-16T01:00:00Z" },
      { id: "s-2", program_id: "p-1", started_at: "2026-10-16T02:00:00Z" },
    ],
    items: [
      item("i-1", { screenshot_path: "s-1/i-1.webp" }),
      item("i-2", { screenshot_path: "s-1/gone.webp" }),
      item("i-3"),
    ],
  })
  store.state.screenshots.set("s-1/i-1.webp", "blob-1")
  const progress = []
  const result = await collectExport({
    store,
    programId: "p-1",
    onProgress: (done, total) => progress.push(`${done}/${total}`),
    toDataUrl: async blob => `data:${blob}`,
  })
  assert.equal(result.missing, 1)
  assert.deepEqual(
    result.sessions.map(s => [s.id, s.items.length]),
    [
      ["s-2", 0],
      ["s-1", 3],
    ],
  )
  const [first, second, third] = result.sessions[1].items
  assert.equal(first.imageDataUrl, "data:blob-1")
  assert.equal(second.imageDataUrl, undefined)
  assert.equal(third.imageDataUrl, undefined)
  assert.deepEqual(progress, ["0/2", "1/2", "2/2"])
  // The store's own rows are not modified.
  assert.equal("imageDataUrl" in store.state.items[0], false)
})

test("the file is named after the program and the day", () => {
  const day = new Date(2026, 11, 2)
  assert.equal(
    exportFilename(program, day),
    "sleep-study-feedback-2026-12-02.html",
  )
  assert.equal(
    exportFilename({ gt_key: "abc1234", label: "…" }, day),
    "abc1234-feedback-2026-12-02.html",
  )
})
