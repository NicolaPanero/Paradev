# Bots

A bot is an agent with a name, a face, a role and a memory. It works on this
computer, with the agents, accounts, models and chats of Paradev++. Events wake
it up, it handles them in its own chat, and it stops until the next event.

Open **Bots** in the sidebar and choose **New bot**. A bot needs a name, a role
in your words and an agent. Under **Projects** you choose where it can start
work, and under **Customize** the agent for that work and its limits.

You can also [ask an agent](fork-agents.md) in any chat, for example "create a bot that
looks at each new Sentry error". It uses `paradev fork-bots`, and asks you before it gives
a bot Full access. An agent cannot approve the work that a bot proposes.

## What a bot needs

- Paradev++ must be open and the computer awake. On macOS, **Keep the Mac Awake**
  in the menu bar icon helps. After a restart a bot goes on from where it was.
- The agent must have a chat in Paradev++ (ACP). Terminal agents cannot be bots.
- Protected profiles require macOS, the official client of Claude, Codex, Cursor or
  Grok, and one of the accounts below. The same is true for the agent that does the
  delegated work. If isolation is unavailable, the launch fails.
- An automation needs a project, also when a bot handles it. On a computer
  without projects you can only write to your bots.

### Accounts for protected bots

A protected bot uses the accounts of your normal chats. Choose the agent and the
account in the settings of the bot, as for a new chat.

| Agent | Accounts that work | What to do |
|---|---|---|
| Codex | The ChatGPT account that you choose, or else `CODEX_API_KEY` or `OPENAI_API_KEY` | Nothing |
| Claude | The account that you choose, or `ANTHROPIC_API_KEY` | Authorize each account once, see below |
| Cursor | `CURSOR_API_KEY`, or else the sign-in of `cursor-agent login` | Nothing |
| Grok | A model with a key of its own in `config.toml`, `XAI_API_KEY`, or else the sign-in of `grok login` | Nothing |

An API key comes from your shell environment or from the settings of the agent.
Cloud accounts and custom proxies do not work.

A chat keeps the account that it started with, also after a restart. You can
change the account in the chat, and the conversation stays. A protected bot
never changes account by itself.

The bot uses the official client with your own account, on your computer. You
remain responsible for the terms of the provider:
[Claude Code](https://code.claude.com/docs/en/legal-and-compliance),
[Codex](https://learn.chatgpt.com/docs/app-server),
[Cursor](https://cursor.com/acceptable-use-policy) and
[Grok](https://docs.x.ai/build/cli/headless-scripting). The policy of Cursor does
not allow access "through automated or non-human means, whether through a bot,
script, or otherwise". Read it before you connect a bot with Cursor to an
automation.

### Authorize a Claude account

Only the client of Anthropic can use a browser sign-in of Claude. So the
protected bots need your authorization for each Claude account, once. Choose your
usual account. If it needs the authorization, a notice shows it below the choice.
Press **Authorize** and sign in to the same account in the browser. Claude Code
runs `claude setup-token` and makes a token that is valid for one year.

- From then on you only choose the account. All protected bots can use it.
- The token stays on this computer, in a file that only your user can read. Your
  other sign-ins stay the same.
- **Authorize again** replaces the token. **Remove authorization** deletes it from
  this computer.
- An account that you added to Paradev++ with a token needs no authorization.
- An account with API billing does not work. Choose another one, or set
  `ANTHROPIC_API_KEY` for the agent.

When the token ends, the bot says so and tries again after 1, 5 and 15 minutes.
Authorize the account again, and the bot goes on at once in the same chat. If it
paused itself, press **Resume** too.

## Choose access

| Profile | What it can do |
|---|---|
| Read only | Read assigned projects and report findings. No delegation or memory updates by the bot. |
| Developer (default) | Read assigned projects, update memory and propose work. You review the project, title and instructions before each workspace starts. |
| Autonomous | Start workers on eligible projects without asking. |
| Full access | Use the regular agent with your computer permissions. This can change files and external services without asking. |

Developer and Autonomous let you mark individual projects as read only. The
protected bot reads the assigned project folders. Each worker can edit its own
separate worktree. Approval covers one workspace and its instructions. It does
not review individual edits or commands, so
[review the work](#review-the-work-of-a-protected-worker) before you use it.

Both the desktop editor and the local API require confirmation for Full access. In this
profile, the list of projects controls the delegation feature only. The agent
can access other resources through its own tools.

## What wakes it up

- **You**, from the page of the bot or in its chat.
- **An automation**. In **Flows**, choose **New flow**, where it starts, and then
  **One of your bots** under "Who takes care of it?". Jira issues, Sentry errors,
  comments on pull requests, failed checks, a schedule or a manual start can wake
  a bot. The event goes to its chat, so no workspace is made.
- **Your answer** to a question of the bot.
- **The end of work** that the bot gave to another agent.

Events that arrive while the bot works wait for the end of its turn. One message
brings at most 10 events, yours first.

## Chat, folder and memory

Each bot has a folder of its own, a session without a project:

| File | What it is |
|---|---|
| `AGENTS.md` | Who the bot is and how it works. Paradev++ writes the part between the marks from the settings; your text below the end mark stays. |
| `CLAUDE.md` | Points Claude Code to `AGENTS.md`. It is made once. |
| `MEMORY.md` | What the bot remembers from one chat to the next. You can edit it on the bot page. A read-only bot cannot update it. |

**Open chat** opens the conversation as any other chat: you can write, stop a
turn, or change the model, the account or the agent. The permissions of a
protected bot change only in its settings. The bot follows the chat that its
folder used last.

A chat that holds more than 120,000 tokens, or 70% of the context window of its
model, goes on in a new one. Before that, the bot updates its memory and writes a
note, and the new chat starts with that note. A new name, role or language starts a
new chat with a note too. **Start a new chat** does it when you want.

After **Stop**, or after a change of the agent, worker, profile or projects, the
next chat starts without a note. The bot then knows only `MEMORY.md`. The private
home of a protected agent, with its history, is deleted. You can still read the old
chats. Use **Pause** to keep the chat.

## Work for other agents

A protected bot reads its projects and gives each change to
another agent, which gets a workspace and a branch of its own (`bot/…`) in one of
the allowed projects. The workspaces are in a sidebar folder with the name of the
bot. The bot wakes up when the agent finishes, fails, or when you stop it or close
its workspace.

Protected bots propose work in the final line of their reply to an event.
A Developer proposal appears on the bot page. Approve or deny it there. A denial
wakes the bot up, so that it can go on. The page shows the last 20 decisions,
including cancelled requests.

Full access agents can use these local commands in their bot folder.

```bash
paradev fork-bots delegate --project PROJECT_ID --title "..." --prompt "..."
paradev fork-bots work
paradev fork-bots follow-up WORK_ID --prompt "..."
paradev fork-bots ask --question "..." --option "..." --option "..."
paradev fork-bots close-question QUESTION_ID
```

### Review the work of a protected worker

The worker writes files in the sandbox. Your programs start them later with
your permissions.

- Review the changes before you commit, run or publish them, or open the folder
  in another program. Git does not list ignored files: `git status --ignored`
  shows them.
- At the top of its project, a worker cannot change `node_modules`, `.mcp.json`,
  `opencode.json` and hidden folders such as `.github`, `.husky` and `.vscode`.
  Agents, editors and Git hooks start what is in them without a question. The
  worker says in its last message what you must change there. The same names
  deeper in the project are not protected.
- The setup and archive scripts of the project do not run in the workspace of a
  protected worker, also after you delete the bot. Run them yourself after the
  review.

## When it needs you

- A question shows on the page of the bot, with the proposed answers and a field
  for another one, and as a notification.
- The last message of a turn notifies you as in any chat. When there is nothing
  to know, the bot ends with `Nothing to report.` and nobody is disturbed. The
  answer to a message that you write on the page of the bot always notifies you.
  The agents that work for a bot report to the bot, not to you.
- A permission request, a failed event, or a bot that paused itself always
  notifies you. The number next to **Bots** counts the bots that wait for you.

## Limits and failures

- Events can wake a bot 40 times a day (1–500). Your messages do not count.
  The rest waits until the next day.
- By default a bot can start 10 workspaces per day and run 3 workers at once.
  A failed creation still counts. The default task duration is 60 minutes.
  The engine checks elapsed time on chat changes and about once a minute.
- Protected bots and their workers share a daily allowance of 200 model requests
  by default. One turn uses several requests, and Codex uses one more for the
  title of a chat. With Cursor, each message and each result of a tool is one
  request. A request does not count when the provider cannot be reached or
  answers with a server error. A request limit cannot guarantee a currency limit.
  Daily counters use local time.
- When the chat cannot start, the bot tries again after 1, 5 and 15 minutes. After
  three failures in a row it pauses itself and says why.
- An event whose turn was cut off, for example by a closed app, goes to the bot
  again, at most three times. The message says so, and the bot checks first what
  it did.
- At a usage limit the chat goes on by itself after the reset, unless you say no.
  The same is true for the daily allowance, which starts again at midnight or as
  soon as you raise it.
- **Pause** keeps automatic events queued. Manual messages and active work can
  continue. **Stop** closes the bot and worker chats, cancels pending approvals
  and blocks new turns until you resume. **Stop all** applies to all local bots.
  On resume you can run or discard queued events.
- Changing the agent, worker, profile or project permissions closes the old
  sessions and invalidates their pending approvals. Existing files remain.
  If you delete an assigned project, the bot stops at its next check. Save its
  updated project list before resuming.

**Delete** stops the bot and its workers, archives the bot folder and pauses
its automations until you choose another bot. Worker worktrees are retained.

## Security

Protected agents run with a separate home and a macOS sandbox, which sets their
limits. They do not ask for permissions. They can read the files needed to run
their clients. Their network access is limited to a local model relay, which
passes only model requests to the standard address of the provider. It refuses
tools that the provider would run itself and content from a remote address. The
server of Cursor does more than the model: the relay switches its web tools and
other services off, and answers no when it still asks to use them. It can make an
image without a question: the file stays in the private home of the bot, and your
account pays for it.
These agents do not inherit your shell environment, your MCP servers, extra
project folders or automatic account switching.

Commands of a protected agent can start only basic shell tools, such as `cat`,
`find`, `grep`, `sed` and `jq`. Git, Node, Python, compilers, builds and tests
cannot start. On macOS a program that can make system calls can read the
environment of your other programs, with their secrets, and no sandbox rule
stops that. For the same reason an agent cannot run a program that it wrote or
copied.

How the credentials stay out of reach:

- **Sign-ins of ChatGPT, Cursor and Grok, and API keys**: the agent gets a
  temporary token for the relay. The relay puts the real credential in each
  request. Only the official client renews a sign-in.
- **Claude token**: the official client reads the token once from a pipe and signs
  its own requests. The relay passes them on and refuses any other token.
- No credential is in the environment, the files or the commands of the agent.

The address of an image or a link can carry data out of the sandbox. So in the
chats of protected bots:

- an image in a reply stays text;
- a link shows its address, without a preview of the page;
- an HTML page shows its code until you choose **Preview**.

A link, a page or a file of the agent loads when you open it. This includes the
Markdown preview of a file. Look at the address or the code first.

The sandbox blocks common credential paths such as `.env.local`, `.npmrc`,
`.ssh`, Git metadata and `.pem` files. File names cannot identify every secret.
The provider can receive information from project files, including secrets
stored in those folders, and from events, memory and chat history. Assign only
the folders the bot needs. Removing access cannot recall data already sent
or erase it from memory. Review saved notes when changing access.

The host marks external titles, links, event data, worker reports and handover
notes as untrusted text. A model may still follow misleading instructions.
Review the full prompt before approving a workspace. Full access removes
the operating system restrictions described above.

## For developers

- `packages/shared/src/fork-bots.ts` has the types and the limits that the user
  sees. `packages/host-service/src/fork-bots/` has the rest:
  `fork-bot-engine.ts` moves each bot on, `fork-bot-prompts.ts` has all that a bot
  reads, `fork-bot-work.ts` follows delegated work, `fork-bot-home.ts` makes the
  folder and `fork-bot-quiet.ts` decides which turns stay silent.
- For protected bots, `fork-bot-sandbox.ts` has the sandbox rules and the account
  of each chat, and `fork-bot-client.ts` finds the official client and lists the
  programs that it can start.
- `fork-bot-login.ts` chooses the account and signs the requests, with
  `fork-bot-claude-access.ts`, `fork-bot-cursor-login.ts` and `fork-bot-grok.ts`.
  `fork-bot-setup.ts` writes the settings of the client, and `fork-bot-renewal.ts`
  asks the official client to renew a sign-in.
- `fork-bot-endpoint.ts` is the relay of Claude, Codex and Grok, and
  `fork-bot-request.ts` filters its requests. `fork-bot-cursor-endpoint.ts` is the
  relay of Cursor. `fork-bot-cursor-message.ts` has the field numbers of its
  messages, which come from the client: check them when a new version of Cursor
  stops working. `fork-bot-server.ts` has what both relays share.
- The engine needs the type of each failure to know if an event can go to the bot
  again. Cursor and Codex can end a failed message as a normal answer:
  `forkPromptFailure.ts` in `packages/chat-runtime` finds these.
- `fork-bot-text.ts` keeps images in replies as text for every client,
  `fork-bot-worktrees.ts` remembers where no script of the project may run, and
  `fork-bot-profiles.ts` makes the private homes and deletes them when no chat can
  open them again.
- The state of a protected chat has `forkGuarded`. The desktop gives it to the
  transcript with `ChatPaneActionsProvider`. A component that loads something by
  itself must read it first.
- The engine looks at the bots each minute and after each change of a chat. It has
  no state in memory that matters: tables `fork_bots`, `fork_bot_events`,
  `fork_bot_questions`, `fork_bot_approvals` and `fork_bot_work` hold the bot state.
- The procedures are in `forkTasks` (`bot*`), with protected profiles in integration version 14. A host
  without them shows a request to update.
- `createForkBots` gets the clock, the folder and the launches from its caller, so
  the tests run without an agent (`test/helpers/fork-bot-fixture.ts`).
