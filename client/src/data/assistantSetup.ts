/** The assistants Settings has ready-made steps for; `other` is any MCP client. */
export type AssistantApp = 'hermes' | 'claude' | 'other';

export const ASSISTANT_APPS: Array<{ value: AssistantApp; label: string; defaultName: string }> = [
  { value: 'hermes', label: 'Hermes Agent', defaultName: 'Hermes Agent' },
  { value: 'claude', label: 'Claude Code', defaultName: 'Claude Code' },
  { value: 'other', label: 'Other', defaultName: '' },
];

export interface SetupStep {
  label: string;
  /** What to copy. */
  value: string;
}

/** What to copy, in order, to connect an assistant to `serverUrl` with `token`. */
export function assistantSetup(app: AssistantApp, serverUrl: string, token: string): SetupStep[] {
  const url = `${serverUrl.replace(/\/+$/, '')}/mcp`;
  switch (app) {
    case 'hermes':
      // Hermes asks for the token and keeps it out of its config file, so the
      // command doesn't carry it.
      return [
        { label: 'Run this where Hermes is installed', value: `hermes mcp add yarukoto --url ${url}` },
        { label: 'When it asks for a token, paste this', value: token },
      ];
    case 'claude':
      return [
        {
          label: 'Run this in a terminal',
          value: `claude mcp add --transport http --scope user yarukoto ${url} --header "Authorization: Bearer ${token}"`,
        },
      ];
    case 'other':
      return [
        { label: 'Server address (Streamable HTTP)', value: url },
        { label: 'Bearer token', value: token },
      ];
  }
}
