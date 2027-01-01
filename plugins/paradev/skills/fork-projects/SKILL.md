---
name: fork-projects
description: Put more repositories and folders in one Paradev++ project, choose which ones get their own worktree, and see which old worktrees take space. Use when work spans more than one repository, when the user wants to group repositories or add a folder to a project, or asks what fills the disk.
argument-hint: the repositories or folders, and the project
allowed-tools: Bash(superset fork-projects:*) Bash(paradev fork-projects:*)
---

# Projects with more folders

If `paradev` is not found, run the same command as `superset`.

This skill is local-only: its steps need the paradev CLI on this machine, and the Paradev MCP tools do not cover them. In a chat host without a shell, say so and do not substitute other tools.

A project has a main repository and can have more folders. In a new workspace each repository gets a worktree of its own on the same branch, and the agent sees all of them. A folder that is not a repository, or that is set to share, is the same for every workspace.

```bash
paradev fork-projects folders                       # of the project of this workspace
paradev fork-projects folders --project Shop
```

## Group repositories

```bash
# A new project made of repositories that are on this computer
paradev fork-projects create-group "Shop and API" --main ~/code/shop --folder ~/code/api --folder ~/docs

# More folders in a project that exists
paradev fork-projects add-folder ~/code/api ~/docs --project Shop
```

- The main repository gives the branch of the workspaces. Ask which one it is when the request does not say it.
- A repository can be in more projects. Its old project stays as it is.
- Each repository needs at least one commit. `--init` makes the main folder a repository.
- Two checkouts of the same repository cannot be in one project.

## Own files or shared files

```bash
paradev fork-projects update-folder api --no-own-worktrees   # all workspaces share its files
paradev fork-projects update-folder api --own-worktrees
paradev fork-projects isolate-folder api                     # for this workspace, which exists already
```

Changes to a shared folder reach every workspace at once. Say so before you share a repository. New workspaces follow the setting. An existing one changes only with `isolate-folder`.

## Take a folder out

`paradev fork-projects remove-folder api --project Shop` leaves the files on the disk. Do it only when the user asked for it.

## Free space

`paradev fork-projects cleanup` shows the worktrees of archived workspaces that can go, with their size. It deletes nothing. The user deletes them in Settings > Fork Settings > Storage, where a copy of the unsaved changes is kept. Do not delete those folders yourself.

## When it does not work

- `Choose only one checkout of each Git repository`: two of the paths are the same repository.
- `There is no project`: the hint lists the names. To add a first repository, use `paradev projects create`.
- `fork-projects` is an unknown command: this CLI is not the one of Paradev++, or the app needs an update.
