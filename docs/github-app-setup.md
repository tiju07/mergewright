# Creating the GitHub App (local development)

You do this once. The finished app needs four repository permissions, three webhook events and one
private key. Nothing here costs money.

## 1. Start a webhook tunnel

GitHub can't reach `localhost`, so a smee.io channel relays webhooks to your machine.

1. Open <https://smee.io/new> and copy the channel URL (`https://smee.io/AbC123…`).
2. Put it in `.env` as `SMEE_URL=…`.
3. Run `make tunnel` and leave it running. It forwards deliveries to
   `http://localhost:8080/github/webhook`.

Until phase 3 lands, the webhook route returns 404. That's expected: the tunnel log will show GitHub's
`ping` delivery arriving, which is all this step needs to prove.

## 2. Register the app

Go to **GitHub → Settings → Developer settings → GitHub Apps → New GitHub App**
(<https://github.com/settings/apps/new>).

| Field | Value |
|---|---|
| GitHub App name | `Mergewright Dev (<your-login>)`. Names are global, so it needs a unique suffix |
| Homepage URL | `http://localhost:8080` |
| Callback URL | `http://localhost:8080/api/auth/github/callback` |
| Expire user authorization tokens | ✅ checked |
| Request user authorization (OAuth) during installation | ☐ unchecked (dashboard sign-in is a separate flow) |
| Enable Device Flow | ☐ unchecked |
| Setup URL | leave empty |
| Webhook → Active | ✅ checked |
| Webhook URL | your smee channel URL |
| Webhook secret | output of `python3 -c "import secrets; print(secrets.token_hex(32))"`. Save it for step 3 |

**Repository permissions** (leave everything else at *No access*):

| Permission | Access | Why |
|---|---|---|
| Contents | Read and write | clone the repo, push the agent's branch |
| Issues | Read and write | read the issue, post "On it" and status comments, read labels |
| Pull requests | Read and write | open the draft PR, read review comments |
| Metadata | Read-only | mandatory; GitHub selects it automatically |

**Account permissions:** none.

**Subscribe to events:** ✅ Issues, ✅ Issue comment, ✅ Pull request review.
GitHub always sends `installation` and `installation_repositories` to apps, so they have no checkbox.

**Where can this GitHub App be installed?** *Only on this account* for development. The public demo app
later uses *Any account*.

Click **Create GitHub App**.

## 3. Collect credentials into `.env`

On the app's settings page:

| `.env` key | Where to find it |
|---|---|
| `GITHUB_APP_ID` | "App ID" near the top |
| `GITHUB_APP_SLUG` | the last path segment of the app's public URL (`github.com/apps/<slug>`) |
| `GITHUB_CLIENT_ID` | "Client ID" |
| `GITHUB_CLIENT_SECRET` | **Generate a new client secret** (it's shown once) |
| `GITHUB_WEBHOOK_SECRET` | the secret from step 2 |
| `SESSION_SECRET` | `python3 -c "import secrets; print(secrets.token_urlsafe(48))"` |

Private key: scroll to **Private keys → Generate a private key**. A `.pem` downloads. Move it into place:

```bash
mkdir -p secrets && mv ~/Downloads/<app-name>.*.private-key.pem secrets/app.pem && chmod 600 secrets/app.pem
```

`secrets/` is gitignored and mounted read-only at `/secrets` in the `api` and `worker` containers only.
It is never mounted into a sandbox. Keep `GITHUB_PRIVATE_KEY_PATH=/secrets/app.pem`.

## 4. Install it on the demo repo

1. Create the public demo repo (e.g. `gh repo create <you>/mergewright-demo --public --add-readme`).
2. On the app settings page, open **Install App**, choose your account, then **Only select repositories**
   and pick the demo repo.
3. Create the trigger label (the app also creates it on install from phase 3 onwards):
   ```bash
   gh label create "agent:attempt" --repo <you>/mergewright-demo --color 5319E7 \
     --description "Ask Mergewright to attempt a fix"
   ```
4. Set `PUBLIC_DEMO_REPO=<you>/mergewright-demo` in `.env`.

## 5. Check

- The tunnel terminal shows an `installation` delivery (from step 4) and the earlier `ping`.
- On the app settings page, **Advanced → Recent Deliveries** lists them. Once phase 3 ships, you can
  click **Redeliver** to replay any of them against your local stack.
