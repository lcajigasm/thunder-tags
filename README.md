# Thunder Tags

[![Latest release](https://img.shields.io/github/v/release/lcajigasm/thunder-tags?label=release)](https://github.com/lcajigasm/thunder-tags/releases/latest)
[![Build](https://github.com/lcajigasm/thunder-tags/actions/workflows/build.yml/badge.svg)](https://github.com/lcajigasm/thunder-tags/actions/workflows/build.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A **Thunderbird** extension that brings **Gmail labels** into the mail client: it shows them in the message list and on each message, and lets you **create, edit, delete and apply** them without leaving Thunderbird.

**[⬇ Download the latest release (.xpi)](https://github.com/lcajigasm/thunder-tags/releases/latest/download/thunder-tags.xpi)** · [All releases](https://github.com/lcajigasm/thunder-tags/releases) · [Website](https://lcajigasm.github.io/thunder-tags/) · [Privacy Policy](https://lcajigasm.github.io/thunder-tags/privacy.html)

Thunder Tags is free, open-source software. It runs entirely on your computer and has no servers of its own: your Google data never leaves your machine except to talk to Google itself. See [how Google user data is used](#use-of-google-user-data).

## Features

- **See labels in the message list.** Every Gmail label is mirrored as a native Thunderbird tag with its color. In the cards view each card shows as many label chips, with name and color, as fit; in the table view the names appear in the “Tags” column. They also work with the quick filter, searches and saved folders.
- **See labels on the open message**, as a row of colored chips above the message body and as tags in the message header.
- **Apply and remove labels**, in three ways:
  - the **Labels** button in the message header (or in the main toolbar, for the list selection), with a search box;
  - the **Gmail labels** context menu of the message list, including multi-selection;
  - native Thunderbird tags (*Message → Tag*, keyboard shortcuts…): the change is sent to Gmail.
- **Create labels** right from the search box (type a new name and press Enter) or from the options page, including nested ones (`Parent/Child`).
- **Edit labels**: rename, change the color (Gmail's official palette) and delete.
- **Two-way sync.** Whatever you change in Gmail (web, mobile, filters) reaches Thunderbird on the next sync, and vice versa.
- **Multiple** Gmail or Google Workspace accounts at once.
- Interface in English and Spanish.

## Requirements

- Thunderbird **128 or later**.
- A Gmail or Google Workspace account set up in Thunderbird over **IMAP**.

## Installation

1. Download [`thunder-tags.xpi`](https://github.com/lcajigasm/thunder-tags/releases/latest/download/thunder-tags.xpi) (if your browser tries to install it, use *right-click → Save Link As…*).
2. In Thunderbird, open **Tools → Add-ons and Themes**.
3. Click the gear ⚙ → **Install Add-on From File…** and pick the `.xpi` (or drag it onto that window).
4. Accept the permissions. Thunderbird warns that the extension has full access: that is because it includes a small privileged component to draw the label chips on the message list cards. The extension's options page then opens.

### Updates

Thunderbird updates the extension by itself: it checks for new releases about once a day and installs them when **Allow automatic updates** is on (Add-ons and Themes → Thunder Tags → Details; it is on by default). To update right away, use the gear ⚙ → **Check for Updates**.

Versions older than 0.4.1 do not know where to look for updates, so they need one last manual install of the latest `.xpi`.

## Setup

### 1. Connect your account

On the options page, click **Connect to Gmail** next to your account and grant access in the Google window. There is nothing else to configure.

The options page opens by itself after installing. To open it later: **Add-ons and Themes → Thunder Tags → 🔧 (Options)**, or “Manage labels…” from any of the extension's menus.

Google will show a **“Google hasn't verified this app”** screen, because the extension has not gone through Google's verification process. Click **Advanced → Go to Thunder Tags** to continue. The app is limited to 100 users; if that limit is reached, use [your own OAuth client](#google-oauth-client).

The first sync then starts. With many labeled messages it can take a few minutes; progress is shown on the same page.

> **If you see “Before connecting, enter your Google OAuth client below”**, the package you installed has no built-in OAuth client (for instance, because you built it yourself). Follow [Google OAuth client](#google-oauth-client) and paste the ID and secret into the “Own OAuth client” section.

### 2. Show labels in the message list

- **Table view**: click the column picker in the list header → **Tags** to see the label names.
- **Cards view**: each card shows the label chips that fit on its last row, right-aligned; hover to see all of them.

### 3. Check that it is working

Under the account, the options page shows how many labeled messages Gmail reported and how many of them were found and tagged in Thunderbird. A message can only be tagged once Thunderbird has downloaded its headers, so folders you have never opened may not count yet.

## Usage

| I want to… | How |
| --- | --- |
| See a message's labels | Chips on each card (or the “Tags” column) in the list; chips above the body of the open message |
| Add or remove a label | **Labels** button on the message, or right-click in the list → **Gmail labels** |
| Label several messages | Select them and use the context menu or the **Labels** button in the main toolbar |
| Create a label | Type the name in the **Labels** search box and press Enter, or Options → Labels |
| Rename, recolor or delete | Options → Labels |
| Force a sync | Options → Accounts → **Sync now** |

### Settings

- **Sync every (minutes)**: how often changes made in Gmail are fetched (default: 5). A sync also runs when new mail arrives.
- **Max messages per label**: how many messages (the most recent ones) are synced per label (default: 1000; `0` = all).
- **Send changes made with native Thunderbird tags to Gmail**: turn it off if you only want changes made from the extension's own menus to count.

## How it works

- Thunderbird does not expose Gmail labels to extensions, so Thunder Tags uses the **Gmail REST API** with OAuth 2.0 (authorization code + PKCE) and the `gmail.modify` scope.
- On each sync it asks Gmail which messages carry each label and matches every message to its Thunderbird counterpart by its `Message-ID` header. Only messages it has not seen before need a detailed request, so later syncs are light.
- Each Gmail label maps to a Thunderbird tag whose key starts with `gml_`. The extension **only touches those**: your own Thunderbird tags are left alone. If you already had a tag with the same name as a Gmail label, the Gmail one is created as “Name (Gmail)”.
- Only user labels are synced; system ones (Inbox, Sent, Starred…) are already shown by Thunderbird as folders or flags.

## Privacy

Full policy in [`PRIVACY.md`](PRIVACY.md). In short:

- The extension only talks to `gmail.googleapis.com` and `oauth2.googleapis.com`. There are no intermediate servers and no telemetry.
- For each message it only reads its identifier, its `Message-ID` header and its labels; never the content.
- Access tokens (and your own OAuth client, if you enter one) are stored in the extension's local storage, inside your Thunderbird profile. **Disconnecting** an account revokes the token and deletes its data.

## Known limitations

- Thunderbird supports a single color per tag: Gmail's background color is used (or the text color when the background is very light).
- Changes made in Gmail only show up after the next sync.
- For labels with more messages than the configured limit, the oldest messages are not tagged, and removing the label from them in Gmail is not detected.
- Deleting a label through the API does not delete its sub-labels.
- IMAP accounts only.
- The label chips on the cards rely on Thunderbird's internal message list markup. If a future Thunderbird version changes it, the chips disappear and Thunderbird's own colored dots remain; everything else keeps working.

## Use of Google user data

Thunder Tags asks for a single Google OAuth scope when you click “Connect to Gmail”:

| Scope | Why it is needed |
| --- | --- |
| `https://www.googleapis.com/auth/gmail.modify` | To read which labels each message carries, to add and remove labels on messages, and to create, rename, recolor and delete labels. |

Narrower scopes are not enough: `gmail.labels` can manage label definitions but cannot read or change the labels of a message, and `gmail.metadata` / `gmail.readonly` cannot apply a label. `gmail.modify` is the narrowest scope that covers showing and applying labels.

**What is accessed.** Only the list of labels (name, color, visibility), and for labeled messages their Gmail identifier, `Message-ID` header and label ids, plus your email address to show which account is connected. Message bodies, attachments and contacts are never requested.

**What it is used for.** Solely to provide the user-facing features described above: showing Gmail labels inside Thunderbird and applying the label changes you make.

**Where it is stored.** Only locally, in the extension's storage inside your Thunderbird profile (access tokens and a cache of the data above). Disconnecting the account revokes the token and deletes it.

**Who it is shared with.** Nobody. The extension talks directly to `gmail.googleapis.com` and `oauth2.googleapis.com`; there is no backend, telemetry, analytics or advertising. No human, including the developers, can read your data, and it is never used to develop or train AI/ML models.

**Limited Use.** Thunder Tags' use and transfer of information received from Google APIs to any other app adheres to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.

The full [Privacy Policy](PRIVACY.md) has the details, including how to delete your data and revoke access.

## Google OAuth client

The extension talks to the Gmail API, and Google requires every application to identify itself with an OAuth client. There are two ways to provide one:

- **Built into the package** (the default): whoever publishes the extension creates it once and the build embeds it, so users just click “Connect to Gmail”.
- **Your own**: in Options → “Use my own OAuth client (advanced)”. It takes precedence over the built-in one.

Either way, the client is created the same way:

1. Go to [console.cloud.google.com](https://console.cloud.google.com/) and **create a project**.
2. Under **APIs & Services → Library**, find **Gmail API** and click **Enable**.
3. Under **APIs & Services → OAuth consent screen**, configure the app and add the scope `https://www.googleapis.com/auth/gmail.modify`:
   - **Internal** (Google Workspace): only accounts in your organization can connect, with no warnings or limits.
   - **External**: works for any Google account. Move the app to **In production** so the authorization does not expire every 7 days. Until Google verifies the app, connecting shows an “unverified app” warning and there is a cap of 100 users; lifting it requires Google's verification for restricted scopes.
   - To publish an external app, Google also asks for a home page URL and a privacy policy URL, with their domain listed under “Authorized domains”. This project uses its GitHub Pages site (the `docs/` folder): `https://lcajigasm.github.io/thunder-tags/` and `https://lcajigasm.github.io/thunder-tags/privacy.html`, with `lcajigasm.github.io` as the domain. Google's verification requires proving ownership of that domain in Search Console.
   - The scope does not appear in the search box: paste it under “Manually add scopes”.
4. Under **APIs & Services → Credentials → Create credentials → OAuth client ID**, choose the **Desktop app** type.
5. Copy the **client ID** and the **client secret**.

### Embedding it in the package

The build reads the `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` variables and embeds them in the `.xpi`; they are not stored in the repository.

- **In CI**: create them as repository *secrets*.

  ```bash
  gh secret set GOOGLE_CLIENT_ID
  ```

  ```bash
  gh secret set GOOGLE_CLIENT_SECRET
  ```

- **Locally**: put them in a `.env` file (git-ignored) at the project root.

The build checks their format and fixes them if the two values were stored the wrong way round.

A newly created client can take from a few minutes to a few hours to become active: an OAuth error right after creating it may be just that.

Keep in mind that anyone who downloads the `.xpi` can read those credentials. Google accounts for this with “Desktop app” clients, whose secret is not treated as confidential: they give no access to any mailbox unless its owner authorizes it.

## Development

There are no dependencies and no compile step: it is plain JavaScript (Manifest V3).

```bash
npm run check   # syntax, manifest and translations
npm test        # end-to-end engine test against a simulated Gmail and Thunderbird
npm run build   # creates dist/thunder-tags-<version>.xpi
```

To try it without packaging: **Tools → Developer Tools → Debug Add-ons → Load Temporary Add-on…** and pick `manifest.json`.

```
manifest.json
background.js        events, context menu and UI messaging
src/oauth.js         OAuth 2.0 flow with PKCE
src/credentials.js   built-in OAuth client (filled in by the build)
src/gmail.js         Gmail API client
src/engine.js        cache, sync and Thunderbird tags
display/             script that shows the label chips on the open message
docs/                website published with GitHub Pages (home page and privacy policy)
experiments/cards/   privileged API that draws the label chips on the message list cards
popup/               the “Labels” button popup
options/             options page
shared/              shared helpers and styles
_locales/            translations (es, en)
```

### Releasing

The [`build.yml`](.github/workflows/build.yml) workflow validates and packages the extension on every push (the `.xpi` is kept as a run artifact). Pushing a `vX.Y.Z` tag also creates a release with the `.xpi` attached:

1. Update `version` in `manifest.json`.
2. `git tag vX.Y.Z && git push --tags` (the tag must match the version).

The download link at the top always points to the latest release. Each release also carries an `updates.json` generated by the build; installed copies fetch it through the `update_url` in `manifest.json` to update themselves.

## License

[MIT](LICENSE)
