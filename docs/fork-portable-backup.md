# Portable backup

Settings → Fork Settings → Storage → **Portable backup** transfers the local Paradev++
environment between Macs. Install the same or a newer Paradev++ release on the
destination first. Windows/Linux transfers are not supported by this version.

## Create a backup

1. Select **Create backup**. All projects and agent profiles are selected by
   default. Clear items you want to leave behind. Choose **Preview** to review
   the folders, uncompressed size and missing paths. A large selection can take
   several minutes to scan.
2. Enter and confirm a password of at least 12 characters. There is no password
   recovery. The archive includes credentials, private keys and `.env` files.
3. Pause other tools that write these folders, confirm the preview and choose
   an output file outside the captured folders. An existing archive is never
   overwritten.
4. Paradev++ stops its agents, host services and terminal processes completely.
   A separate window rescans the data and creates an encrypted
   `.paradev-backup` archive. Closing that window cancels the operation.
5. Paradev++ reopens when the operation finishes. Copy the archive to the other
   Mac through your preferred transfer method.

The backup includes the app data home, Electron profile, SQLite databases, local
chats, attachments, layouts, agent profiles and histories, SSH/Git/shell
configuration, project repositories and extra folder worktrees. Discovery reads
legacy and current host databases, saved account selections and external
symbolic links. Ignored and untracked files, dependencies, Git objects, staged
changes and uncommitted work are included. Missing paths are reported, never
silently presented as backed up. Runtime sockets, PID files and process manifests
are excluded. The helper first takes an instant copy-on-write clone of each
folder on the same volume, so agents that keep writing (for example the Codex
app) do not stop the backup; the archive holds the state at that moment. SQLite
databases in app and agent folders are copied through SQLite to stay consistent.
If SQLite cannot copy one, the backup keeps the raw file and the final dialog is
a warning that lists it. Check that database after a restore.
Folders on another volume are read directly, and a file that changes there
while it is copied causes the operation to fail.

An excluded project leaves out its registered checkouts, extra folders, workspaces
and local Paradev++ chat records. Paths shared with a selected project stay in the
backup. An excluded agent profile leaves out its own files and supported Keychain
entries. Selected profiles keep access to the native history they share with each
other. App settings, common Git and SSH configuration, and standalone sessions are
included even when all projects and profiles are cleared.

Supported provider directories include Claude, Codex, Cursor, Grok, Gemini,
OpenCode, Copilot, Amp, Pi, Factory, Aider and Continue, plus custom Claude/Codex
profiles recorded in the app. Mac Keychain access may request approval. A denial
fails the backup rather than silently dropping available credentials.

## Restore

1. Open **Restore backup**, select the archive and enter its password.
2. Review the authenticated manifest. App data and the desktop profile use the
   destination installation's locations. Agent configuration defaults to the
   new user's home. Archived paths under `~/.superset` default to the same
   subfolders under `~/.paradev` on the new Mac. If that overlaps another
   destination, the preview uses a separate path. Other repositories and external
   folders default to `~/ParadevRestored`. Set each repository and worktree
   destination to its desired absolute path on the new Mac. Choose a new folder
   to keep the current checkout in place. Restoring into an existing checkout
   moves it aside and replaces it with the archived checkout. A destination can
   start with `~/` or `$HOME/`. If a destination is refused, the error shows it.
   Links into installed software (`/Applications`, `/Library`, `/opt`, `/usr`,
   `/nix`) keep pointing there, so install those apps on the new Mac. New
   backups do not copy those files. Older backups still contain them, and the
   restore reads and discards them.
3. Confirm the destinations and close the app to restore. The helper checks
   free space per volume, stages the data beside each destination and verifies
   every file and the archive authentication tag before replacing anything.
4. Existing folders are renamed to sibling
   `<folder>.before-paradev-restore-<id>` safety copies. The completion dialog
   lists these paths. Existing Keychain values also have an encrypted safety
   copy beside the restore journal, bound to the destination Mac.

Restore remaps app/provider metadata, SQLite path fields, renderer storage,
account registry filenames, Git worktree pointers and symbolic links. References
to the old `~/.superset` home follow the new `~/.paradev` home and the reviewed
destination paths. Claude project folders and Cursor conversation folders take
the name of the new working path, and the old name becomes a link. Chat and
workspace IDs stay intact. Repository source files are not rewritten. Machine-encrypted app authentication and integration
tokens are resealed for the destination Mac, which retains its own host identity.

Live processes cannot move between computers. Conversation files and settings
are preserved, and agents can be resumed after installing the required tools.
Provider sessions can expire or require another sign-in. Native dependencies
may need reinstalling when moving between Intel and Apple Silicon. The backup
does not install system applications, copy the entire OS Keychain, or preserve
filesystem ACLs and extended attributes.

Restores made before version 2.2.0 linked the new folder name to the old one.
Claude deletes a folder when all its conversations are older than
`cleanupPeriodDays` (30 days by default), and then it cannot save or compact a
chat through that link. The host removes such broken links at start and every
minute while links are left, and Claude makes the folder again. Links that still
work are not changed.

## Recovery and format

`~/Library/Application Support/Paradev++-portable-restore.json` records the
restore transaction outside the folders being replaced. A process lock prevents
this app version from reopening during an operation. Startup recovers an
interrupted restore before loading any normal app database. A failed rollback
keeps the journal and prevents startup until recovery succeeds; never delete it
to bypass recovery. Successfully committed safety copies stay on disk until the
owner removes them.

The versioned archive uses scrypt and AES-256-GCM, with an independently
authenticated encrypted manifest and a compressed, authenticated streaming
payload. File records also carry SHA-256 checksums. Relative paths are validated,
file creation is exclusive and symbolic links are created only after extraction,
so archive entries cannot write through a link outside staging. Passwords and
Keychain data are passed to helpers through pipes, not command arguments or
plaintext job files.

The main entry wrapper selects the offline helper before normal app imports.
Normal startup starts immediately, before Electron becomes ready. A pending
recovery runs in a temporary profile and relaunches a fresh process after rollback;
it never imports normal startup after asynchronous recovery. Main chunks stay beside `index.js` so existing worker/preload paths that use
`__dirname` continue to resolve after splitting normal startup into a chunk.
The renderer consumes an existing-storage seed once, before its stores load;
the seed is removed after successful application. No new persistent localStorage
collection is introduced.
