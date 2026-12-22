// Exports all of a program's feedback as one standalone HTML file: styles are
// inline and screenshots are data URLs, so the file makes no network requests
// and runs no scripts. buildExportHtml turns plain data into the file's text
// and touches neither the DOM nor the network; collectExport gathers that
// data from the store.
import { renderTree, toSvgString } from "./annotations/render.js"
import { contextRows, formatDate, programLabel } from "./format.js"

const CONCURRENT_DOWNLOADS = 6

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`

const STYLES = `
  body { font: 16px/1.5 system-ui, sans-serif; color: #222; max-width: 960px; margin: 0 auto; padding: 24px 16px 64px; }
  h1 { margin: 0 0 4px; }
  h1 small { font-size: 60%; font-weight: normal; color: #666; }
  h2 { margin: 40px 0 4px; font-size: 20px; }
  .meta { margin: 0; color: #555; font-size: 14px; }
  .filter { display: block; margin: 16px 0 0; }
  .item { border: 1px solid #ddd; border-radius: 8px; padding: 12px 16px; margin: 16px 0; }
  .item > :first-child { margin-top: 0; }
  .item > :last-child { margin-bottom: 0; }
  .item.resolved { background: #f2f2f2; }
  .badge { margin-left: 8px; padding: 1px 8px; border-radius: 10px; background: #2e7d32; color: #fff; font-size: 12px; }
  .shot { position: relative; margin: 12px 0; border: 1px solid #ddd; }
  .shot img { display: block; width: 100%; height: auto; }
  .shot svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  .missing { margin: 12px 0; color: #666; font-style: italic; }
  .text { margin: 12px 0; font: inherit; white-space: pre-wrap; overflow-wrap: anywhere; }
  details { margin: 12px 0; border: 1px solid #bbb; border-radius: 6px; background: #f6f6f6; font-size: 14px; }
  summary { padding: 6px 12px; cursor: pointer; }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: 4px 16px; margin: 0; padding: 10px 12px; border-top: 1px solid #ddd; background: #fff; border-radius: 0 0 6px 6px; }
  dt { color: #555; }
  dd { margin: 0; overflow-wrap: anywhere; }
  body:has(#hide-resolved:checked) .item.resolved,
  body:has(#hide-resolved:checked) .session:not(:has(.item:not(.resolved))) { display: none; }
  @media print { .filter { display: none; } .item { break-inside: avoid; } }
`

function itemHtml(item, index, format) {
  const parts = []
  const resolved = Boolean(item.resolved_at)
  parts.push(
    `<p class="meta">${escapeHtml(format(item.created_at))}${resolved ? '<span class="badge">Resolved</span>' : ""}</p>`,
  )
  if (item.imageDataUrl) {
    const size = item.image_size || { width: 800, height: 600 }
    // Every overlay defines the same arrow marker; a unique id per item keeps
    // each one pointing at its own, even when another item is hidden.
    const overlay = toSvgString(
      renderTree(item.annotations || [], size, { mode: "static" }),
    ).replaceAll("harness-arrow", `harness-arrow-${index}`)
    parts.push(
      `<div class="shot" style="max-width: ${Number(size.width)}px"><img src="${escapeHtml(item.imageDataUrl)}" width="${Number(size.width)}" height="${Number(size.height)}" alt="Screenshot" />${overlay}</div>`,
    )
  } else if (item.screenshot_path) {
    parts.push(`<p class="missing">Screenshot unavailable</p>`)
  }
  parts.push(`<pre class="text">${escapeHtml(item.text || "(no text)")}</pre>`)
  const rows = contextRows(item.context, format).filter(([, value]) => value)
  if (rows.length > 0) {
    parts.push(
      `<details><summary>Context</summary><dl>${rows
        .map(
          ([term, value]) =>
            `<dt>${escapeHtml(term)}</dt><dd>${escapeHtml(value)}</dd>`,
        )
        .join("")}</dl></details>`,
    )
  }
  return `<article class="item${resolved ? " resolved" : ""}" id="item-${escapeHtml(item.id)}">${parts.join("")}</article>`
}

// sessions: [{ ...session row, items: [{ ...item row, imageDataUrl }] }],
// newest first. Sessions without items are left out of the page; the header
// still says how many there were.
export function buildExportHtml({
  program,
  sessions,
  exportedAt = new Date().toISOString(),
  timeZone = "",
  format = formatDate,
}) {
  const withItems = sessions.filter(session => session.items.length > 0)
  const items = withItems.flatMap(session => session.items)
  const unresolved = items.filter(item => !item.resolved_at).length
  const title = `${programLabel(program)} feedback`
  let index = 0
  const sections = withItems.map(
    session => `<section class="session">
<h2>${escapeHtml(session.reviewer_name || "Anonymous")}</h2>
<p class="meta">${escapeHtml(session.mode)} mode, started ${escapeHtml(format(session.started_at))}, ${plural(session.items.length, "item")}</p>
${session.items.map(item => itemHtml(item, index++, format)).join("\n")}
</section>`,
  )
  // The same feedback for scripts, without the image data. "<" is escaped so
  // nothing a reviewer typed can close the script element.
  const data = JSON.stringify({
    program: {
      id: program.id,
      gt_key: program.gt_key,
      label: program.label || null,
    },
    exported_at: exportedAt,
    sessions: withItems.map(({ items: sessionItems, ...session }) => ({
      ...session,
      items: sessionItems.map(({ imageDataUrl, ...item }) => item),
    })),
  }).replace(/</g, "\\u003c")

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>${STYLES}</style>
</head>
<body>
<h1>${escapeHtml(programLabel(program))}${program.label ? ` <small>${escapeHtml(program.gt_key)}</small>` : ""}</h1>
<p class="meta">Feedback exported ${escapeHtml(format(exportedAt))}${timeZone ? ` (times are in ${escapeHtml(timeZone)})` : ""}</p>
<p class="meta">${plural(items.length, "item")} (${unresolved} unresolved) from ${plural(withItems.length, "session")}; ${plural(sessions.length, "session")} in total</p>
<label class="filter"><input type="checkbox" id="hide-resolved" /> Hide resolved items</label>
${sections.join("\n") || '<p class="missing">No feedback yet.</p>'}
<script type="application/json" id="feedback-data">${data}</script>
</body>
</html>
`
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

// Loads every item of the program's sessions and its screenshot. A
// screenshot that cannot be downloaded leaves the item without an image and
// is counted in `missing`. onProgress(done, total) follows the screenshots.
export async function collectExport({
  store,
  programId,
  onProgress = () => {},
  toDataUrl = blobToDataUrl,
}) {
  const [program, listed] = await Promise.all([
    store.getProgram(programId),
    store.listSessions(programId),
  ])
  const sessions = []
  for (const session of listed) {
    const items =
      session.item_count > 0 ? await store.listItems(session.id) : []
    sessions.push({ ...session, items: items.map(item => ({ ...item })) })
  }
  const queue = sessions
    .flatMap(session => session.items)
    .filter(item => item.screenshot_path)
  const total = queue.length
  let done = 0
  let missing = 0
  onProgress(done, total)
  async function worker() {
    for (let item = queue.shift(); item; item = queue.shift()) {
      try {
        const blob = await store.downloadScreenshot(item.screenshot_path)
        item.imageDataUrl = await toDataUrl(blob)
      } catch {
        missing++
      }
      onProgress(++done, total)
    }
  }
  await Promise.all(Array.from({ length: CONCURRENT_DOWNLOADS }, worker))
  return { program, sessions, missing }
}

export function exportFilename(program, date = new Date()) {
  const slug =
    programLabel(program)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || program.gt_key
  const day = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-")
  return `${slug}-feedback-${day}.html`
}
