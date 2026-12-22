export function formatLines(lines) {
  if (!Array.isArray(lines) || lines.length === 0) return "no line information"
  const byProgram = new Map()
  for (const line of lines) {
    const program = line.program || "main"
    if (!byProgram.has(program)) byProgram.set(program, [])
    byProgram.get(program).push(line)
  }
  return Array.from(byProgram, ([program, ranges]) => {
    const parts = ranges.map(({ from, to }) =>
      from === to ? `${from}` : `${from}-${to}`,
    )
    const word =
      ranges.length === 1 && ranges[0].from === ranges[0].to ? "line" : "lines"
    return `${program}: ${word} ${parts.join(", ")}`
  }).join("; ")
}

export function formatDate(iso) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return "unknown time"
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  })
}

export function formatDuration(startIso, endIso) {
  const minutes = Math.floor((new Date(endIso) - new Date(startIso)) / 60000)
  if (!Number.isFinite(minutes) || minutes < 1) return "under a minute"
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

export function programLabel(program) {
  return program.label ? program.label : program.gt_key
}

// Who is signed in: the GitHub username Supabase stores from the profile,
// else the email, else a generic label so the header is never blank.
export function userLabel(user) {
  const meta = (user && user.user_metadata) || {}
  for (const value of [
    meta.user_name,
    meta.preferred_username,
    user && user.email,
  ]) {
    if (typeof value === "string" && value.trim()) return value.trim()
  }
  return "Signed in"
}

// What a person types for a GitHub username, as the developer list stores
// it: lowercase, without a leading @ or surrounding spaces.
export function normalizeGithubUsername(input) {
  return String(input || "")
    .trim()
    .replace(/^@/, "")
    .toLowerCase()
}

// GitHub's own rule: letters, digits, and single hyphens between them, at
// most 39 characters.
export function isGithubUsername(name) {
  return /^[a-z0-9]([a-z0-9]|-(?=[a-z0-9])){0,38}$/.test(name)
}

// The rows of an item's Context block, as [term, value] pairs; empty values
// are kept so callers decide whether to show them.
export function contextRows(context, format = formatDate) {
  const c = context || {}
  const rows = [
    ["Lines", formatLines(c.lines)],
    ["Run id", c.runId || ""],
    ["Program", c.programName || ""],
    ["Node", c.nodeId || ""],
    [
      "Viewport",
      c.viewport ? `${c.viewport.width} x ${c.viewport.height}` : "",
    ],
    ["Browser", c.userAgent || ""],
    ["Captured", c.capturedAt ? format(c.capturedAt) : ""],
  ]
  for (const [name, value] of Object.entries(c.variables || {}))
    rows.push([`Variable ${name}`, JSON.stringify(value)])
  if (c.variablesTruncated) rows.push(["Variables", "truncated at 100 KB"])
  return rows
}
