# Private development host

The Linux ARM64 package runs the Paradev++ host service, its SQLite databases and PTY daemon under one development user. The Mac app and the mobile web client can share an HTTPS origin or use separate private origins. Git, Claude Code and Codex run on that user's machine. The Mac app uses its usual account for the desktop shell. The host and the browser pairing flow run independently of the Paradev API and relay.

## Install on Ubuntu 24.04 ARM64

Download `paradev-private-host-linux-arm64.tar.gz` and `SHA256SUMS` from the same Paradev++ release. Record the full release tag. The package includes Node, native bindings, the Claude and Codex ACP adapters, txcript and its transfer helper. The host needs Git. Install the agent CLIs under the service account and check `claude --version` and `codex --version`. The current adapter floors are Claude Code 2.1.226 and Codex 0.159.0. When installing Codex from standalone release archives, also install the matching `codex-code-mode-host` for the same version and architecture beside `codex`. Keep both binaries together when updating the CLI so Code Mode can launch image generation.

Run the following as the development user, from the download directory, with `release_tag` set to the tag you downloaded.

```bash
sha256sum --check SHA256SUMS
root="$HOME/.local/opt/paradev-private-host"
mkdir -p "$root" "$HOME/.config/systemd/user" "$HOME/.config/paradev-private-host"
mkdir "$root/${release_tag:?set release_tag to the download tag}"
tar -xzf paradev-private-host-linux-arm64.tar.gz -C "$root/$release_tag"
ln -s "$root/$release_tag" "$root/current"
install -m 644 "$root/current/share/private-host/paradev-private-host.service" "$HOME/.config/systemd/user/"
```

Check `tailscale serve status` for existing routes. Choose an unused HTTPS port, set the exact origin in `~/.config/paradev-private-host/service.env` and include the directory containing the agent CLIs in the service PATH. For example, replace the hostname and user in this file.

```ini
PRIVATE_ORIGIN=https://dev.example-tailnet.ts.net:8443
PATH=/home/dev/.local/bin:/usr/local/bin:/usr/bin:/bin
```

```bash
systemctl --user daemon-reload
systemctl --user enable --now paradev-private-host
tailscale serve --bg --https=8443 http://127.0.0.1:48270
```

Tailscale Serve terminates TLS inside the tailnet. Limit access to the machine and chosen port in the tailnet policy. The gateway listens on loopback port 48270 and host-service on loopback port 48271. For unattended operation, enable lingering for the service user according to the host's login policy. [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve)

For a separate mobile hostname, set `PRIVATE_WEB_ORIGIN=https://mobile.example.com` in the same service environment file and restart the user service. Point its DNS record at the host's Tailscale IP. Bind the TLS reverse proxy to that IP and forward to `http://127.0.0.1:48270`, preserving Host and Origin for both HTTP and WebSocket requests. Use DNS-01 for certificate issuance. Keep the Tailscale Serve URL in Fork Settings. A browser on the new hostname requests its own approval.

## Connect and develop

Generate a code for the Mac with `~/.local/opt/paradev-private-host/current/bin/paradev-private-host pair`. A code works once and expires in five minutes. On the Mac, open **Settings → Fork Settings**, enter the service's HTTPS origin and code, and choose **Connect**. The private computer appears in the workspace device picker. The Mac encrypts its credential through Electron's system keychain integration. Disconnect in Mac settings removes the local credential. The Mac connection also slides: each request from the app starts the 30-day period again, so a Mac in regular use keeps its connection. A Mac that stays away from the host for 30 days needs a new pairing code.

The connected Mac is the trusted desktop. It approves every other browser. A host that reports the `browser-approval` capability supports this. If the capability is missing, the Mac settings show that the host cannot approve browsers. Update the host, then reconnect the Mac.

### Connect a phone or other browser

1. Connect Tailscale on the phone and open the HTTPS origin of the host.
2. Choose **Request access**. The page shows a four-digit code and waits for approval.
3. The Mac app shows the request with the same four digits and a short description of the browser. Compare the digits. Choose **Approve** only if they match. Choose **Deny** if they differ or you did not make the request.
4. When you approve, the phone opens the dashboard by itself. If you deny, or the request expires, the page says so and **Request again** starts a new request.

A request expires after a few minutes if nobody answers. Refreshing the page keeps waiting for the same request in that tab. A short loss of connection on the phone does not cancel the request. The page retries until the connection returns. **Cancel** stops waiting on the phone only. The request stays in the Mac list until it expires.

**Use a pairing code instead** on the request page keeps the manual flow. Run `paradev-private-host pair` on the host and enter the code. A code works once and expires in five minutes. Use it when no Mac is available to approve.

### Manage browsers

In the Mac app, open **Settings → Fork Settings → Browser access**. It lists pending requests and the authorized browsers with their last activity. A prompt also appears when a request arrives. **Approve** and **Deny** act on a pending request. **Revoke** removes an approved browser. The browser returns to the request page on its next action and cannot open streams or send requests. A revoked browser needs a new approval.

An approved browser keeps a Secure, HttpOnly cookie. Its session slides. Each time the browser uses the host, the 30-day period starts again. A browser that stays idle for 30 days loses access and asks again. A browser in daily use stays signed in until you revoke it.

On the host, `paradev-private-host devices` lists device IDs, and `paradev-private-host revoke DEVICE_ID` revokes a Mac or browser credential. Use the Mac app for browsers when you can. It shows the description and last activity.

Chats use a separate agent account on the host, as on the Mac. Before the first chat, open a repository on the host and choose **Manage agent accounts** under **Settings → Fork Settings → Private development host** in the Mac app. Choose **Add account** for Claude Code or Codex and run the sign-in command that the dialog shows in a terminal of a workspace on the host. The account appears when the host detects the new login. An account that uses an API key in the agent configuration needs no sign-in.

For an existing Codex subscription profile, choose **Reconnect account** on the Mac. Paradev runs `codex login` on the paired host and opens Chrome on the Mac, falling back to the default browser. Complete sign-in with the same account. This requires SSH access without a prompt using the host's short Tailscale name, permission to run as the service user, and port 1455 free on both machines. Closing the dialog stops the tunnel. If SSH fails, retry or use the manual command.

### Projects, sessions and cleanup

In the Mac app, the projects and sessions that exist only on the private host appear in their own sidebar section, under the host name. The **+** on that section adds a project on the host (open a host folder, clone a repository into a host folder, or create an empty project) or a session without a project. The **+** on a project adds a workspace on the host. **Delete Project…** in the project menu removes the project, its worktrees and their local branches from the host. The dialog can also delete the project folder. The host refuses to delete system and home folders, a folder that holds the host data and a folder that another project uses. When there are changes that are not committed or pushed, the dialog says so before it deletes them. Actions that need the files on the Mac, such as **Reveal in Finder** and **Open in Editor**, do not show in workspaces on the host.

On the Mac, choose **Open project** and select multiple folders, or choose **Project from existing folders**. For a project on the VM, choose **New project → Open folder → Browse folders** in the Mac app or phone browser. Check the folders in order. The first is marked **Main folder**. Use **Make primary** to change it before choosing **Create project**. Paradev initializes Git in the main folder if needed. For a clone or an empty project the newly created folder stays primary. Use **Add folder** to include other folders before creation.

To change an existing project, open its settings on the Mac. On a phone, open **… → Project folders** in a workspace or use the folder button in **Manage projects**. Choose folders on the host. All workspaces in the project see these folders. A Git repository can have its own worktree in each new worktree workspace. Other folders stay shared. Start a new chat for the agent to use newly added folders. Removing a link keeps the files on the host.

### Mobile chat

Open the side menu to search by chat title, project, branch or workspace. Recent chats show the agent, location, drafts and requests for input. Select a chat to open it directly. Select a workspace to return to its last open chat in this tab.

Choose **New workspace** or tap **+** beside a project. Use a new or existing branch in a worktree, enter a pull request number, or open the main checkout. A new branch can start from a base branch you specify. **Session without a project** creates a standalone workspace. **New project** opens a folder, clones a repository or creates an empty project on the host. **Manage** contains the delete actions for projects and workspaces.

A newly created empty workspace opens the chat picker. Choose **New chat** to start another conversation. Pick Claude Code or Codex, an account and a model. Add a first message to send it as the chat opens. **Import a chat started outside Paradev** lists sessions the selected CLI makes available. To switch agents, tap the current agent in the chat header after the turn and queued work finish. Choose the destination account and model. The host converts the saved native conversation into a separate session for the other agent. The original stays in the list.

Type `/` to see commands offered by the agent. Type `@` followed by part of a filename and select a result to insert its path. Results from extra folders use the full host path. During a turn, **Steer** sends a follow-up to the running agent when supported. Tap it to select **Queue** for the next turn. **Review** jumps to a pending question or approval. Tap **…** for the modes and model settings reported by the running agent, context usage, queue resumption, or **Delete chat**. **Review changes** lists working tree, staged and branch changes. Select a repository to see its changes and expand a file to load its patch.

Tap the paperclip in the first message or any reply to select files of any type together. You can also paste files or drop them into the message box. Each message accepts up to ten nonempty files of up to 200 MiB each. A file over 8 MiB goes to the host in pieces and the status line shows the percentage. If a file exceeds a limit the other valid files stay selected. Tap a thumbnail to inspect it or the × to remove it. The browser converts HEIC/HEIF photos to JPEG (up to 2560 pixels on the long side) when possible. Otherwise it sends the original file. The agent receives files it cannot display inline by path. Uploads run one at a time. If one fails, send again to retry the remaining files. A file sent in pieces continues from the first piece that is missing. The host removes the pieces of an abandoned upload after 24 hours, when the next one starts. Text and attachments stay in memory per chat while the tab is open. Reloading the page clears drafts.

The status line shows the connection, upload, agent activity, pending approvals and elapsed time. **Stop** targets the current turn. Scroll up to pause automatic scrolling and tap the down arrow to return. Expanding a tool shows its output. Replies show headings, bold, links, code and tables as the agent writes. Tap a photo in a sent message to reopen it while the host still has the attachment. Raw HTML and remote image links remain text. The Git panel marks added and removed lines.

When a chat stops, a notice above the message box says why. At a usage limit, **Switch account** continues the chat on another login of the host, and new chats of that agent use the same login. **Resume at reset** continues the chat when the limit ends. If the agent crashed or lost the conversation, **Continue** opens the conversation again and sends the message that got no answer. If the agent is signed out, the notice shows the sign-in command for a terminal of the host. The notices follow the official phone app. `fork-recovery.test.ts` compares the two, so it fails when an upstream change needs a change here.

When the connection returns, the client requests journal events after the last cursor. Text fragments sent while disconnected are transient. The next complete message reconciles the text. A reset reloads history. Add the page to the Home Screen for a standalone window. Tailscale and pairing still apply. The client does not install an offline cache or send push notifications.

Run `node scripts/fork/private-host/smoke-mobile.mjs` with local Chrome and workspace dependencies to exercise the mobile layout with synthetic data. An optional output directory receives screenshots. Set `MOBILE_ENGINE=webkit` for Playwright WebKit and `MOBILE_COMPACT=1` for a 320 × 640 light viewport.

## Update and recover

**Settings → Fork Settings → Private development host** shows the installed Paradev++ release and the Claude Code and Codex versions on the host. It names a newer release or agent version when one is available. The release comes from `share/release-tag` in the package, so a host installed before this file existed shows no release. The app does not update the host. Follow the steps below for Paradev++ and update the agent CLIs under the service account.

Wait for active turns and terminal jobs to finish. Stop the user service, then back up `~/.paradev-private` including SQLite sidecar files. Back up the repositories, worktrees, attachments and native agent profiles separately. Keep the backup private because it contains device and agent data. Record the current installation target with `readlink "$root/current"`.

Verify the new release checksum and extract it under its own tag. Change the symlink atomically with `ln -s "$root/$release_tag" "$root/current.next" && mv -Tf "$root/current.next" "$root/current"`. Install the matching service unit and reload systemd if the unit changed. Start the service and open an existing workspace and chat from a paired device. To roll back a migrated database, stop the service, preserve the failed state separately, restore the matching pre-upgrade backup and point the symlink back to the previous tag before starting the service.

## Build and test

On an ARM64 Docker builder, from a clean checkout, build with `git archive HEAD | docker buildx build --platform linux/arm64 -f scripts/fork/private-host/Dockerfile --output type=local,dest=out -`. The release workflow builds on Ubuntu 24.04 ARM64 and exercises the packaged binaries with an isolated home, a Git repository and a synthetic native Claude transcript. The development user's provider logins and device access are configured at installation.
