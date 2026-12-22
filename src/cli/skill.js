// Copies the agent skill that ships with this package into a project's
// skills directory, replacing an older copy, so the skill always matches the
// installed command line.
import { cp, rm } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

export const SKILL_NAME = "gt-feedback-harness"

const SOURCE = fileURLToPath(
  new URL(`../../skills/${SKILL_NAME}`, import.meta.url),
)

export async function installSkill({
  dir = path.join(".claude", "skills"),
  cwd = process.cwd(),
  source = SOURCE,
} = {}) {
  const target = path.join(dir, SKILL_NAME)
  const absolute = path.resolve(cwd, target)
  await rm(absolute, { recursive: true, force: true })
  await cp(source, absolute, { recursive: true })
  return { skill: SKILL_NAME, installed: path.join(target, "SKILL.md") }
}
