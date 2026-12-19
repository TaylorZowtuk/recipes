# Access: Editors, the Service Token and sign-in

This page explains who can change a stack, and how to add or remove an Editor, rotate the Service
Token, and look after each stack's Google OAuth client.

## Who can do what

| Who | How the API knows | Can |
| --- | --- | --- |
| Visitor | No cookie and no token | Read the Collection, recipes, settings, Favorite Sites and Fridge. Sees a Demo Week Plan and Grocery List. Changes nothing. |
| Editor (a person) | A valid `plateful_session` cookie for an email on the Editor Allowlist | Everything in the app |
| Editor (a CLI) | The `x-plateful-service-token` header matches the stack's hash | Everything the API allows an Editor, plus saving as the bulk import and saving a spreadsheet Source |

The API asks one question, "is this an Editor?", in [`auth.py`](../../backend/src/recipes/auth.py).
Nothing else in the code knows how someone signed in. See
[Roles and sign-in](../guide/roles-and-sign-in.md) for the household's view.

## Where the settings live

Every access setting is a SecureString in SSM, under `/plateful/<stack>/`. Each stack has its own.

| Parameter | Holds | Changed by |
| --- | --- | --- |
| `editor-allowlist` | Editors' emails, comma-separated | You (wizard stages 12–13, 16, or the AWS CLI) |
| `session-hmac-key` | The cookie signing key: 32 or more random bytes, base64 | The wizard |
| `service-token-hash` | The hex SHA-256 of the Service Token | You (wizard, or the AWS CLI) |
| `google-client-id` | The stack's Google OAuth web client ID | The wizard |

The API reads them once, then again after 5 minutes. **A change takes effect within 5 minutes**, on
every running Lambda. If a read fails, the API keeps the last good values.

You can change a parameter with the setup wizard (run it again and answer **y** to **Replace it?**)
or with the AWS CLI. The AWS CLI commands below run in **AWS CloudShell** in the console, in
`us-west-2`, so no keys sit on your machine.

## Add or remove an Editor

!!! warning "Use the right stack"
    Each stack has its own allowlist. The watched browser's test account goes on staging's only,
    never prod's.

1. Read the current list:

    ```sh
    aws ssm get-parameter --name /plateful/prod/editor-allowlist --with-decryption \
      --query Parameter.Value --output text
    ```

2. Write the new list, comma-separated, with every address you want to keep:

    ```sh
    aws ssm put-parameter --name /plateful/prod/editor-allowlist --type SecureString --overwrite \
      --value 'first@example.com,second@example.com'
    ```

3. For a new Editor, add the email to the Google OAuth client's test users too: Google Cloud
   console → **Google Auth platform** → **Audience** → **Test users** → **Add users**.
4. Wait 5 minutes.

**Result:** a new Editor can sign in. A removed Editor's session stops working: the API checks the
email in the cookie against the allowlist on every request, so the next request is a Visitor's.

| Rule | Detail |
| --- | --- |
| Matching | Case does not matter; spaces around each address are trimmed |
| Verified email | Google must say the email is verified, or sign-in answers `403` |
| Not on the list | Sign-in answers `403` with `That Google account isn't an editor here` |
| Two lists | Google's test users, and the stack's allowlist. Both must hold the address. |

!!! note
    Only the household's two emails, the watched browser's test account (staging only) and nothing
    else belong on the lists. The repo is public: never write the addresses in a file in the repo.

## Sessions

| Property | Value |
| --- | --- |
| Cookie | `plateful_session`, `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/api` |
| Contents | The email and the issue time, signed with HMAC-SHA-256 and `session-hmac-key` |
| Lifetime | 365 days after it was last issued |
| Renewal | `GET /api/session` re-issues it when it is more than a day old. Only this read re-issues it, so a sign-out is never undone by a request in flight. |
| Sign out | Clears the cookie on that device only. There is no device list. |
| A lost phone | Stays signed in until it expires, unless you remove the email or rotate the key |

To sign **every** device out of a stack, replace `session-hmac-key` (wizard stage 12 or 13, answer
**y**). Every Editor then signs in again.

See the [editor sign-in ADR](../adr/2026-09-29-editor-sign-in.md) and the
[session cookie ADR](../adr/2026-11-04-session-cookie-reissued-only-when-reading-the-session.md).

## The Service Token

The Service Token lets the local CLIs (`enrich`, `fallback`, `bulk_import`, `backup pull`) act as an
Editor without a browser.

| Property | Value |
| --- | --- |
| One per stack | staging and prod have different tokens |
| Plaintext | Only in your password manager, as "Plateful &lt;stack&gt; service token" |
| In AWS | Only its SHA-256, in `service-token-hash`. The API compares hashes in constant time. |
| How CLIs get it | The `PLATEFUL_SERVICE_TOKEN` environment variable |
| How CLIs send it | The `x-plateful-service-token` header, on every request, to the base URL's origin only. Redirects to another host are not followed. |
| Local `make dev` | `local-dev-service-token` |

`make enrich`, `make fallback`, `make backup` and `make bulk-import` pass `PLATEFUL_SERVICE_TOKEN`
into the container. No other make target does. Export it in your shell, never on a command line:

```sh
read -rs PLATEFUL_SERVICE_TOKEN && export PLATEFUL_SERVICE_TOKEN
```

For Claude Code, export it in the shell, then start Claude Code from that shell. The token must
never appear in chat, a command, output or a file.

### Rotate the Service Token

1. In your password manager, generate a new random password of 40 or more characters. Save it as
   "Plateful &lt;stack&gt; service token", in place of the old one.
2. Run the setup wizard. At stage 12 (staging) or 13 (prod), answer **y** to **Replace it?** for
   `service-token-hash`, and paste the new token.

    Or, in CloudShell, store the hash without the token touching a command line:

    ```sh
    read -rs TOKEN && printf '%s' "$TOKEN" | sha256sum | cut -d' ' -f1 | tr -d '\n' \
      | aws ssm put-parameter --name /plateful/prod/service-token-hash --type SecureString \
          --overwrite --value file:///dev/stdin
    unset TOKEN
    ```

3. Wait 5 minutes.

**Result:** the new token works; the old one is a Visitor.

## Google OAuth clients

Each stack has its own OAuth client in one Google Cloud project.

| Setting | Value |
| --- | --- |
| Type | Web application, named "Plateful &lt;stack&gt;" |
| Publishing status | **Testing** (never **In production**). With only `openid`, `email` and `profile`, Testing sign-ins do not expire after 7 days. |
| Test users | The Editors, and the watched browser's test account |
| Authorized JavaScript origins | The stack's CloudFront URL. Staging also: `http://localhost:5173`, and `http://localhost:<port>` for each other `DEV_PORT` |
| Redirect URIs, client secret | None |
| Stored in | `/plateful/<stack>/google-client-id` |

The PWA gets the client ID from `GET /api/session`. The API accepts only ID tokens issued for its own
stack's client. If the parameter still holds the placeholder, sign-in answers `503` with
`Sign-in isn't configured`.

| Task | How |
| --- | --- |
| Add a `make dev` port | Add `http://localhost:<port>` to staging's client origins. Origins can take a few minutes to apply. |
| A new CloudFront URL (stack made again) | Update the client's origin, then run the wizard so it reads the new URL |
| Replace the client | Make a new client, then run the wizard and replace `google-client-id` |

## The watched browser's test account

`make browser` shows a real Chromium on staging to you, while an agent drives it. It signs in with a
dedicated Google account.

| Rule | Why |
| --- | --- |
| A fresh account used for nothing else | An agent types into the browser |
| On staging's allowlist, never prod's | The wizard (stage 16) refuses an address on prod's list |
| A test user on the OAuth project | Both clients share the project, so it is a test user for prod's client too. Prod's allowlist keeps it out. |
| `make browser` opens only local `make dev` or exactly `STAGING_URL` | Prod and CI are refused |

See the [watched browser ADR](../adr/2026-10-25-watched-browser.md).

## The staging dev profile

`make dev STAGING_PROFILE=<profile>` runs the API locally against staging's table, images bucket,
backup bucket and parameters. It uses an access key for the IAM user `plateful-staging-dev`, which
can reach staging's data only.

| Task | How |
| --- | --- |
| Make the key | Wizard stage 17 |
| Rotate the key | Delete the profile's section in `~/.aws/credentials` and the old key in IAM (**Users** → `plateful-staging-dev`), then run wizard stage 17 |
| Revoke it now | IAM → **Users** → `plateful-staging-dev` → **Security credentials** → deactivate the key |

`make dev` mounts all of `~/.aws` read-only into the API container. Name only the staging profile,
never a prod or admin profile.

## Related

- [First-time setup](first-time-setup.md)
- [Configuration reference: SSM parameters](../reference/configuration.md#ssm-parameters)
- [Troubleshooting](troubleshooting.md)
