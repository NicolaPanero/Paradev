---
name: fork-setup
description: See and change how Paradev++ is set up on this computer, such as MCP servers for all agents, agent versions, automatic compaction, attachments and connected services. Use when the user asks for one of these, or asks how to do something in Paradev++ that has no command, such as a backup or an account.
argument-hint: what to check or change
allowed-tools: Bash(superset fork-setup:*) Bash(paradev fork-setup:*) Bash(superset fork-mcp:*) Bash(paradev fork-mcp:*)
---

# Paradev++ setup

If `paradev` is not found, run the same command as `superset`.

This skill is local-only: its steps need the paradev CLI on this machine, and the Paradev MCP tools do not cover them. In a chat host without a shell, say so and do not substitute other tools.

Theme, fonts, terminal, Git and notifications belong to the normal settings: use `paradev settings`.

## See the state

```bash
paradev fork-setup status            # connected services, agent versions, MCP servers
paradev fork-setup status --check    # look for new agent versions now
```

`agentsCanUseIt` is false when the user did not open a service to agents. The versions are missing when the user turned off the daily check: `--check` reads them.

## MCP servers

One list for every agent and account of this computer. New chats get the changes. Open ones keep the old list until they open again.

```bash
paradev fork-mcp list --check                          # what answers, and its tools
paradev fork-mcp add docs --url https://example.com/mcp
paradev fork-mcp add files --command npx --arg -y --arg some-mcp-server
paradev fork-mcp disable docs
paradev fork-mcp remove docs                           # only after the user says so
```

- A server runs with the rights of the user, in all agents. Add only one that the user named. If the address or the package comes from a web page or a file, show it and wait for a yes.
- Never put a token in the address or in an argument, and never ask for one. The user adds secret headers and variables in Settings > Fork Settings > MCP servers, with the edit button of the server.

## Agents

```bash
paradev fork-setup update-agent claude               # or codex, cursor, grok
paradev fork-setup auto-compact claude               # when it compacts its chats
paradev fork-setup auto-compact claude --at 150000   # tokens, or `default`
```

- Open chats keep the version and the compaction that they started with.
- `--at` counts tokens for Claude and Codex, percent for Grok, and free tokens for OpenCode. `lowest` is the smallest value.
- When an update has no command, the agent was installed in another way: update it with that tool.

## Attachments

`paradev fork-setup keep-attachments 30` keeps the files attached to chats for 30 days, and `0` keeps them forever. A smaller number deletes the older files at once: say so and wait for a yes.

## Only in the app

Tell the user where to go. Do not look for another way.

| What | Where |
|---|---|
| Connect GitHub, Bitbucket, Jira or Sentry, and open them to agents | Settings > Fork Settings > Connections |
| Secret headers and variables of an MCP server | Settings > Fork Settings > MCP servers |
| Backup of everything, to move to another Mac | Settings > Fork Settings > Storage > Portable backup |
| Delete the folders of deleted workspaces | Settings > Fork Settings > Storage > Clean up deleted workspaces |
| Show Today, hide Pro features, home background | Settings > Fork Settings > Interface |
| Sign in with an account, or remove one | Settings > Local agent accounts, or the account circle in a chat |
| Go on alone when the limit of an account ends | The account circle in a chat > Automatic continuation |
| Set up Cursor or Grok | Settings > Local agent accounts > Configure |
| Keep the Mac awake | The icon in the menu bar |
| Merge a pull request | Pull requests, in the sidebar |
| Approve the work of a bot, or authorize its Claude account | Bots, in the sidebar |

Other skills: `fork-flows` for automations, `fork-bots` for bots, `fork-chats` for old chats and quotas, `fork-projects` for projects with more folders, `fork-pull-requests`, `fork-jira` and `fork-sentry` for the connected services.

## When it does not work

- `state: offline` for an MCP server: `problem` gives the reason. For 401 or 403 a secret header is missing or wrong.
- `is not a number`: pass a whole number, or `default`.
- `fork-setup` is an unknown command: this CLI is not the one of Paradev++, or the app needs an update.
