# Ask an agent

An agent in a chat can use the features of Paradev++ for you. Say what you want in your
own words:

- "Create a bot that looks at each new error in production and tells me which ones are urgent."
- "Every weekday at 9 and at 14, and on Saturday at 10, look for outdated packages."
- "When an issue of the project APP is ready, prepare a pull request, but let me approve the fix."
- "Move this chat to Codex and finish the tests."
- "Find the chat about the cart and open it again."
- "Put the shop and the API in one project."

The agent finds the right skill by itself. You can also name it: `/paradev:fork-flows` in
Claude, `$paradev-fork-flows` in Codex.

| Skill | What it covers | Commands |
|---|---|---|
| `fork-flows` | Flows, schedules and other automations of this computer | `paradev fork-flows` |
| `fork-bots` | [Bots](fork-bots.md) | `paradev fork-bots` |
| `fork-jira` | Jira issues | `paradev fork-jira` |
| `fork-pull-requests` | Pull requests on Bitbucket, and on GitHub without `gh` | `paradev fork-prs` |
| `fork-sentry` | Sentry errors, read only | `paradev fork-sentry` |
| `fork-chats` | [This chat with another agent](#move-a-chat-to-another-agent), old chats, accounts and quotas | `paradev fork-chats`, `paradev fork-accounts` |
| `fork-projects` | Projects with more repositories or folders | `paradev fork-projects` |
| `fork-setup` | MCP servers, agent versions, compaction, attachments, and where to find the rest | `paradev fork-setup`, `paradev fork-mcp` |

Each command explains its options with `--help`. The commands need no Superset sign-in. They
talk only to the app on this computer, which must be open.

## What the agent asks you

Your request is the approval for what it says: the agent creates the bot or the automation
at once, then shows what it made. It asks first when:

- a choice is missing and a wrong guess matters, such as the project, the hours or the query;
- a flow would open tickets and pull requests by itself and you did not ask for that;
- a schedule without a bot would make many workspaces a day;
- a bot needs **Full access**;
- it would delete something, or write where other people read, and you did not ask for exactly
  that.

These are instructions for the agent, not a lock: an agent that is not protected has your access
to this computer. A [protected bot](fork-bots.md#choose-access) cannot use the commands.

## Move a chat to another agent

Say in the chat "move this chat to Codex", or name Claude, Cursor, Grok or OpenCode. The app makes
a native copy: the new agent gets the whole conversation as a chat of its own, in a new tab, with
a model that it can run. The first chat stays open and does not change.

The copy starts when the answer that you read ends, so the new agent does not repeat a command
that was still running. When you also say what comes next, the new agent starts at once.

When a native copy is not possible, the agent says why and offers a new chat with the messages as
text. It does that only after your yes. A long chat loses its oldest messages in that way.

A chat that reached its limit cannot answer. Ask from another chat of the same project, or use the
account circle of the chat.

## Your accounts

An agent can use Jira, Bitbucket and Sentry only after you turn on **Let agents use …** for that
account in **Settings → Fork Settings → Connections**. It is off at first. The app keeps the token and
checks the switch at each call. For GitHub the switch is only for accounts with a token, because
agents already have your `gh` sign-in. A pull request that an agent opens moves the linked Jira
issues to their review status only when the Jira switch is on too.

## Only you, in the app

No command does these things:

- merge, close or approve a pull request;
- approve the work that a bot proposes;
- connect a service, sign in with an account, or open an account to agents;
- write the secret headers and variables of an MCP server;
- delete the folders of deleted workspaces;
- make or restore a portable backup.

## For developers

- The commands are in `packages/cli/src/commands/fork-*`, with their shared parts in
  `packages/cli/src/lib/fork/`. In the environment of an agent they print JSON.
- The form of the app and the commands make an automation with the same code:
  `packages/shared/src/fork-flow-draft.ts` and `fork-schedule.ts`.
- The skills are in `plugins/paradev/skills/fork-*`. After a change, run
  `bun run generate:skills`. `packages/cli/src/lib/fork/fork-skills.test.ts` checks that each
  command and option in a skill exists.
- `forkAccountsForAgents` in `packages/host-service/src/fork-integrations/fork-agent-access.ts`
  checks the switch. A new procedure for agents must call it.
- The commands need a host with integration version 16. `fork-jira` needs version 15.
