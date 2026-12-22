import { test } from "node:test"
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import path from "node:path"
import { mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"

const BIN = path.resolve("bin/gt-feedback-harness.mjs")

const SKILL = path.resolve("skills/gt-feedback-harness/SKILL.md")

async function run(args, env = {}, cwd = undefined) {
  cwd ??= await mkdtemp(path.join(tmpdir(), "harness-cli-"))
  try {
    const { stdout, stderr } = await promisify(execFile)(
      process.execPath,
      [BIN, ...args],
      { cwd, env: { PATH: process.env.PATH, ...env } },
    )
    return { code: 0, stdout, stderr }
  } catch (error) {
    return { code: error.code, stdout: error.stdout, stderr: error.stderr }
  }
}

test("help lists the commands and the credentials they need", async () => {
  const { code, stdout } = await run(["--help"])
  assert.equal(code, 0)
  for (const word of [
    "setup",
    "programs",
    "sessions",
    "feedback",
    "resolve",
    "unresolve",
    "unregister",
    "install-skill",
  ]) {
    assert.match(stdout, new RegExp(`\\b${word}\\b`))
  }
  assert.match(stdout, /GT_FEEDBACK_HARNESS_EMAIL/)
  assert.match(stdout, /GT_EMAIL/)
})

test("a command without harness credentials fails with a JSON error on stderr", async () => {
  const { code, stdout, stderr } = await run(["programs"])
  assert.equal(code, 1)
  assert.equal(stdout, "")
  const error = JSON.parse(stderr)
  assert.match(error.error, /GT_FEEDBACK_HARNESS_EMAIL/)
})

test("an unknown command is an error", async () => {
  const { code, stderr } = await run(["bogus"])
  assert.equal(code, 1)
  assert.match(JSON.parse(stderr).error, /Unknown command "bogus"/)
})

test("install-skill copies the agent skill into the project without credentials", async () => {
  const cwd = await mkdtemp(path.join(tmpdir(), "harness-cli-"))
  const { code, stdout } = await run(["install-skill"], {}, cwd)
  assert.equal(code, 0)
  const installed = path.join(
    cwd,
    ".claude",
    "skills",
    "gt-feedback-harness",
    "SKILL.md",
  )
  assert.deepEqual(JSON.parse(stdout), {
    skill: "gt-feedback-harness",
    installed: path.join(
      ".claude",
      "skills",
      "gt-feedback-harness",
      "SKILL.md",
    ),
  })
  const shipped = await readFile(SKILL, "utf8")
  assert.equal(await readFile(installed, "utf8"), shipped)

  await writeFile(installed, "stale")
  assert.equal((await run(["install-skill"], {}, cwd)).code, 0)
  assert.equal(
    await readFile(installed, "utf8"),
    shipped,
    "replaces an old copy",
  )
})

test("install-skill --dir chooses another skills directory", async () => {
  const cwd = await mkdtemp(path.join(tmpdir(), "harness-cli-"))
  const { code, stdout } = await run(
    ["install-skill", "--dir", ".agents/skills"],
    {},
    cwd,
  )
  assert.equal(code, 0)
  const installed = path.join(
    ".agents/skills",
    "gt-feedback-harness",
    "SKILL.md",
  )
  assert.equal(JSON.parse(stdout).installed, installed)
  assert.equal(
    await readFile(path.join(cwd, installed), "utf8"),
    await readFile(SKILL, "utf8"),
  )
})

test("the skill ships in the package and has valid frontmatter", async () => {
  const manifest = JSON.parse(await readFile("package.json", "utf8"))
  assert.ok(manifest.files.includes("skills"))
  const text = await readFile(SKILL, "utf8")
  const frontmatter = text.match(/^---\n([\s\S]*?)\n---\n/)
  assert.ok(frontmatter, "starts with frontmatter")
  assert.ok(frontmatter[1].length <= 1024)
  assert.match(frontmatter[1], /^name: gt-feedback-harness$/m)
  assert.match(frontmatter[1], /^description: Use when /m)
})

test("the skill names only commands the CLI has", async () => {
  const text = await readFile(SKILL, "utf8")
  const { stdout: help } = await run(["--help"])
  const named = [
    ...text.matchAll(/npx gt-feedback-harness ([a-z][a-z-]*)/g),
  ].map(match => match[1])
  assert.ok(named.length > 0)
  for (const command of new Set(named)) {
    assert.match(help, new RegExp(`^  (.*\\| )?${command}\\b`, "m"), command)
  }
})
