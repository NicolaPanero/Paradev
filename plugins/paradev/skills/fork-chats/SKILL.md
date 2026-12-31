---
name: fork-chats
description: Move this chat to another agent as a native copy, find old agent chats on this computer, open them again, and see accounts with their quota in Paradev++. Use when the user says to move, hand over, switch or continue this chat with Claude, Codex, Cursor, Grok or OpenCode ("move this chat to Codex", "sposta questa chat su Claude"), looks for a past conversation, asks how much quota is left, or wants another default account.
argument-hint: the agent to move to, what the chat was about, or which account
allowed-tools: Bash(superset fork-chats:*) Bash(paradev fork-chats:*) Bash(superset fork-accounts:*) Bash(paradev fork-accounts:*) Bash(superset fork-handoff:*) Bash(paradev fork-handoff:*)
---

# Chats and accounts

If `paradev` is not found, run the same command as `superset`.

This skill is local-only: its steps need the paradev CLI on this machine, and the Paradev MCP tools do not cover them. In a chat host without a shell, say so and do not substitute other tools.

## Move a chat to another agent

```bash
paradev fork-chats move --to codex                                     # this chat
paradev fork-chats move --to codex --prompt "Finish the tests"         # the new agent starts at once
paradev fork-chats move --to claude --account Work --model MODEL_ID    # leave out what the user did not name
paradev fork-chats move CHAT_ID --to codex                             # another chat, by its ID
```

The new agent gets the whole conversation as a chat of its own, in a new tab. The first chat stays open and does not change. When the user names the agent, that is the approval: run the command without a question.

- Pass `--prompt` only when the user says what comes next, also for "and go on". Without it the new chat waits for the user.
- `scheduled` is the normal answer for the chat you are in: the copy is made when your answer ends, and the new chat opens by itself. Say so in one short sentence and end your answer. Do not wait, do not run the command again, and do not go on with the work here.
- `moved` means that the new chat is open.
- `did not move` gives the reason. Tell the user, and offer a new chat with the messages as text. Run the command again with `--as-text` only after a yes: it is a copy of less quality, and a long chat loses its oldest messages.
- Do not write a summary for the new agent, and do not start a chat with `paradev sessions create` in place of this command.

The account of a chat that keeps its agent changes in the app, in the account circle of the chat.

## Find a chat

```bash
paradev fork-chats find "cart total"              # words of the title, first message or branch
paradev fork-chats find --agent codex --limit 50
paradev fork-chats find "login" --project Shop
```

It lists the chats of a project, also those started in a terminal, in another account or in a worktree that is gone. The words are not searched in the whole conversation: if nothing matches, list more chats and look at dates and branches.

`account: CLI login` is the login of the command itself, not one of the accounts of the app.

Show the user the likely ones with title, date and agent. Open one when it is clearly the right one.

## Go on with it

```bash
paradev fork-chats open CHAT_ID                               # same agent and account
paradev fork-chats open CHAT_ID --prompt "Finish the tests"
```

- The chat opens in the app, in the workspace of its folder, or in this one when that folder is not a workspace. Outside a workspace, pass `--workspace` with an ID from `paradev ws list --local`.
- `running` means that the chat was open already. Nothing was started, and `--prompt` was not sent: use `paradev sessions send`.
- Opening a chat starts an agent. Do it when the user asked to go on, not to read what was said.

When a chat says that it comes from a handoff and names a source, `paradev fork-handoff history` reads the older messages.

To start a new chat, or to follow the ones that run, use `paradev sessions` (see the `orchestrate` skill).

## Accounts and quota

```bash
paradev fork-accounts list                        # the used part of each limit, and when it starts again
paradev fork-accounts list --agent claude --refresh
paradev fork-accounts default claude Work         # for new chats; open chats keep theirs
paradev fork-accounts rename codex "me@example.com" Personal
```

Change the default only when the user asks. `usedPercent` is what is gone, not what is left.

These stay with the user, in the app: signing in, adding or removing an account, changing the account of an open chat, and using a quota reset.

## When it does not work

- `This project has no chat with this ID`: search in the right project with `--project`, then open it from a workspace of that project.
- `cannot chat on this computer`, `was not found`: that agent has no chat in the app, or its command is not installed. See `paradev fork-setup status`.
- `has no account that works`: the user signs in in the app, or names another account. An account that is paid by use is never taken by itself: ask first, then name it with `--account`.
- `fork-chats` is an unknown command: this CLI is not the one of Paradev++, or the app needs an update.
