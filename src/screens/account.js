import { withDeveloper } from "./developer.js"
import {
  isGithubUsername,
  normalizeGithubUsername,
  userLabel,
} from "../format.js"
import { OAUTH_PROVIDER } from "../config.js"
import { harnessPageUrl, renderErrorBanner } from "./banners.js"

export async function mountAccount({
  root,
  store,
  provider = OAUTH_PROVIDER,
  pageUrl = harnessPageUrl(),
  confirm = message => window.confirm(message),
}) {
  await withDeveloper({
    root,
    store,
    provider,
    pageUrl,
    render: async user => {
      root.innerHTML = `
        <main class="harness-home harness-account">
          <p><a href="?dev">All programs</a></p>
          <h1>Your account</h1>
          <dl>
            <dt>Signed in as</dt><dd class="harness-account-name"></dd>
            <dt>Email</dt><dd class="harness-account-email"></dd>
          </dl>
          <section class="harness-script-access">
            <h2>Script access</h2>
            <p>Scripts and agents sign in with your email and a script password instead of GitHub. Generating one again replaces the old one, which is how to revoke it. It is shown only once.</p>
            <button type="button" data-action="script-password">Generate script password</button>
            <p class="harness-error" hidden></p>
          </section>
          <section class="harness-developers">
            <h2>Developers</h2>
            <p>Only these GitHub accounts can sign in to the developer pages. Anyone on the list can add or remove people. Reviewers are not affected; they never sign in.</p>
            <ul></ul>
            <form class="harness-register">
              <label>GitHub username <input name="username" required placeholder="octocat" autocomplete="off" /></label>
              <button type="submit">Add developer</button>
            </form>
            <p class="harness-error" hidden></p>
          </section>
          <section class="harness-danger-zone">
            <h2>Delete account</h2>
            <p>Deleting your account removes every program you registered, all of their sessions and feedback, and all screenshots. Signing in with GitHub again afterwards starts a fresh account.</p>
            <button type="button" class="harness-danger" data-action="delete-account">Delete account</button>
            <p class="harness-error" hidden></p>
          </section>
        </main>`
      root.querySelector(".harness-account-name").textContent = userLabel(user)
      root.querySelector(".harness-account-email").textContent =
        user.email || "(none)"
      bindScriptPassword(root.querySelector(".harness-script-access"), store)
      await bindDevelopers({
        section: root.querySelector(".harness-developers"),
        store,
        confirm,
        me: normalizeGithubUsername(userLabel(user)),
        remount: () =>
          mountAccount({ root, store, provider, pageUrl, confirm }),
        onError: message => renderErrorBanner(root, message),
      })
      const button = root.querySelector('[data-action="delete-account"]')
      const errorBox = root.querySelector(".harness-danger-zone .harness-error")
      button.addEventListener("click", async () => {
        if (
          !confirm(
            "Delete your account? This removes all your programs, their sessions and feedback, and all screenshots. It cannot be undone.",
          )
        )
          return
        button.disabled = true
        errorBox.hidden = true
        try {
          // Signing out at the end triggers the auth listener, which shows
          // the sign-in prompt.
          await store.deleteAccount()
        } catch (failure) {
          errorBox.textContent = `Could not delete the account: ${failure.message}`
          errorBox.hidden = false
          button.disabled = false
        }
      })
    },
  })
}

// Shows the generated credentials as the two lines a .env file needs.
export function envLines({ email, password }) {
  return `GT_FEEDBACK_HARNESS_EMAIL="${email}"\nGT_FEEDBACK_HARNESS_PASSWORD="${password}"`
}

function bindScriptPassword(section, store) {
  const button = section.querySelector('[data-action="script-password"]')
  const errorBox = section.querySelector(".harness-error")
  button.addEventListener("click", async () => {
    button.disabled = true
    errorBox.hidden = true
    try {
      const credentials = await store.setScriptPassword()
      let output = section.querySelector("pre")
      if (!output) {
        output = document.createElement("pre")
        output.className = "harness-url"
        button.insertAdjacentElement("afterend", output)
      }
      output.textContent = envLines(credentials)
    } catch (failure) {
      errorBox.textContent = `Could not generate a password: ${failure.message}`
      errorBox.hidden = false
    } finally {
      button.disabled = false
    }
  })
}

// The developer list with its add form. Changes redraw only this section, so
// a script password shown above stays on screen. Removing yourself empties
// the list you are allowed to read, and the page falls back to the gate.
async function bindDevelopers({
  section,
  store,
  confirm,
  me,
  remount,
  onError,
}) {
  const list = section.querySelector("ul")
  const form = section.querySelector("form")
  const errorBox = section.querySelector(".harness-error")
  const fail = message => {
    errorBox.textContent = message
    errorBox.hidden = false
  }

  function draw(developers) {
    list.replaceChildren(
      ...developers.map(developer => {
        const name = developer.github_username
        const row = document.createElement("li")
        row.innerHTML = `<span class="harness-developer-name"></span><span class="harness-developer-note"></span>`
        row.firstChild.textContent = name
        const notes = []
        if (name === me) notes.push("you")
        if (developer.added_by) notes.push(`added by ${developer.added_by}`)
        row.lastChild.textContent = notes.join(", ")
        if (!developer.permanent) {
          const button = document.createElement("button")
          button.type = "button"
          button.dataset.action = "remove-developer"
          button.textContent = "Remove"
          button.addEventListener("click", () => remove(name, button))
          row.appendChild(button)
        }
        return row
      }),
    )
  }

  async function refresh() {
    const developers = await store.listDevelopers()
    if (developers.length === 0) {
      try {
        await remount()
      } catch (failure) {
        onError(failure.message)
      }
      return
    }
    draw(developers)
  }

  async function remove(name, button) {
    const question =
      name === me
        ? "Remove yourself from the developer list? You will lose access to the developer pages until someone adds you back."
        : `Remove ${name} from the developer list? They will no longer be able to register or manage programs.`
    if (!confirm(question)) return
    button.disabled = true
    errorBox.hidden = true
    try {
      await store.removeDeveloper(name)
      await refresh()
    } catch (failure) {
      fail(`Could not remove ${name}: ${failure.message}`)
      button.disabled = false
    }
  }

  form.addEventListener("submit", async event => {
    event.preventDefault()
    errorBox.hidden = true
    const name = normalizeGithubUsername(new FormData(form).get("username"))
    if (!isGithubUsername(name)) {
      fail("That doesn't look like a GitHub username.")
      return
    }
    const button = form.querySelector("button")
    button.disabled = true
    try {
      await store.addDeveloper(name)
      form.reset()
      await refresh()
    } catch (failure) {
      fail(
        failure.code === "23505"
          ? `${name} is already on the list.`
          : `Could not add ${name}: ${failure.message}`,
      )
    } finally {
      button.disabled = false
    }
  })

  draw(await store.listDevelopers())
}
