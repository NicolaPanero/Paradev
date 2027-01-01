---
name: fork-bots
description: Create and manage the bots of Paradev++, agents with a name, a role and a memory that work on this computer when an event wakes them. Use when the user asks for a bot, wants to change, message, pause or stop one, or asks what a bot does or waits for.
argument-hint: what the bot must take care of
allowed-tools: Bash(superset fork-bots:*) Bash(paradev fork-bots:*) Bash(superset fork-flows:*) Bash(paradev fork-flows:*)
---

# Bots

If `paradev` is not found, run the same command as `superset`.

This skill is local-only: its steps need the paradev CLI on this machine, and the Paradev MCP tools do not cover them. In a chat host without a shell, say so and do not substitute other tools.

A bot has one chat that goes on over time, and a memory. It works when something wakes it: a message of the user, an answer to its question, the end of work that it gave away, or an automation. Without an automation it only answers messages. So a request such as "a bot that looks at each new error" needs both: the bot, then the automation.

If you are the bot, with your own `AGENTS.md` that explains your work, follow that file. This skill is for the agent that helps the user.

## 1. Look at what is there

```bash
paradev fork-bots list                 # the bots and what they do now
paradev fork-bots get Aldo             # settings, questions, work, automations, latest events
paradev fork-flows choices             # projects, agents, accounts to choose from
```

Take names from `choices`. Never invent a project, an account or a model.

## 2. Choose what it can do

| Profile | What the bot can do |
|---|---|
| `observer` | Reads its projects and reports. Changes nothing, not even its memory |
| `developer` (default) | Reads its projects, and proposes work that the user approves in the app |
| `autonomous` | Starts that work alone, in new workspaces |
| `full` | Uses the whole computer as the user can: commands, network, Git, other services |

The first three run in a sandbox. The bot and the agents that work for it read and write files, but they have no network and start no programs: no Git, no tests, no `gh`, no `paradev` commands. So the task decides the profile:

| The bot must | Choose |
|---|---|
| Handle each new Jira issue, Sentry error, comment or failed check | `developer`, or `autonomous` when the user wants the work to start alone. The event brings its data to the chat |
| Read or review the files of its projects, also at fixed hours | `developer`. `observer` only when it needs no memory of the last time |
| Look things up by itself in Jira, Sentry, Git or the web, or run commands | `full` |

- `full` needs an explicit yes, also when the task cannot work without it. Say that the bot will act without asking, with the permissions of the user, and wait for the answer. Only then pass `--profile full --confirm-full-access`.
- When the user does not want `full`, propose a schedule without a bot, a few times a day. Each run is a new agent in a new workspace, and it can run commands (`fork-flows` skill).
- A sandbox needs macOS, and Claude, Codex, Cursor or Grok as the agent.

## 3. Create it

The request of the user is the approval for what it says. When it settles the task, create the bot at once and use the defaults for the rest. Ask first only when you do not know what the bot must do, or in which project, or when it needs `full`.

```bash
paradev fork-bots create --name Aldo --project Shop --role-file role.md --language Italiano
```

Write the role in the words of the user, for an agent that knows nothing else:

- its task, and where it finds what it needs;
- what it does alone, and what it asks first;
- what a good report looks like, and when it stays silent.

Then:

- Without a name from the user, choose a short one.
- `--project` repeats, and `--read-only-project` marks one where the bot starts no work.
- The bot uses Claude unless you pass `--agent`. `--worker "codex, effort=high"` chooses another agent for the work it gives away.
- `--wakes` limits the events a day, `--agents-at-once` the work at the same time. All the options: `paradev fork-bots create --help`.
- The policy of Cursor does not allow automated use. Say so before you connect a Cursor bot to an automation.

## 4. Wake it up

```bash
paradev fork-flows create --on sentry --sentry-environment production --bot Aldo --name "New errors"
paradev fork-flows create --on jira --jql "project = APP AND assignee = currentUser()" --bot Aldo \
  --name "My issues"
paradev fork-flows create --on schedule --when "mon-fri at 09:00" --bot Aldo --name "Morning plan" \
  --prompt "Read the notes in docs/todo.md and tell me what to do first today."
paradev fork-bots message Aldo --prompt "Introduce yourself and tell me your plan."
```

The other triggers and the ways to write the hours are in the `fork-flows` skill.

Then tell the user the name, the profile, the projects, when it wakes up, and that they find it in **Bots** in the sidebar. The app must be open and the computer awake.

If the answer of `create` has `userMustDo`, tell the user that first, in their language: the bot does not work before they do it. The app can show the names of pages and buttons translated. The usual case is the authorization of their Claude account, once for all the bots in a sandbox.

## 5. Follow and change it

```bash
paradev fork-bots answer QUESTION_ID --text "Yes, use the new API"   # the words of the user
paradev fork-bots event EVENT_ID retry                               # or dismiss, cancel
paradev fork-bots update Aldo --role-file role.md --wakes 60         # the rest stays
paradev fork-bots memory Aldo                                        # what it remembers
paradev fork-bots pause Aldo                                         # keeps the chat
paradev fork-bots resume Aldo --backlog skip
paradev fork-bots stop Aldo                                          # ends its work at once
paradev fork-bots new-chat Aldo
paradev fork-bots delete Aldo                                        # only after the user says so
```

- Answer a question only with what the user said.
- `waitForApproval` lists the work that the bot proposes. Only the user approves it, in the app.
- A new agent, worker, profile or list of projects ends the work that is running and starts a new chat, which knows only the memory. `stop` does the same. Say so first.

## When it does not work

- `pausedBecause` gives the reason. After three failures in a row a bot pauses itself. Use `resume` when the reason is gone.
- `userMustDo` names what only the user can do in the app. The events wait until then.
- An event with the state `failed` starts again with `paradev fork-bots event EVENT_ID retry`.
- `Full access lets the bot use the whole computer`: the yes of the user is missing.
- `fork-bots` is an unknown command: this CLI is not the one of Paradev++, or the app needs an update.
