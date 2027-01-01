---
title: AI assistants (MCP)
description: Connect an AI assistant to Yarukoto over the Model Context Protocol.
---

The server speaks the [Model Context Protocol](https://modelcontextprotocol.io) at `/mcp`
(Streamable HTTP), so an AI assistant can list, add, edit, schedule, complete and delete your tasks.

## Connecting an assistant

Each assistant gets a token of its own, so you never have to hand out the server's `YARUKOTO_TOKEN`.

1. In Yarukoto, open **Settings → Household** (on a phone, **Settings → Devices**) and choose
   **Connect an AI assistant…**.
2. Pick the assistant, give it a name, and choose **Create token**.
3. Copy what it shows into the assistant's setup. The page says so once the assistant has connected.

The token is shown only once. If you lose it, sign that assistant out and connect it again. Repeat
the steps for every assistant you want to connect.

### Hermes Agent

Run this where Hermes is installed, and paste the token when it asks for one:

```bash
hermes mcp add yarukoto --url https://todo.example.com/mcp
```

Then start a new session, or run `/reload mcp` in one that's open.

If the Hermes app asks for `YARUKOTO_AUTHORIZATION` instead, paste the token there. On a server that
answers `unauthorized`, put `Bearer` and a space in front of it: older servers need both.

### Claude Code

```bash
claude mcp add --transport http --scope user yarukoto https://todo.example.com/mcp \
  --header "Authorization: Bearer YOUR_TOKEN"
```

### Claude Desktop

Choose **Other** in Yarukoto, then use the `mcp-remote` bridge in `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "yarukoto": {
      "command": "npx",
      "args": ["mcp-remote", "https://todo.example.com/mcp", "--header", "Authorization: Bearer YOUR_TOKEN"]
    }
  }
}
```

### Anything else

Choose **Other**. Any client that can reach a Streamable HTTP server and send an
`Authorization: Bearer` header will work. claude.ai's custom connectors expect OAuth, which the
server doesn't offer yet.

## What an assistant can do

It acts as you: it sees your Inbox, your lists and the lists shared with you. Its token opens `/mcp`
and nothing else, so it can't manage people, sign in devices, or download a backup.

To disconnect one, sign it out under [Devices](/using/household/#devices). The others keep working.

An assistant set up with `YARUKOTO_TOKEN` still works, but that token has full access to the server.
Connecting it again with its own token is safer.

Tools: `list_lists`, `list_tasks`, `get_task`, `create_task` (takes quick-add text), `update_task`,
`schedule_task`, `complete_task`, `delete_task` (to Trash) and `restore_task`. Relative dates
resolve in `YARUKOTO_TZ`, and any call can pass its own `timeZone`.

Put the server behind HTTPS before pointing an assistant at it from outside your network.
