---
name: gt-feedback-harness
description: Use when a GuidedTrack program needs feedback from human reviewers or testers, when asked to send a program out for review or to share a review or test link, when asked to check, read, triage, fix or resolve reviewer feedback, annotated screenshots or the feedback inbox of a GuidedTrack program, or before running the gt-feedback-harness command.
---

# GuidedTrack Feedback Harness

## Overview

The harness wraps a published GuidedTrack program in a page where reviewers take screenshots, draw on them, and type comments. `npx gt-feedback-harness` is its command line: JSON on stdout, `{"error": ...}` on stderr with exit code 1. `npx gt-feedback-harness --help` lists every command and flag. This skill covers what the help text does not: the order of work and the judgment calls.

## Before the first command

- **Installed?** If `npx gt-feedback-harness --help` fails, run `npm install --save-dev github:jrc03c/gt-feedback-harness`.
- **Credentials.** The command reads `GT_FEEDBACK_HARNESS_EMAIL` and `GT_FEEDBACK_HARNESS_PASSWORD` from the environment or `.env` in the current directory. Only the user can create them, on the harness's account page (**Generate script password**). If they are missing, or a command answers `Invalid login credentials` (generating a new password revokes the old one), ask the user for new ones. Check for the variable names without printing their values.
- **Git.** Make sure `.env` and the feedback output directory are git-ignored. Screenshots can show reviewers' answers.

## Sending a program out for review

1. Push the program to GuidedTrack first. Reviewers see the published version, not the local file.
2. Run `npx gt-feedback-harness setup "<program name or key>"`. It is safe to repeat. With `GT_EMAIL` and `GT_PASSWORD` set it also allows the harness page on the program's Publish page. Without them it takes a key only and `page_added` is `null`: tell the user to add the harness URL on the Publish page themselves, or the links will not load the program.
3. Give the user `links.run` (a normal run) and `links.test` (GuidedTrack's test mode). To address a link to one reviewer, append `&name=` and their URL-encoded name, for example `&name=Bea%20Lee`.

## Handling feedback

1. Run `npx gt-feedback-harness feedback <key> --out <dir>`. It returns unresolved items only.
2. **Look at every screenshot.** Open each item's `files.annotated` PNG. The text is often just "fix this"; the drawing says what "this" is. An item's `text` can be empty when the whole comment is in a callout (`annotations[].text`). If `files.annotated` is `null`, the output has a `warning`: open the `.webp` and read the callouts from `annotations`.
3. **Find the source.** `context.lines` lists the source lines that were on screen, per `program` (sub-programs appear under their own names). Line numbers count from 1, like GuidedTrack's editor and its error messages. A run of plain text is listed as its full range, but a keyword such as `*question` is listed by its own line only, so its answers and attributes are on the indented lines below the one listed. The numbers describe the published version at capture time, so if the local file has changed since the last push, match on the text in the screenshot instead. `context.variables` holds the run's variables at that moment; use them to work out which branch the reviewer was on.
4. **Sort each item.**
   - A clear request for a specific change: make the change, and only that change.
   - A question, an opinion, or a request whose target is uncertain: change nothing, leave it unresolved, and tell the user how you read it.
   - An item the user has decided not to act on: resolve it. Resolving is also how an item is dismissed.
5. Push the program to GuidedTrack.
6. **Resolve after the push, not before.** Run `npx gt-feedback-harness resolve <item id>` once the published program contains the fix. Resolved means "a reviewer opening the link would no longer see this problem", and resolved items drop out of the default `feedback` output, so an item resolved early is a fix nobody will check. An edited local file is not a fix. If you cannot push, leave the items unresolved and put the exact `resolve` commands in your report for the user to run after pushing.
7. Report per item: what the reviewer pointed at, what you changed, and whether it is resolved.

## Deleting

`npx gt-feedback-harness unregister` deletes the program's sessions, feedback, and screenshots and kills its links, with no confirmation and no undo. Run it only when the user asks for that command or asks to delete the program's feedback. A request to tidy up or clean the inbox is not that request.

## Keeping this skill current

After `npm update gt-feedback-harness`, run `npx gt-feedback-harness install-skill` to replace this file with the version that matches the installed command.
