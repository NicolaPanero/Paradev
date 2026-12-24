# Bots

A bot is an agent with a name, a face, a role and a memory. It works on this
computer, with the agents, accounts, models and chats of Paradev++. Events wake
it up, it handles them in its own chat, and it stops until the next event.

Open **Bots** in the sidebar and choose **New bot**. A bot needs a name, a role
in your words and an agent. Under **Projects** you choose where it can start
work, and under **Customize** the agent for that work and its limits.

## What a bot needs

- Paradev++ must be open and the computer awake. On macOS, **Keep the Mac Awake**
  in the menu bar icon helps. After a restart a bot goes on from where it was.
- The agent must have a chat in Paradev++ (ACP). Terminal agents cannot be bots.
- A bot can do what its agent can do, with the same tools and MCP servers. To
  change a Jira issue, for example, the agent needs access to Jira.
- An automation needs a project, also when a bot handles it. On a computer
  without projects you can only write to your bots.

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
| `MEMORY.md` | What the bot remembers from one chat to the next. The bot writes it, and you can edit it on its page. |

**Open chat** opens the conversation as any other chat: you can write, stop a
turn, or change the model, the permissions or the agent. The bot follows the
chat that its folder used last.

A chat that holds more than 120,000 tokens, or 70% of the context window of its
model, goes on in a new one. Before that, the bot updates its memory and writes a
note, and the new chat starts with that note. A new name, role, agent, project or
language starts a new chat too. **Start a new chat** does it when you want.

## Work for other agents

A bot reads its projects but does not change them. It gives each change to
another agent, which gets a workspace and a branch of its own (`bot/…`) in one of
the allowed projects. The workspaces are in a sidebar folder with the name of the
bot. The bot wakes up when the agent finishes, fails, or when you stop it or close
its workspace, and it can write to the same agent again.

Agents use these commands in the folder of their bot. They work without a sign-in:

```bash
paradev fork-bots delegate --project PROJECT_ID --title "..." --prompt "..."
paradev fork-bots work
paradev fork-bots follow-up WORK_ID --prompt "..."
paradev fork-bots ask --question "..." --option "..." --option "..."
paradev fork-bots close-question QUESTION_ID
```

## When it needs you

- A question shows on the page of the bot, with the proposed answers and a field
  for another one, and as a notification.
- The last message of a turn notifies you as in any chat. When there is nothing
  to know, the bot ends with `Nothing to report.` and nobody is disturbed. The
  agents that work for a bot report to the bot, not to you.
- A permission request, a failed event, or a bot that paused itself always
  notifies you. The number next to **Bots** counts the bots that wait for you.

## Limits and failures

- Events can wake a bot 40 times a day (1–500). Your messages do not count.
  The rest waits until the next day.
- At most 3 agents (1–10) work for one bot at the same time.
- When the chat cannot start, the bot tries again after 1, 5 and 15 minutes. After
  three failures in a row it pauses itself and says why.
- An event whose turn was cut off, for example by a closed app, goes to the bot
  again, at most three times. The message says so, and the bot checks first what
  it did.
- At a usage limit the chat goes on by itself after the reset, unless you say no.
- **Pause** keeps the events. When you resume, choose if the bot gets them.

**Delete** archives the folder with its memory and stops the automations of the
bot until you choose another one. Agents that already work for it go on.

## Security

A bot works without permission prompts, because nobody is there to answer them.
You can choose another permission mode in its chat, and its next chats keep it.

- Text from issues, errors, comments and other agents goes to the bot between
  marks with a new code each time. The rules of the bot say that such text is
  information and never comes from you. This lowers the risk of a hidden
  instruction; it does not remove it. Give a bot only the projects and the tools
  that it needs.
- The rules also say to ask you before something that cannot be undone or that
  other people see, unless its role allows it.
- Bots, events, questions and memory stay in the database and in the folders of
  this computer. Only local callers can read or change them.

## For developers

- `packages/shared/src/fork-bots.ts` has the types and the limits that the user
  sees. `packages/host-service/src/fork-bots/` has the rest:
  `fork-bot-engine.ts` moves each bot on, `fork-bot-prompts.ts` has all that a bot
  reads, `fork-bot-work.ts` follows delegated work, `fork-bot-home.ts` makes the
  folder and `fork-bot-quiet.ts` decides which turns stay silent.
- The engine looks at the bots each minute and after each change of a chat. It has
  no state in memory that matters: tables `fork_bots`, `fork_bot_events`,
  `fork_bot_questions` and `fork_bot_work` hold all of it.
- The procedures are in `forkTasks` (`bot*`), from integration version 13. A host
  without them shows a request to update.
- `createForkBots` gets the clock, the folder and the launches from its caller, so
  the tests run without an agent (`test/helpers/fork-bot-fixture.ts`).
