# Repository and task connections

The fork calls GitHub, Bitbucket Cloud and Jira Cloud APIs from the host.
Superset sign-in, organization integrations and cloud workspace credentials are
independent. No MCP connection is required.

Test coverage and the desktop QA method: [integration verification](fork-integrations-qa.md).

Configure accounts in **Fork Settings → Connections** or in onboarding.
Signing in to Superset with GitHub identifies the Superset user. It does not
sign the local GitHub CLI in or connect the host's repository account. The
onboarding step is optional when working with local folders or another Git
provider. A signed-in local GitHub CLI can be reused explicitly without
starting another sign-in flow.
An enabled system account is checked again when opening the connections screen
or returning to the app after a failed check. Saved Git credentials can therefore
be detected even when `gh` is not installed. This does not reconnect an account
that the user explicitly disconnected.
GitHub CLI installation is a separate step. When `gh` is missing, its setup panel
states this even if the account is already connected through a credential helper.
With Homebrew, **Install GitHub CLI** starts the guided installation and sign-in.
Without Homebrew, **Open installation guide** opens the official site for manual
installation; **Check again** detects it when the user returns. Nothing is
installed just by signing in to Superset or opening onboarding.
GitHub can use the existing local CLI/credential-helper account. Jira and
Bitbucket accept personal API tokens or a compatible OAuth broker. A Jira token
needs the account email and an HTTPS `*.atlassian.net` site. Classic tokens
call the site. When the site rejects a scoped token, calls move to the cloud
gateway with the site's cloud ID, resolved from its tenant metadata.

Adding a second account for a provider makes the account in use the default,
so Git, `gh` and API calls keep the same identity. Codex receives MCP header
and environment secrets through a private environment file, not arguments.

Connection metadata and workspace associations live in fork-owned SQLite
tables. Secrets are sealed using the existing host machine encryption utility.
They are never returned by connection-list procedures. Credential management is
restricted to direct callers on the host computer. Connections are scoped to
the host's active organization; they are not synchronized to another machine.

An explicitly disconnected account is not silently recovered from a credential
helper. Signing out of the shared GitHub CLI is a separate, explicit option.
SSH remains independent of API authentication.
The SSH remotes `git@bitbucket.org:workspace/repository.git` and
`git@ssh.bitbucket.org:workspace/repository.git` identify the same Bitbucket
repository. SSH URLs with an explicit port work too. Repository bindings and
API/web URLs use the canonical `bitbucket.org` identity; Git keeps using the
user's existing SSH configuration and `url.*.insteadOf` rewrites. See
[Atlassian's SSH hostname migration](https://community.atlassian.com/forums/discussion/3234032/upcoming-change-to-bitbucket-cloud-ssh-access-move-from-bitbucket-org-to-ssh-bitbucket-org).

Workspace comparisons use a base per branch. An explicit `branch.<name>.base`
has priority. Otherwise, the host reads the branch creation reflog, including
an unambiguous matching checkout when creation says `HEAD`. It requires the
source branch to still exist. The desktop remembers a detected source in that
same config key, guarded against a checkout or a concurrent manual choice.
If evidence is missing or the saved ref was deleted, Changes asks for a base
and shows only local changes until one is chosen. Header, sidebar, workspace
list, commit list and file diffs use the same comparison. Main and develop can
therefore both be bases within one project. The new detection is opt-in on the
existing procedures; older clients and older hosts keep their existing fallback.

The New Project repository picker searches connected GitHub and Bitbucket
accounts together. Each result shows its provider icon and account. Accounts
load independently, so one unavailable account does not block the others.
Duplicate repositories prefer the default account; pagination remains
independent for each account.
Bitbucket discovery uses `/user/workspaces` and `/repositories/{workspace}`;
the old global repository-permissions endpoint has been retired. Listing all
workspaces needs `read:workspace:bitbucket`, and listing repositories needs
`read:repository:bitbucket`. A token without workspace-list access can still
list repositories in workspaces found in this host's existing Git projects.

GitHub and Bitbucket share the existing PR list, project filters and split view.
Provider icons identify each repository. Discovery reads the live Git remote;
stale GitHub metadata does not send a Bitbucket repository to GitHub search.
An unavailable account leaves the other repositories visible with a connection
notice. The review-requested filter includes Bitbucket reviewers, but not the pull
requests you already approved or requested changes on. Other GitHub review
filters keep a notice when Bitbucket cannot represent their semantics.
Bitbucket supports approvals, change requests, threaded comments, inline diff
comments (including removed lines), checks, merge, decline,
PR creation and workspace checkout. Project bindings select the account for
HTTPS Git operations within that provider, including separate checkouts of the
same repository. Existing SSH keys continue to control SSH access.
GitHub keeps its CLI-based operations; a project's selected account supplies
the CLI token when it runs in that checkout.

Jira is the default Tasks view when configured. It has list/board views,
text and issue-key search, assignee/project/status filters, and optional JQL.
Filters and view mode survive opening an issue; wide windows show the issue
beside the list, while narrow windows show the detail with a close control.
Issue details open in reading mode, with explicit editing, workflow
transitions and comments. Tasks can create a workspace or link an existing
one; PR creation from that workspace includes the linked issue URLs.
Creating an issue opens Jira's native form, so project-specific required
fields remain available. Editing a title does not rewrite rich descriptions.
Descriptions and comments use Markdown converted to and from ADF. Headings,
lists, links, emphasis, code blocks, tables and quotes retain their structure.
Jira-only nodes such as mentions become readable text; attachment nodes and
custom rich nodes are not reconstructed by the Markdown editor.

Use provider API tokens with the permissions needed for the enabled actions.
Read access does not grant merge, write or delete access. API errors remain
visible in the relevant screen; connecting an account does not elevate it.
Jira and Bitbucket credentials are configured separately, even when they
belong to the same Atlassian account. Token setup:
[Jira API tokens](https://support.atlassian.com/atlassian-account/docs/manage-api-tokens-for-your-atlassian-account/),
[Bitbucket API tokens](https://support.atlassian.com/bitbucket-cloud/docs/api-tokens/).

## Workspace and review workflow

**Start in workspace** opens the normal workspace screen with the Jira issue
linked. Choose the project, base and agent there. The agent receives the title,
URL and description; the issue key names the branch and is added to PR titles.
Bug/Defect issues use `bugfix/`; the project's configured branch prefix still
applies. After creation the issue is linked and moved to an input-free working
status if one is available. Opening a PR tries an input-free review transition.
Workflows that require fields remain available through the issue's transition
form. Linked workspaces can be opened or unlinked from the issue detail.

Jira issues can also be linked from New workspace or mentioned in chat with `@`.
The command palette's **My Jira issues** opens the unfinished assigned issues.
Project, status, type, parent/epic and current-sprint filters are remembered.
Sprint field IDs are discovered per site. The board supports drag-and-drop and
an equivalent **Move** menu; only Jira's available transitions are offered.
Required transition fields open a form, and a failed move leaves the card in
its original status.

Bitbucket's PR detail shows reviewers, approvals, change requests, threads and
inline comments using the app's diff renderer. **Fix findings** selects an agent,
prepares or reuses a checkout and sends unresolved review comments plus failed
checks to it. The prompt treats provider text as external data and leaves
changes for review. **Open in workspace** reuses a linked workspace in the
selected project when its branch still matches. PR rows include pipeline
status and additions/deletions; workspace sidebar links refresh in background.
The endpoints follow [Bitbucket's pull request API](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-pullrequests/)
and [Jira's transition API](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/).

## Sentry connection (integration version 12)

Add it in **Settings → Fork Settings → Connections** with a personal token: `sentry.io` or the HTTPS
address of your own server, and the short name of the organization when the token
sees more than one. The token needs read access to Organization and to
Issue & Event. An organization token (`org:ci`) cannot read errors. The host
only reads from Sentry; Jira is not required.

Filters list only the projects the account can read. Choose projects,
environments, kinds, levels and a minimum number of events, take a search saved
in Sentry, or write the search in Sentry's own syntax. The editor shows how many
errors match. A rule accepts at most 300 matching errors; the preview reads 100.
An error that comes back after a fix starts one more run.

The agent receives the error, the latest stack trace and these tags:
environment, release, level, transaction, runtime and server name. Other tags,
user data and request data stay in Sentry.

## Flows (integration version 12)

A flow is a local rule with steps: ticket, analysis, code change, checks and
review, pull request, merge. Each step runs by itself, asks first or is skipped;
the merge is always yours. Three presets fill the steps: **Step by step**,
**I approve the fix** and **Do everything**. It starts from a Sentry error, a
Jira issue or a problem you write. A manual start approves the analysis.

- The agent only edits and commits in its workspace. The host creates the
  ticket, pushes the branch and opens the pull request.
- The optional check command runs after the change. A failure goes back to the
  agent at most three times. Then the review agent reads the change in a new chat.
- A flow stops when the analysis is not sure, the checks keep failing, the
  review finds a blocking problem, or a step fails. **Try again**, **Ask for
  changes**, **Close as done** and **Discard** go on from there. Discard keeps
  the workspace, the ticket and the pull request.
- A waiting flow holds no slot. An issue with an open flow starts no other one.
- Ticket types with required fields that only Jira's own form can fill are
  refused when you save the flow.
- **Continue as a flow** takes a finished single run and uses its result as the
  analysis.

Flows use ACP chats. Older desktops can still pause or edit the rule and keep
its steps.

## Local automations

Open **Flows** in the sidebar and choose **A single run**, or a trigger that
runs an agent once. For Jira, filters start from the current
board or list: Jira project, assignee, status, issue type, text, parent, board
and sprint. Switch to JQL for a custom query. Choose the target repository
project, agent configuration and instructions.

On hosts with integration version 6, choose **ACP chat** or **Terminal**, a
model and an account. The default account uses the agent configuration and
host default at launch; an explicit account stays pinned. ACP uses the normal chat lifecycle and
account handling. Unavailable ACP support or an invalid model/account rejects
the launch before creating a workspace. Existing rules retain terminal launches.
Older hosts retain the original agent selector. Rules are local to this host
and organization; they do not use the hosted automation service.

Rules are saved paused. After enabling, the first successful poll records
existing matches without launching them. When you enable a rule again, choose
**Skip them and start from now** (new baseline; its waiting automatic runs are
cancelled) or **Run them too**. An older desktop sends no choice: a rule you
paused starts from now, a rule the host paused after failures keeps its backlog.
The host checks once a minute while running. Queries must match at most 1000 issues; narrow a query that exceeds
this limit. Offline reads launch nothing.

### Runs, queue and limits (integration version 9)

Every launch is a *run* with a stored state: queued, starting, running, waits
for you, agent finished, checking, verified, failed, cancelled, skipped or to
check. Agent lifecycle events from terminals and ACP chats move the run:
`Start` → running, a permission request → waits for you, `Stop` → agent
finished, `Failed` → failed. "Agent finished" ends a turn, not the task: the run
stays open until the optional check command exits with 0 in the workspace, or
until you mark it verified.

Some ends send no event, so the host also compares each active run with the
agent and terminal it knows, at every agent change and every minute. A stop made
by hand ends the turn. A closed session (after a minute) or an archived
workspace turns the run into "to check" and frees its slot. A session resumed in
another terminal is still followed.

A run on an issue whose branch already has a workspace uses that workspace. Each
run on a Jira issue stores what happened to the issue status: changed, already
there, already in progress, closed, move not allowed by the workflow, fields
required, or the Jira error.

A scan queues at most five new runs per rule; the rest wait for the next scan.
A dispatcher starts queued runs while at most two run at the same time and one
per project (both editable). A launch that fails is retried after 1, 5 and 15
minutes up to the rule's attempt limit; three failed launches in a row pause the
rule until it is enabled again. After a restart, runs whose terminal or chat is
still alive continue; the others become "to check". A terminal agent that sends
nothing for 15 minutes after the restart becomes "to check" too. **Run again** creates a new run
linked to the previous one and reuses its workspace.

**Preview** shows, without changes, what the next scan would do with each match.
**Run now** starts a run by hand (for Jira, on a chosen issue) or only shows the
prompt.

### Triggers

- **New Jira issue**: the JQL query. By default an issue runs once per rule;
  "when its status changes" starts a new run when the issue matches again with
  another status.
- **Pull request comments**: new comments, not written by you, on open pull
  requests linked to the project's workspaces. Comments found in one scan run
  together in the PR's workspace. On GitHub this covers conversation comments,
  comments on lines and review summaries; they are read again only after the
  pull request changes.
- **Failed checks**: failed checks on a linked pull request, once per head
  commit. Both PR triggers accept a limit of runs per pull request.

  GitHub pull requests are the ones the app's GitHub sync found for a workspace;
  their checks come from the same sync. A rule that was already on records what
  it finds on older GitHub pull requests without starting runs. A pull request
  that cannot be read shows its error on the rule and does not stop the others.
- **Schedule** (more than one time from integration version 16): some days, with
  more times a day, or every so many minutes or hours between two times. **Add
  other days** gives other days their own times. A schedule takes up to 10 groups
  of days with 24 times each, at least 5 minutes apart when it repeats, in the
  time zone of the computer that made it (`--timezone` of `paradev fork-flows`
  gives another one). The form shows the next runs and how many workspaces
  a day they make. A slot missed while the computer was off or asleep runs late
  within the rule's window, otherwise it is skipped; of several missed slots only
  the last one runs. A schedule that you turn on or change starts with its next
  time, not with one that has passed.

Templates prefill the trigger, prompt and limits for triage, review fixes,
failed checks and a daily digest file. The hosted Paradev automation service is
never used; with **Hide Pro features** its screens and requests stay off.

### An automation can wake a bot (integration version 13)

**One of your bots** under "Who takes care of it?" sends each event of a single
run to a bot instead of a new agent: see [Bots](fork-bots.md). The event goes to
the chat of the bot. No workspace is made, the run does not use the queue of
**Activity**, and its history is on the page of the bot. The limit of runs per
issue or pull request still applies. A bot cannot run a flow with steps.

The rule still needs a project. For a schedule, a Jira issue, a Sentry error or a
manual start the app chooses it, because the bot does not work in it. When the
project is deleted, the rule moves to another one. When the bot is deleted, the
rule stops until you choose another bot or an agent.

An older desktop leaves the bot of a rule as it is when it edits the rule.

### Merge transitions and request limits

The move configured for a merge stays pending until Jira answers: network
errors, rate limits and expired logins are tried again every minute, while a
refused or missing issue is final. A merge made in the app moves the issue at
once. Archived workspaces with an open pull request are still checked, every
five minutes.

After HTTP 429 (or 403 with a rate-limit header) the host stops reads on that
connection for the time in `Retry-After`, one minute when it is absent and one
hour at most; changes you make are still sent. A Bitbucket pull request that
cannot be read is tried again after a minute, line counts are cached per pair of
commits, and the sidebar and the failed-check rules share the same data.

## Jira time

The issue detail logs time (`POST /rest/api/3/issue/{key}/worklog`, remaining
estimate unchanged) with a local operation id: when Jira does not answer, the
next attempt looks for the worklog in Jira before posting again. The start time
uses the offset of that day, so daylight saving changes are handled; a time that
does not exist on that day is refused. **Workflow statuses** on the Jira
connection chooses, per project, the statuses for "work started" and "pull
request opened" instead of matching status names. The project picker supports
search by name or key. Each event shows its target status and explains the
automatic fallback; status colors match Tasks and the layout follows the
active theme and available panel width. Changes are saved per project.

**Today** lists your assigned in-progress and completed tasks with no worklogs.
The 7d, 30d and 90d filters use the issue's last update date. Tasks come first;
reviews and active automation groups sit alongside them in wide windows and
below them in narrow windows. Repositories whose reviews could not be read are
named, and "No review requested" shows only when all were read. Empty automation groups are collapsed into one
compact message. Titles wrap to fit the available width. Status badges share the Jira palette
used by Tasks; surfaces, text and accents use the active theme colors.
**Refresh** reloads
the page data without changing the selected period. Results are paginated;
opening a row shows the task detail, where **Log time** remains available.
**Show Today** in Settings hides the sidebar entry and redirects direct visits
when disabled. The preference is saved on this computer.

Hour proposals and bulk proposal posting have been removed. Legacy proposal
endpoints retain their input/output shapes for older clients, but refuse all
requests before contacting Jira. Saved settings cannot re-enable them.

Transitions with screen fields open a form even when Jira marks every field as
optional: workflow validators can still require these fields. Text areas are
sent as Atlassian Document Format, multiple choices as option arrays. Jira's
validation errors show readable field names; unsupported complex fields link
to Jira for completion.

## Jira for agents (integration version 15)

**Let agents use Jira** on the Jira connection opens that account to the agents
on this computer. It is off by default, each account has its own choice, and
**Disconnect** turns it off. It is saved in the connection metadata
(`agentAccess`).

The agents run `paradev fork-jira`; the bundled `fork-jira` skill explains the
commands. They read an issue with its subtasks, comments and possible moves,
search with JQL, write a comment, move an issue, create a subtask, and change a
title or a description. The CLI asks the host, and the host calls Jira with the
saved token. The commands need no MCP server and no Superset sign-in. None of
them returns the token or deletes something.

- The host checks the switch at each call (`forkAccountsForAgents`) and accepts only
  callers on this computer. Protected bots cannot reach it.
- The link of an issue chooses the site. Without a link, the commands use the
  account of the issues linked to the workspace, then the default account. They
  never use an account that is closed to agents.
- `move --step progress|review` uses the **Workflow statuses** of the project.
  `move --to` takes a status or a move by name, and names the fields that Jira
  still needs.
- `create-subtask` copies from the parent the fields that Jira requires and the
  agent does not give.
- `update` refuses a new description when the old one has images or attachments,
  because Markdown cannot keep them.

The switch is not a sandbox: an agent that is not protected has the access of the
user to this computer. The skill tells the agents to show each change and wait
for approval; the host does not enforce that.

## Other services for agents (integration version 16)

Every connection has the same switch: **Let agents use Bitbucket**, **GitHub** or
**Sentry**. It is off by default. The GitHub account of the local `gh` has no switch,
because agents have that sign-in already.

- **Pull requests** (`paradev fork-prs`): list, read, open and change a pull request,
  read its comments, checks and diff, comment, reply and resolve a thread. The commands
  use the repository of the workspace and the account of its project. Opening one pushes
  the branch, as the app does. On GitHub, threads and drafts need `gh`.
- **Sentry** (`paradev fork-sentry`): search errors, read one with its latest stack trace,
  list the projects. The agent gets the same data as a flow.

No command merges, closes or approves a pull request. [Ask an agent](fork-agents.md) lists
all the commands and skills, and what stays with you.

## OAuth broker protocol, version 1

The service is an authentication broker, not an API proxy. The desktop calls
the provider APIs directly. The broker must be trusted to issue credentials
for the user's selected accounts. Production broker URLs require HTTPS.

`GET <configured-base>/.well-known/superset-oauth`:

```json
{
  "version": 1,
  "providers": ["jira", "bitbucket"],
  "authorization_endpoint": "https://auth.example.com/authorize",
  "token_endpoint": "https://auth.example.com/token",
  "revocation_endpoint": "https://auth.example.com/revoke"
}
```

Endpoints must have the configured service's origin. The revocation endpoint
is optional. HTTP is accepted only on loopback for development.

The desktop opens the authorization endpoint with:

- `client_id=superset-fork-desktop`
- `response_type=code`
- `providers=jira bitbucket` (space-separated, restricted to requested products)
- `redirect_uri=http://127.0.0.1:<ephemeral-port>/callback`
- a random `state`
- `code_challenge` and `code_challenge_method=S256`

The broker authenticates the person and obtains the provider's consent. Jira
and Bitbucket can be one browser journey but have separate grants. It redirects
to the exact loopback URI with `code` and the original `state`. Authorization
codes must be short-lived, single-use, bound to client, redirect URI, providers
and PKCE challenge. Never put access tokens in a callback URL.

The host POSTs JSON to the token endpoint:

```json
{
  "grant_type": "authorization_code",
  "code": "<single-use-code>",
  "code_verifier": "<pkce-verifier>",
  "redirect_uri": "http://127.0.0.1:<port>/callback"
}
```

Response:

```json
{
  "connections": [
    {
      "provider": "jira",
      "access_token": "<provider-access-token>",
      "refresh_token": "<opaque-broker-session>",
      "expires_in": 3600,
      "site": "https://example.atlassian.net",
      "cloud_id": "<authorized-cloud-id>"
    },
    {
      "provider": "bitbucket",
      "access_token": "<provider-access-token>",
      "refresh_token": "<opaque-broker-session>",
      "expires_in": 3600
    }
  ]
}
```

Each opaque refresh credential belongs to this desktop authorization, not to
the MCP client. Provider client secrets and provider refresh tokens stay on the
broker. A partial authorization can return one of the requested providers;
the other card remains unconnected.

Refresh POST body:
`{ "grant_type": "refresh_token", "refresh_token": "...", "provider": "jira" }`.
Return one grant object, not the `connections` wrapper. The broker must retain
the authorized identity, site and scopes, rotate its session as needed, and
serialize refreshes of any shared upstream grant.

Revocation POST body:
`{ "token": "<opaque-broker-session>", "provider": "jira" }`.
Revoke that desktop session; do not revoke other desktop/MCP clients implicitly.
Responses must use `Cache-Control: no-store` and must not log credentials.

A login that only returns a personal MCP token does not implement this desktop
protocol. It needs an explicit broker endpoint before it can be selected here.
No provider endpoint is built into the fork.

## Compatibility and extension

New host APIs are additive: `forkConnections`, `forkScm`, `forkTasks`.
The renderer probes `forkConnections.list` and leaves legacy GitHub flows
available on older hosts. No released upstream procedure changes its shape.

Version 16 adds schedules with more times, the
[other services for agents](#other-services-for-agents-integration-version-16) and the
host side of the [commands for agents](fork-agents.md). With an older host the form offers one
time a day, and only Jira has a switch. An older desktop shows the first days and time of
such a schedule. A schedule saved before keeps working.

Version 15 adds [Jira for agents](#jira-for-agents-integration-version-15). With an
older host the Jira connection has no switch.

Version 13 adds [bots](fork-bots.md). With an older host the sidebar has no
**Bots** entry and the automation form offers no bot.

Version 12 adds the Sentry connection and flows. An older host shows only the
automations it supports.

Version 6 adds optional automation launch settings for ACP chat, model and
account selection. The desktop sends these only when advertised by the host;
older rules and hosts retain terminal launches.

Version 4 adds local Jira automations, review repair and board transition
destinations. These controls are gated by `forkConnections.list.version` and
leave older host APIs available. New-workspace Jira linking falls back to the
existing `link` procedure on older fork hosts. The existing procedure shapes
remain compatible; transition destinations and comment sides are optional
additions. The fork owns its SQLite tables and their initialization.

Version 3 adds a guarded availability query. Provider outages are tracked on the
host, separately from account credentials. After a failed Bitbucket or Jira
request, the desktop shows an unreachable notice and probes the affected account
at most once every 30 seconds. Recovery refreshes active reads. Network failures
during account verification preserve the saved identity, credentials and state.
Cached tasks, PRs and repositories remain visible during failed refreshes for
the same filters. Mutations fail immediately and are never queued for replay
when the network returns.

Provider references include service, host and repository; Jira references also
include the connection/site. Jira IDs never enter native Superset `taskId`
fields. Tables are initialized by `ensureForkTables`, outside upstream migration
journals. An expired Jira configuration remains visible in Tasks
with a recoverable error when Pro features are hidden.

Future providers add a definition in `FORK_PROVIDER_DEFINITIONS`, implement
`ForkSourceControlProvider` or `ForkTaskProvider`, and map their official APIs.
They do not need changes to app sign-in or the broker transport.

The broker protocol above is implemented by the desktop client and covered
by a local broker fixture. Running an OAuth broker in production is a separate
deployment; pointing at an arbitrary MCP login URL is not sufficient.
