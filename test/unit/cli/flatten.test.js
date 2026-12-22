import { test } from "node:test"
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import {
  overlaySvg,
  flattenCommand,
  createFlattener,
} from "../../../src/cli/flatten.js"

const exec = promisify(execFile)

async function imageMagick() {
  for (const tool of ["magick", "convert"]) {
    try {
      await exec(tool, ["-version"])
      return tool
    } catch {
      // Try the next command.
    }
  }
  return null
}

const size = { width: 800, height: 600 }
const annotations = [
  {
    id: "a",
    type: "pen",
    points: [
      [1, 2],
      [3, 4],
    ],
  },
  {
    id: "b",
    type: "callout",
    anchor: [10, 10],
    box: { x: 50, y: 50, w: 220, h: 68 },
    text: "Here",
  },
]

test("overlaySvg renders the annotations as a static svg the size of the image", () => {
  const svg = overlaySvg(annotations, size)
  assert.match(svg, /^<svg [^>]*viewBox="0 0 800 600"/)
  assert.match(svg, /data-mode="static"/)
  assert.match(svg, /<path /)
  assert.match(svg, /<text [^>]*>.*Here/)
  assert.doesNotMatch(svg, /foreignObject/)
})

test("flattenCommand resizes the raw screenshot to css pixels and composites the overlay", () => {
  assert.deepEqual(
    flattenCommand(
      {
        raw: "a.webp",
        overlay: "a.svg",
        out: "a.png",
        width: 800,
        height: 600,
      },
      "magick",
    ),
    [
      "magick",
      "a.webp",
      "-resize",
      "800x600!",
      "-background",
      "none",
      "a.svg",
      "-composite",
      "a.png",
    ],
  )
})

test("ImageMagick keeps the screenshot visible under the overlay", async t => {
  const tool = await imageMagick()
  if (!tool) return t.skip("ImageMagick is not installed")
  const dir = await mkdtemp(path.join(tmpdir(), "harness-flatten-"))
  const spec = {
    raw: path.join(dir, "raw.png"),
    overlay: path.join(dir, "overlay.svg"),
    out: path.join(dir, "out.png"),
    width: 80,
    height: 60,
  }
  await exec(tool, ["-size", "160x120", "xc:rgb(0,128,0)", spec.raw])
  await writeFile(spec.overlay, overlaySvg(annotations, spec))
  await exec(...split(flattenCommand(spec, tool)))
  const pixel = async (x, y) =>
    (
      await exec(tool, [spec.out, "-format", `%[pixel:p{${x},${y}}]`, "info:"])
    ).stdout.trim()
  assert.match(await pixel(70, 5), /^srgba?\(0,128,0(,1)?\)$/, "the screenshot")
  assert.match(
    await pixel(2, 3),
    /^srgba?\(229,57,53(,1)?\)$/,
    "the pen stroke",
  )
})

function split([command, ...args]) {
  return [command, args]
}

test("the flattener uses the first ImageMagick command that runs, and reports when none does", async () => {
  const runs = []
  const run = async argv => {
    runs.push(argv)
    if (argv[0] === "magick") throw new Error("ENOENT")
    return { ok: true }
  }
  const flatten = createFlattener({ run })
  const spec = {
    raw: "a.webp",
    overlay: "a.svg",
    out: "a.png",
    width: 8,
    height: 6,
  }
  assert.equal(await flatten(spec), "a.png")
  assert.deepEqual(
    runs.map(r => r[0]),
    ["magick", "convert"],
  )
  assert.equal(await flatten(spec), "a.png")
  assert.equal(runs.length, 3, "remembers which command worked")

  const none = createFlattener({
    run: async () => {
      throw new Error("ENOENT")
    },
    render: async () => false,
  })
  assert.equal(await none(spec), null)
  assert.match(none.unavailable, /ImageMagick/)
})

test("a renderer that fails is reported rather than thrown", async () => {
  const flatten = createFlattener({
    run: async () => {
      throw new Error("ENOENT")
    },
    render: async () => {
      throw new Error("browser crashed")
    },
  })
  const spec = {
    raw: "a.webp",
    overlay: "a.svg",
    out: "a.png",
    width: 8,
    height: 6,
  }
  assert.equal(await flatten(spec), null)
  assert.match(flatten.unavailable, /browser crashed/)
})

test("the flattener falls back to a browser renderer when ImageMagick is missing", async () => {
  const rendered = []
  const flatten = createFlattener({
    run: async () => {
      throw new Error("ENOENT")
    },
    render: async spec => {
      rendered.push(spec)
      return true
    },
  })
  const spec = {
    raw: "a.webp",
    overlay: "a.svg",
    out: "a.png",
    width: 8,
    height: 6,
  }
  assert.equal(await flatten(spec), "a.png")
  assert.equal(await flatten(spec), "a.png")
  assert.equal(rendered.length, 2)
  assert.equal(flatten.unavailable, undefined)

  const none = createFlattener({
    run: async () => {
      throw new Error("ENOENT")
    },
    render: async () => false,
  })
  assert.equal(await none(spec), null)
  assert.match(none.unavailable, /ImageMagick/)
  assert.match(none.unavailable, /Playwright/)
})
