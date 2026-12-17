# Retell AI CLI

[![npm version](https://badge.fury.io/js/retell-cli.svg)](https://www.npmjs.com/package/retell-cli)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

Community-built command-line tool for Retell AI - designed to give AI assistants efficient access to transcripts, agents, and prompts without using context-expensive MCP servers.

## Features

- **Transcript Management** - List, retrieve, and analyze call transcripts
- **Agent Management** - Full CRUD for Retell AI agents (create, list, update, delete, versions, MCP tools)
- **Call Creation** - Launch phone, web, and SMS-chat calls; register custom-telephony calls; schedule batch calls
- **Phone Number Management** - Purchase, import, list, update, and release phone numbers (with weighted agent routing)
- **Chat Sessions** - Create and manage chat sessions, chat agents, SMS chats, and LLM completions
- **LLM + Voice Resources** - CRUD Retell LLMs; browse, search, add, and clone voice resources
- **Prompt Engineering** - Pull, edit, and update agent prompts
- **Tool Management** - Full CRUD for agent tools (webhooks, custom functions, etc.)
- **Flow Components** - Reusable conversation-flow components (CRUD)
- **Concurrency Monitoring** - Check org-wide call concurrency and limits
- **Multi-format Support** - Works with Retell LLM and Conversation Flows
- **AI-Friendly** - JSON output by default for AI coding assistants
- **Cross-Shell** - Works in bash, fish, zsh, and more

## Installation

```bash
npm install -g retell-cli
```

The installed command is `retell`. After `retell login`, credentials are saved to your home config by default so the globally installed command works from any directory.

Or use directly with npx (no installation required):

```bash
npx retell-cli@latest --help
```

## Quick Start

### 1. Authenticate

```bash
retell login
# Enter your Retell API key when prompted
```

Your API key will be saved to `~/.retellrc.json` by default so `retell` works from any directory. Use `retell login --local` if you intentionally want a cwd-local `.retellrc.json` project override.

### 2. List Your Agents

```bash
retell agents list
```

**Output:**
```json
[
  {
    "agent_id": "agent_123abc",
    "agent_name": "Customer Support Bot",
    "response_engine": {
      "type": "retell-llm"
    }
  }
]
```

### 3. Analyze a Call Transcript

```bash
# List recent calls
retell transcripts list --limit 10

# Analyze a specific call
retell transcripts analyze call_abc123
```

**Output:**
```json
{
  "call_id": "call_abc123",
  "metadata": {
    "status": "ended",
    "duration_ms": 45000,
    "agent_name": "Customer Support Bot"
  },
  "analysis": {
    "summary": "Customer inquired about product pricing",
    "sentiment": "positive",
    "successful": true
  },
  "performance": {
    "latency_p50_ms": {
      "e2e": 500,
      "llm": 200,
      "tts": 100
    }
  }
}
```

### 4. Manage Agent Prompts

```bash
# Pull current prompts
retell prompts pull agent_123abc

# Edit .retell-prompts/agent_123abc/general_prompt.md with your changes

# Check what changed
retell prompts diff agent_123abc

# Dry run to preview changes
retell prompts update agent_123abc --dry-run

# Apply changes
retell prompts update agent_123abc

# Publish the updated agent
retell agents publish agent_123abc

# Or publish a specific draft version
retell agents publish agent_123abc --version 15 --description "May prompt update"
```

## Authentication

The CLI supports these authentication methods (in order of precedence):

### 1. Environment Variable (Best for CI/CD)

```bash
export RETELL_API_KEY=your_api_key_here
retell agents list
```

A per-command environment override uses the same top-priority mechanism:

```bash
RETELL_API_KEY=key_abc123 retell agents list
```

**Note for Fish shell users:**
```fish
env RETELL_API_KEY=key_abc123 retell agents list
```

### 2. Local Config File (Project-Specific Override)

```bash
retell login --local
# Creates .retellrc.json in the current directory
```

Local config is checked before home config to preserve backward compatibility and to allow project-specific credentials.

### 3. Home/Global Config File (Best for Global CLI Use)

```bash
retell login
# Creates ~/.retellrc.json by default
```

This is the recommended default for a globally installed `retell` command because it works from any directory.

### 4. XDG Config File (Optional Fallback)

If present, the CLI also checks `$XDG_CONFIG_HOME/retell/config.json`, or `~/.config/retell/config.json` when `XDG_CONFIG_HOME` is unset.

The config file format is the same for all config file locations:
```json
{
  "apiKey": "your_api_key_here",
  "defaultFormat": "json"
}
```

### Safe migration from old cwd-local auth

Older versions of `retell login` wrote `.retellrc.json` in the directory where login was run. That file still works and still overrides home config when commands are run from that directory. To make the global CLI work everywhere, run `retell login` once to create `~/.retellrc.json`, then keep or remove old local `.retellrc.json` files based on whether you need per-project overrides.

## Command Reference

### Authentication

#### `retell login`

Save your API key to the home/global config file by default.

```bash
retell login
# Prompts: Enter your Retell API key:
# Writes ~/.retellrc.json

retell login --local
# Writes ./.retellrc.json for the current directory only
```

**Options:**
- `--global` - Save credentials to `~/.retellrc.json` (default)
- `--local` - Save credentials to `./.retellrc.json` for the current directory

### Transcripts

#### `retell transcripts list [options]`

List calls through Retell's v3 endpoint. The response includes `items`, `has_more`, `pagination_key`, and `total` when requested. Retrieve an individual call for transcript-heavy fields.

**Options:**
- `-l, --limit <number>` - Maximum number of calls to return (default: 50)
- `--pagination-key <key>` - Opaque cursor from a previous response
- `--skip <n>` - Offset pagination (cannot be combined with `--pagination-key`)
- `--sort-order <order>` - `ascending` or `descending`
- `--include-total` - Include the total number matching the filter
- `--filter <json>` - Full Retell filter criteria as inline JSON or `@path`
- `--filter-file <path>` - Full Retell filter criteria from a JSON file
- `--fields <fields>` - Comma-separated fields to return from each item

**Examples:**
```bash
# List recent calls
retell transcripts list

# List up to 100 calls
retell transcripts list --limit 100

# Filter by agent environment tag and include total matches
retell transcripts list --include-total \
  --filter '{"agent_tag":{"type":"enum","op":"in","value":["prod"]}}'
```

#### `retell transcripts get <call_id>`

Get detailed information about a specific call.

**Example:**
```bash
retell transcripts get call_abc123
```

#### `retell transcripts analyze <call_id>`

Analyze a call transcript with structured insights including sentiment, performance metrics, and cost breakdown.

**Example:**
```bash
retell transcripts analyze call_abc123
```

### Agents

#### `retell agents list [options]`

List all agents in your account.

**Options:**
- `-l, --limit <number>` - Maximum number of agents to return (default: 100)

**Example:**
```bash
retell agents list
```

#### `retell agents get-root <agent_id>` / `update-root <agent_id>`

Root settings apply across versions. Changing an environment tag can affect traffic immediately, but does not edit a draft or publish a version. Read the root, review the tags, and pass the exact quoted `etag` from that snapshot:

```bash
retell agents get-root agent_abc
retell agents update-root agent_abc --if-match '"revision-from-read"' --tags '{"staging":{"version":3}}'
```

Only named tags and supplied fields change. `version: null` follows latest. `dynamic_variables` replaces the entire map; `null` clears it. A null tag deletes a custom tag, never `prod` or `staging`. Missing ETag (`null`)? Stop. On HTTP 412, read again and reconcile before submitting a new patch. Writes are not retried.

#### `retell agents info <agent_id>`

Get detailed information about a specific agent.

**Example:**
```bash
retell agents info agent_123abc
```

#### `retell agents create [options]`

Create a new agent with the specified configuration.

**Options:**
- `--voice <voice_id>` - Voice ID for the agent (required)
- `--name <name>` - Agent name
- `--llm-id <id>` - Retell LLM ID (creates retell-llm response engine)
- `--flow-id <id>` - Conversation Flow ID (creates conversation-flow response engine)
- `--custom-llm <url>` - Custom LLM WebSocket URL
- `-f, --file <path>` - Full agent config from JSON file (overrides other options)
- `--fields <fields>` - Comma-separated list of fields to return

**Note:** You must specify exactly one of `--llm-id`, `--flow-id`, `--custom-llm`, or `--file`.

**Examples:**
```bash
# Create agent with Retell LLM
retell agents create --voice 11labs-Adrian --llm-id llm_xxx --name "Support Agent"

# Create agent with Conversation Flow
retell agents create --voice 11labs-Adrian --flow-id cf_xxx

# Create agent from JSON config file
retell agents create --file agent-config.json
```

#### Contact memory for phone calls and SMS

Inspect the two settings independently. `enable_read` controls whether the agent uses saved memory in its prompt. `enable_update` controls whether it rewrites memory after a conversation. Turning off reading does not remove contact dynamic variables.

```bash
retell agent get agent_abc --fields agent_id,contact_memory_config
retell agents info agent_abc --fields contact_memory_config.enable_read
retell chat-agents get ca_abc --fields contact_memory_config.enable_update
```

For **existing agents** without a config, these projections show both flags as `false`. Unfiltered detail output keeps the original response. On **creation**, Retell defaults reading to `true` and updating to `false`. To keep both off, include `"contact_memory_config":{"enable_read":false,"enable_update":false}` in the full voice or chat agent creation file. The CLI adds neither flag.

For an [update](https://docs.retellai.com/api-references/update-agent), save `{"contact_memory_config":{"enable_update":false}}` as `memory.json` to disable writing without changing reading. To change reading alone, supply only `enable_read`. Use JSON booleans, not strings or `null`. An empty config changes nothing. Preview a voice update with `retell agent update agent_abc --file memory.json --dry-run`. The preview compares only requested flags. `chat-agents update` accepts the same JSON but has no dry run.

Writing memory requires conversation data storage and is unavailable for payment agents. Chat agents also need `end_chat_after_silence_ms` set.

#### Agent handbooks (`handbook_config`)

[Retell ends support for legacy handbook settings on December 23, 2026](https://docs.retellai.com/deprecation-notice/2026/12-23_legacy_handbook_config). The CLI checks that `handbook_config` and each entry are JSON objects and rejects old names before sending a request, even for `agent update --dry-run`.

- Replace `true` with `{}` to use Retell's prompt, or supply `{"custom_prompt": "Your instructions"}`. For `false`, omit that handbook from the object.
- Rename `default_personality` to `customer_support` and `conversational_personality` to `conversational`. If both names are present, compare their prompts and keep a single entry under the new name. Duplicate keys can silently overwrite a prompt.
- On voice agents, set `"enable_colloquial_model": true` **alongside** `handbook_config` to preserve rewriting when migrating `conversational_personality: true`. Rewriting is independent of the handbooks. An explicit `false` keeps it off.

**Updates replace the entire `handbook_config` object.** Include every handbook you want to keep and preserve its `custom_prompt` exactly, including `""` or `null`. Omit `handbook_config` itself to leave the current configuration unchanged.

Example voice agent update file:

```json
{
  "handbook_config": {
    "conversational": {},
    "speech_normalization": { "custom_prompt": "Read reference numbers one digit at a time." }
  },
  "enable_colloquial_model": true
}
```

Use these fields at the root of `--file` for `agents create` and `agent update`. For `chat-agents create` and `chat-agents update`, use handbooks supported by chat and omit the voice-only rewriting field. For `calls create-phone` and `calls create-web`, put the fields under `agent` in the `--agent-override` file. In a `batch-calls create --tasks` array, use `tasks[i].agent_override.agent`.

#### `retell agents delete <agent_id>`

Delete an agent.

**Example:**
```bash
retell agents delete agent_123abc
```

#### `retell agents versions <agent_id> [options]`

List all versions of an agent.

**Options:**
- `--fields <fields>` - Comma-separated list of fields to return

**Example:**
```bash
retell agents versions agent_123abc
retell agents versions agent_123abc --fields version,is_published
```

#### `retell agents create-version <agent_id> --base-version <n>`

Create a new draft agent version from an existing version.

#### `retell agents delete-version <agent_id> --version <n>`

Delete a specific agent version.

#### `retell agents publish <agent_id> [options]`

Publish a draft agent version. If `--version` is omitted, the CLI publishes the newest unpublished draft.

**Options:**
- `--version <n>` - Draft version to publish
- `--description <text>` - Optional version description
- `--title <text>` - Optional version title for your reference

**Example:**
```bash
retell agents publish agent_123abc --version 15 \
  --title "May production update" --description "Prompt and routing changes"
```

### Prompts

#### Moving a multi-prompt agent to conversation flow

[Retell ended multi-prompt creation on December 15, 2026](https://docs.retellai.com/deprecation-notice/2026/12-15_multi_prompt_agents), including imports and duplication. `llms create --file` rejects populated `states` or `starting_state`. You cannot add a first state to a single-prompt LLM. For new work, use a single prompt or `retell flows create --help`.

You can still edit an existing multi-prompt LLM until February 1, 2027 (the CLI uses midnight UTC). Keep every `states/*.md` file and its name when editing text: `prompts update` copies tools and edges from the matching remote state. Raw `llms update --file` replaces the entire `states` array if supplied; include all states, tools and edges, and check `starting_state`.

1. In the Retell dashboard, choose **Convert to conversation flow** or **Open converted agent**. Manual conversion creates a copy with a **new agent ID**. The CLI never converts an agent or switches phone numbers. Retell plans to migrate remaining agents after editing ends.
2. Inspect both engines. Replace these IDs and version numbers with the values from each agent's `response_engine`, not its agent version. Keep the output private; tool configurations can contain credentials.

```bash
retell agent get agent_original --fields response_engine
retell llms get llm_original --version 3 --fields starting_state,states,general_tools
retell agent get agent_converted --fields response_engine
retell flows get cf_converted --engine-version 1 --fields start_node_id,nodes,tools,components
```

3. Match the starting state to the start node, then check each state's prompt, transition conditions and destinations, and general and state-specific tools against the flow's instructions, edges and tool references. Review conversion warnings and test each route before switching phone numbers or updating integrations that use the old agent ID.
4. Keep the old pull for comparison. Pull the **current target agent** into a new, unused base directory. Reapply text edits to `global_prompt.md` or the appropriate instructions in `nodes.json` without replacing the converted nodes, edge destinations or tool IDs. Preview before writing:

```bash
retell prompts pull agent_converted --output ./fresh-prompts
retell prompts diff agent_converted --source ./fresh-prompts
retell prompts update agent_converted --source ./fresh-prompts --dry-run
```

#### `retell prompts pull <agent_id> [options]`

Download agent prompts to local files in `<dir>/<agent_id>/` (`metadata.json` plus `general_prompt.md`, `begin_message.txt`, and `states/` for Retell LLM agents, or `global_prompt.md` and `nodes.json` for conversation flows).

**Options:**
- `-o, --output <dir>` - Base directory (default: `.retell-prompts`)

**Examples:**
```bash
# Pull to .retell-prompts/agent_123abc/
retell prompts pull agent_123abc

# Pull to ./my-prompts/agent_123abc/
retell prompts pull agent_123abc --output ./my-prompts
```

#### `retell prompts diff <agent_id> [options]`

Show differences between local and remote prompts before applying updates.

**Options:**
- `-s, --source <dir>` - Base directory containing `<agent_id>/` from a previous pull (default: `.retell-prompts`)
- `-f, --fields <fields>` - Comma-separated list of fields to return

**Examples:**
```bash
# Compare local and remote prompts
retell prompts diff agent_123abc

# Use custom source directory
retell prompts diff agent_123abc --source ./custom-prompts

# Show only specific fields
retell prompts diff agent_123abc --fields has_changes,changes.general_prompt
```

**Output:**
```json
{
  "agent_id": "agent_123abc",
  "agent_type": "retell-llm",
  "has_changes": true,
  "changes": {
    "general_prompt": {
      "old": "You are a helpful assistant...",
      "new": "You are a helpful assistant specializing in...",
      "change_type": "modified"
    }
  }
}
```

#### `retell prompts update <agent_id> [options]`

Update agent prompts from the local files written by `prompts pull`.

**Options:**
- `-s, --source <dir>` - Base directory containing `<agent_id>/` from a previous pull (default: `.retell-prompts`)
- `--dry-run` - Preview changes without applying them
- `--force` - Overwrite changed prompts on the same response engine only

If the remote prompts were modified after your last pull (for example, edited in the Retell dashboard), `update` fails with `REMOTE_CHANGED` instead of overwriting them. Run `prompts diff` to compare, `prompts pull` to sync (this overwrites local files), or pass `--force` to overwrite the remote. `--dry-run` reports the conflict as `remote_conflict`. Retell has no compare-and-set, so an edit made in the moment between the check and the write can still be overwritten.

If the engine type changed (`TYPE_MISMATCH`) or its ID changed or is missing (`REMOTE_CHANGED`, reason `resource_changed`), even `--force` and `--dry-run` stop before draft creation. Pull into a **new directory** as shown above; do not edit `metadata.json` to point old files at another engine.

Published versions are never modified. If the agent's latest version is published, `update` first creates a new draft from it and writes your changes there; the output includes `draft_created` and the new `agent_version`. Later updates reuse that draft until you publish again. `--dry-run` reports `would_create_draft: true` without creating anything. Publishing (or creating a draft copy) does not count as a remote change: conflict detection compares the prompt content itself.

**Examples:**
```bash
# Dry run first (recommended)
retell prompts update agent_123abc --dry-run

# Apply changes
retell prompts update agent_123abc

# Use a custom base directory
retell prompts update agent_123abc --source ./my-prompts
```

**Important:** After updating prompts, remember to publish the agent:
```bash
retell agents publish agent_123abc
```

#### `retell agents publish <agent_id> [options]`

Publish a draft agent version. If `--version` is omitted, the CLI publishes the newest unpublished draft.

The legacy `retell agent-publish <agent_id>` alias is still available, but `retell agents publish` is preferred for version-aware workflows.

**Example:**
```bash
retell agents publish agent_123abc --version 15
```

### Agent Configuration

Manage agent-level settings that aren't part of prompts (voice, webhooks, post-call analysis, etc.).

#### `retell agent get <agent_id> [options]`

Get agent configuration including all agent-level settings.

**Options:**
- `--engine-version <number>` - Specific version to retrieve (defaults to latest)
- `--fields <fields>` - Comma-separated list of fields to return

**Examples:**
```bash
# Get full agent config
retell agent get agent_123abc

# Get specific version
retell agent get agent_123abc --engine-version 2

# Get specific fields only
retell agent get agent_123abc --fields agent_name,post_call_analysis_data

# Save config to file for editing
retell agent get agent_123abc > config.json
```

#### `retell agent update <agent_id> [options]`

Update agent configuration from a JSON file. This is useful for updating agent-level fields that aren't accessible through `prompts update`, such as:
- `post_call_analysis_data` - Custom data extraction and system preset analysis fields for calls
- `post_call_analysis_model` - Model for analysis
- Voice settings, language, webhooks, and more

Retell deprecated the old top-level `analysis_summary_prompt`, `analysis_successful_prompt`, and `analysis_user_sentiment_prompt` fields. Use `system-presets` entries inside `post_call_analysis_data` instead.

**Options:**
- `-f, --file <path>` - Path to JSON file containing agent configuration updates (required)
- `--dry-run` - Preview changes without applying them
- `--engine-version <number>` - Specific version to update (defaults to latest draft)

**Example JSON for post-call analysis:**
```json
{
  "post_call_analysis_model": "claude-4.5-sonnet",
  "post_call_analysis_data": [
    {
      "type": "system-presets",
      "name": "call_summary",
      "description": "Summarize the call outcome in 2 sentences."
    },
    {
      "type": "system-presets",
      "name": "call_successful",
      "description": "Determine if the issue was resolved."
    },
    {
      "name": "call_outcome",
      "type": "enum",
      "description": "Result of the call",
      "choices": ["successful", "unsuccessful", "callback_needed"]
    },
    {
      "name": "customer_sentiment",
      "type": "string",
      "description": "Overall customer sentiment"
    }
  ]
}
```

**Examples:**
```bash
# Preview changes first (recommended)
retell agent update agent_123abc --file config.json --dry-run

# Apply changes
retell agent update agent_123abc --file config.json

# Remember to publish after updating
retell agents publish agent_123abc
```

### Tools

Manage agent tools (custom functions, webhooks, etc.). Tools are embedded within Retell LLM and Conversation Flow configurations.

#### `retell tools list <agent_id> [options]`

List all tools configured for an agent.

**Options:**
- `--state <name>` - Filter by state name (Retell LLM only)
- `--component <id>` - Filter by component ID (Conversation Flow only)
- `--fields <fields>` - Comma-separated list of fields to return

**Examples:**
```bash
# List all tools
retell tools list agent_123abc

# Filter by state (Retell LLM)
retell tools list agent_123abc --state greeting

# Show only total count
retell tools list agent_123abc --fields total_count,general_tools
```

#### `retell tools get <agent_id> <tool_name> [options]`

Get detailed information about a specific tool.

**Options:**
- `--state <name>` - State name to search within (Retell LLM only)
- `--component <id>` - Component ID to search within (Conversation Flow only)
- `--fields <fields>` - Comma-separated list of fields to return

**Example:**
```bash
retell tools get agent_123abc lookup_customer
```

#### `retell tools add <agent_id> [options]`

Add a new tool to an agent from a JSON file.

**Options:**
- `-f, --file <path>` - Path to JSON file containing tool definition (required)
- `--state <name>` - Add to specific state (Retell LLM only)
- `--component <id>` - Add to specific component (Conversation Flow only)
- `--dry-run` - Preview changes without applying them

**Example tool.json:**
```json
{
  "name": "lookup_customer",
  "type": "custom",
  "description": "Look up customer information in CRM",
  "url": "https://api.example.com/customers/lookup",
  "method": "POST",
  "speak_after_execution": true,
  "parameters": {
    "type": "object",
    "properties": {
      "phone_number": { "type": "string", "description": "Customer phone" }
    },
    "required": ["phone_number"]
  }
}
```

**Examples:**
```bash
# Add to general tools
retell tools add agent_123abc --file tool.json

# Add to specific state
retell tools add agent_123abc --file tool.json --state booking

# Preview changes first
retell tools add agent_123abc --file tool.json --dry-run
```

#### `retell tools update <agent_id> <tool_name> [options]`

Update an existing tool with a new definition.

**Options:**
- `-f, --file <path>` - Path to JSON file containing updated tool definition (required)
- `--state <name>` - State where tool exists (Retell LLM only)
- `--component <id>` - Component where tool exists (Conversation Flow only)
- `--dry-run` - Preview changes without applying them

**Example:**
```bash
retell tools update agent_123abc lookup_customer --file updated-tool.json
```

#### `retell tools remove <agent_id> <tool_name> [options]`

Remove a tool from an agent.

**Options:**
- `--state <name>` - State where tool exists (Retell LLM only)
- `--component <id>` - Component where tool exists (Conversation Flow only)
- `--dry-run` - Preview changes without applying them

**Examples:**
```bash
# Remove from general tools
retell tools remove agent_123abc lookup_customer

# Remove from specific state
retell tools remove agent_123abc book_cal --state booking

# Preview removal
retell tools remove agent_123abc my_tool --dry-run
```

#### `retell tools export <agent_id> [options]`

Export all tools from an agent to a JSON file.

**Options:**
- `-o, --output <path>` - Output file path (prints to stdout if not specified)

**Examples:**
```bash
# Export to stdout
retell tools export agent_123abc

# Export to file
retell tools export agent_123abc --output tools.json
```

#### `retell tools import <agent_id> [options]`

Import tools from a JSON file to an agent.

**Options:**
- `-f, --file <path>` - Path to JSON file containing tools to import (required)
- `--dry-run` - Preview changes without applying them
- `--replace` - Replace existing tools with same name instead of skipping

**Examples:**
```bash
# Import tools
retell tools import agent_123abc --file tools.json

# Preview import
retell tools import agent_123abc --file tools.json --dry-run

# Replace existing tools
retell tools import agent_123abc --file tools.json --replace
```

**Important:** After modifying tools, remember to publish the agent:
```bash
retell agents publish agent_123abc
```

### Phone Numbers

Manage phone numbers for your Retell AI agents.

#### `retell phone-numbers list [options]`

List all phone numbers in your account.

**Options:**
- `--limit <n>` - Maximum number of phone numbers to return
- `--pagination-key <key>` - Pagination key for the next page
- `--sort-order <order>` - `ascending` or `descending`
- `--fields <fields>` - Comma-separated list of fields to return

**Example:**
```bash
retell phone-numbers list
retell phone-numbers list --limit 25 --sort-order descending
retell phone-numbers list --fields phone_number,nickname,inbound_agents,outbound_agents
```

#### `retell phone-numbers search [options]`

Search numbers your organization already owns, not numbers available for purchase. Use `--query` for a substring of a number, formatted number or nickname. Combine it with `--filter` (JSON or `@path`) or `--filter-file` for other [phone number criteria](https://docs.retellai.com/api-references/list-phone-numbers). Pass the criteria object itself, without a `filter_criteria` wrapper. Filters combine with AND.

```bash
retell phone-numbers search --query Support --limit 25 --sort-order ascending
retell phone-numbers search --filter '{"inbound_agents":[{"agent_id":"agent_123","version":[2]}]}'
retell phone-numbers search --filter '{"sms":{"type":"boolean","op":"eq","value":true}}' --fields phone_number,nickname
```

Each request returns one page (limit 1–1000). When `has_more` is true, repeat the same filters and sort order with `--pagination-key` set to the returned `pagination_key`. `--fields` selects the same item fields as `list` without dropping pagination metadata.

#### `retell phone-numbers get <phone_number> [options]`

Get details of a specific phone number.

**Options:**
- `--fields <fields>` - Comma-separated list of fields to return

**Example:**
```bash
retell phone-numbers get +14157774444
retell phone-numbers get +14157774444 --fields phone_number,inbound_agents,outbound_agents
```

#### `retell phone-numbers import [options]`

Import a phone number from custom telephony (e.g., Twilio, Vonage).

**Options:**
- `--number <number>` - Phone number in E.164 format (required)
- `--termination-uri <uri>` - SIP trunk termination URI (required)
- `--nickname <name>` - Friendly name for reference
- `--inbound-agent <id>` - Agent ID for inbound calls
- `--outbound-agent <id>` - Agent ID for outbound calls
- `--inbound-agents <spec>` - Weighted inbound agents, e.g. `agent_1:0.6,agent_2:0.4` (mutually exclusive with `--inbound-agent`)
- `--outbound-agents <spec>` - Weighted outbound agents (same spec format as `--inbound-agents`)
- `--sip-username <user>` - SIP trunk auth username
- `--sip-password <pass>` - SIP trunk auth password
- `--fields <fields>` - Comma-separated list of fields to return

**Examples:**
```bash
# Basic import
retell phone-numbers import --number +14157774444 --termination-uri someuri.pstn.twilio.com

# Import with nickname and agent assignment
retell phone-numbers import \
  --number +14157774444 \
  --termination-uri someuri.pstn.twilio.com \
  --nickname "Support Line" \
  --inbound-agent agent_123abc

# Import with SIP authentication
retell phone-numbers import \
  --number +14157774444 \
  --termination-uri someuri.pstn.twilio.com \
  --sip-username myuser \
  --sip-password mypass
```

### Field Selection

Reduce output size and token usage by selecting specific fields:

```bash
# Get only call_id and status
retell transcripts list --fields call_id,call_status

# Select nested fields with dot notation
retell transcripts get abc123 --fields metadata.duration,analysis.summary

# Combine with other options
retell agents list --limit 10 --fields agent_id,agent_name
```

**Supported commands:**
- All transcript commands (`list`, `get`, `analyze`)
- All agent commands (`list`, `info`)
- Tools commands (`list`, `get`)

**Features:**
- Dot notation for nested fields (e.g., `metadata.duration`)
- Works with arrays
- Reduces token usage by 50-90% for AI workflows
- Backward compatible (no --fields = full output)

### Raw Output Mode

Get the unmodified API response instead of enriched analysis:

```bash
# Raw API response (useful for debugging)
retell transcripts analyze abc123 --raw

# Combine with field selection for minimal output
retell transcripts analyze abc123 --raw --fields call_id,transcript_object

# Compare raw vs enriched
retell transcripts analyze abc123 --raw > raw.json
retell transcripts analyze abc123 > enriched.json
diff raw.json enriched.json
```

**When to use:**
- Debugging issues with API responses
- When tools expect the official Retell API schema
- Accessing new API fields before CLI enrichment support
- Comparing raw data to enriched output for validation

**Supported commands:**
- `transcripts analyze` - returns the raw [Call Object](https://docs.retellai.com/api-references/retrieve-call) exactly as documented in the Retell API reference

**Note:** The `--raw` flag works seamlessly with `--fields` for precise data extraction. Raw output returns the official Retell API schema, allowing you to access all fields documented in the [API reference](https://docs.retellai.com/api-references/list-calls).

### Hotspot Detection

Identify conversation issues for focused troubleshooting:

```bash
# Find all issues in a call
retell transcripts analyze abc123 --hotspots-only

# Combine with field selection
retell transcripts analyze abc123 --hotspots-only --fields hotspots

# Set custom thresholds
retell transcripts analyze abc123 --hotspots-only --latency-threshold 1500
retell transcripts analyze abc123 --hotspots-only --silence-threshold 3000
```

**Detected issues:**
- **Latency spikes** - When p90 latency exceeds threshold (default: 2000ms)
- **Long silences** - Gaps between turns exceeding threshold (default: 5000ms)
- **Sentiment** - Negative sentiment indicators

**Use cases:**
- Rapid troubleshooting of failed calls
- Prompt iteration and refinement
- Performance monitoring across calls
- AI agent workflow optimization

**Note:** The `--hotspots-only` flag works seamlessly with `--fields` for token efficiency.

### Search Transcripts

Find calls with advanced filtering - no need for jq or grep:

```bash
# Find all error calls
retell transcripts search --status error

# Find calls for specific agent in date range
retell transcripts search \
  --agent-id agent_123 \
  --since 2025-11-01 \
  --until 2025-11-15

# Combine multiple filters
retell transcripts search \
  --status error \
  --agent-id agent_123 \
  --since 2025-11-01 \
  --limit 20

# Use field selection for minimal output
retell transcripts search \
  --status error \
  --fields call_id,call_status,agent_id
```

**Available filters:**
- `--status` - Call status (error, ended, ongoing)
- `--agent-id` - Filter by agent
- `--since` - Calls after date (YYYY-MM-DD or ISO format)
- `--until` - Calls before date (YYYY-MM-DD or ISO format)
- `--limit` - Page size (default: 50)
- `--fields` - Select result fields without removing pagination metadata
- `--include-total` - Request `total` across all matches. `total_count` is the number on this page only.
- `--pagination-key` - When `has_more` is true, repeat the same search with the returned `pagination_key`. Stop when `has_more` is false, even on a full page.

For multiple agents, use `retell transcripts list --filter '{"agent":[{"agent_id":"agent_a"},{"agent_id":"agent_b"}]}'`. Use [v3 criteria](https://docs.retellai.com/api-references/list-calls) directly, not a top-level `agent_id` or `filter_criteria` wrapper. Invalid filters fail before the request.

**AI Agent Workflow Example:**
```bash
# 1. Find a page of recent error calls
retell transcripts search --status error --since 2025-11-08 --fields call_id

# 2. For each call, get hotspots
retell transcripts analyze <call_id> --hotspots-only

# 3. No jq or grep needed - direct JSON parsing!
```

### Calls (ended-call administration)

Call listing and retrieval stay under `transcripts`. This CLI is not intended to initiate outbound calls or drive live-call runtime behavior. Avoid `calls create-phone`, `calls create-web`, `calls register-phone`, and `batch-calls create` in normal assistant workflows unless the account owner explicitly asks for a one-off exception.

Use `calls` for existing-call administration:

```bash
# Update metadata / data storage on an ended call
retell calls update call_abc123 --metadata '{"customer_id":"c_1"}' \
  --data-storage-setting everything_except_pii

# Rerun paid post-call analysis after changing analysis configuration
retell calls rerun-analysis call_abc123

# Delete a call and its data
retell calls delete call_abc123
```

`calls update` accepts `--metadata`, `--custom-attributes`, `--data-storage-setting`, and `--fields`. Retell restricts this endpoint to ended calls. Dynamic-variable changes belong to Retell's live-call API, which this CLI intentionally does not expose.

### Campaigns and enrollments (read-only)

Unlike `batch-calls` (one-off calls), a dialer campaign runs a sequence and tracks each enrollment. The commands below only inspect state.

```bash
retell campaigns list --filter '{"status":{"type":"enum","op":"in","value":["running"]}}' --sort-order descending --fields campaign_id,status
retell campaigns get camp_abc --fields name,sequence
retell campaigns status camp_abc
retell campaign-contacts list camp_abc --sort-order desc --fields campaign_contact_id,stage
retell campaign-contacts get camp_abc enrollment_xyz --fields stage,connected
retell campaign-contacts status camp_abc enrollment_xyz
```

Use `campaign_contact_id` from the enrollment list, **not** `contact_id`. `status` and `--fields` limit displayed output only. The CLI still retrieves full records, which may contain personal data and conversation history. For both lists, repeat the same filters and sort with `--pagination-key <pagination_key>` while `has_more` is true. Enrollment `total` counts all matching records, not just the current page.

**Lifecycle operations not implemented:** The SDK can create a draft only by omitting `schedule_type`; including it can launch the campaign during creation. Creation, editing, duplication, validation, upload-and-launch, number purchases, launch/pause/resume/stop, deletion and stopping individual enrollments are outside these commands.

### Batch Calls

Batch outbound calling is outside this CLI's intended assistant workflow. Do not use `retell batch-calls create` unless the account owner explicitly approves a one-off exception.

### LLMs

```bash
retell llms list --fields llm_id,is_published
retell llms get llm_abc
retell llms create --general-prompt "You are a helpful agent." --model gpt-5.4-mini
retell llms create --s2s-model gpt-realtime-2.1
retell llms create --file my-llm.json
retell llms update llm_abc --file updates.json
retell llms update llm_abc --file updates.json --version 3
retell llms delete llm_abc
```

#### Migrating model settings

[Retell retires legacy fields on January 31, 2027](https://docs.retellai.com/deprecation-notice/2027/01-31_legacy_model_fields). For `llms create`, choose **one** of `--model` (text), `--s2s-model` (speech), or `--file`. Omit model options to keep the API default. For JSON creates and updates, replace `{"model":"gpt-5.4-mini","model_high_priority":true,"model_temperature":0}` with:

```json
{
  "model_config": {
    "type": "cascading",
    "primary": { "model": "gpt-5.4-mini", "tier": "fast" },
    "temperature": 0
  }
}
```

For `s2s_model`, use `{"model_config":{"type":"s2s","primary":{"model":"gpt-realtime-2.1"}}}`. For a flow, replace `model_choice` with the cascading shape above. A node in a flow or reusable component takes just `{"model_config":{"primary":{"model":"gpt-5.4-mini"}}}` without `type`. These shapes also apply inside `agent_override.retell_llm` and `agent_override.conversation_flow`, including batch tasks.

The CLI translates legacy fields in memory, not on disk. `model_ultrafast` maps to tier `ultrafast`; `backup_model` becomes `model_config.backup` (for example, `{"model":"gpt-5.4"}`). Use a single format per object. Mixed formats, competing modes or tiers, and priority flags without a model are rejected before submission. Modern `model_config` objects pass through without added defaults. Retell determines model availability.

#### When to switch models

Translating field names does not change the model you selected. Check [Retell’s deprecation notices](https://docs.retellai.com/deprecation-notice/overview) before migrating a draft.

- **GPT-4.1 and GPT-4.1 mini:** Retell recommends testing and switching **before January 14, 2027**. This is not a hard cutoff. Retell plans limited availability until **April 10, 2027**, when remaining configurations move to `tell-1` and `gpt-5.6-luna`, respectively. Check post-call analysis separately from the conversation model.
- **Speech-to-speech:** On **January 19, 2027**, Retell automatically moves `gpt-realtime` to `gpt-realtime-2.1` and `gpt-realtime-mini` to `gpt-realtime-2.1-mini`.

### Voices

**Fish Audio S1:** At midnight Pacific on **December 30, 2026**, Retell switches `s1` to S3 Pro (`s3-pro`) and routes subsequent `s1` requests to S3 Pro. Keep the same voice ID. Remove S1 emotion tags such as `(happy)` from greetings and prompts. Test a familiar greeting on a draft and compare volume and delivery.

To preview the configuration change, save `{"voice_model":"s3-pro"}` as `voice.json` and run `retell agent update agent_abc --file voice.json --dry-run`. This reads the agent and shows the diff; it does not change the agent or play audio.

```bash
retell voices list --fields voice_id,voice_name,provider
retell voices get voice_abc
retell voices search --search-query "warm female" --voice-provider elevenlabs
retell voices add-resource --provider-voice-id pv_1 --voice-name "Allie"
retell voices clone --voice-name "Dev Clone" --voice-provider elevenlabs --file sample.wav
```

### Knowledge Bases

```bash
# Create a KB with URLs, uploaded files, and custom immutable chunk sizes
retell kb create --name "Support KB" --urls https://docs.example.com \
  --file handbook.pdf --file policies.docx \
  --min-chunk-size 400 --max-chunk-size 2000

# Add more URL, text, or uploaded-file sources
retell kb sources add kb_abc --file updated-policy.pdf

# Submit once, then check status without submitting again
retell kb refresh kb_abc
retell kb get kb_abc --fields status
```

`accepted: true` means Retell accepted the background refresh. `current_status` is a snapshot, not proof this refresh finished. If the read fails, the receipt includes `readback_error` and a null status. Use `kb get` to check again.

Repeat `--file` for up to 25 files per request; each file may be at most 50 MB. Chunk sizes are creation-only: minimum 200–2000, maximum 600–6000, and minimum must be less than maximum.

### Chats

```bash
retell chats create --agent-id agent_xxx
retell chats list --limit 10 --sort-order descending
retell chats list --include-total --filter-file chat-filters.json
retell chats get chat_abc
retell chats complete --chat-id chat_abc --content "What's the status?"
retell chats sms --from-number +14157774444 --to-number +12137774445
retell chats update chat_abc --metadata '{"k":"v"}'
retell chats rerun-analysis chat_abc
retell chats end chat_abc
retell chats delete chat_abc
```

For a retryable message, supply a unique `--idempotency-key` (1–256 characters) on the first attempt and reuse it exactly only when retrying that same message:

```bash
retell chats complete --chat-id chat_abc --content "What's the status?" --idempotency-key ticket-42-message-1
```

Retell prevents duplicate storage of that user message for 24 hours. A retry may still generate another completion. The CLI never generates a key; without one, every request stores a new message.

#### Recording after a human handoff

```bash
retell chats list --is-escalated true --fields chat_id,chat_type,chat_status,is_escalated
retell chats record-message --chat-id chat_abc --role transfer_target --message "I can help." --idempotency-key handoff-1
```

`record-message` stores a `user` or `transfer_target` message, without generating a completion or delivering it. The CLI first checks the ID, channel, status and handoff flag. Only an ongoing, escalated `api_chat` qualifies. It refuses SMS and unknown channels because Retell's recording endpoint can send a text on SMS chats. Reuse a key only for the same message in that chat; Retell remembers successful records for 24 hours. The CLI does not retry the write.

An `escalate_chat` tool or flow node needs a `handoff_message` instruction, not a bare string. For example, use `{"type":"static_text","text":"A teammate will take over."}` for exact wording or `{"type":"prompt","text":"Introduce the human handoff."}` to guide the response.

### Chat Agents

```bash
retell chat-agents list
retell chat-agents create --llm-id llm_abc --name "Support Chat"
retell chat-agents get ca_abc --version 2
retell chat-agents update ca_abc --file updates.json
retell chat-agents versions ca_abc
retell chat-agents create-version ca_abc --base-version 2
retell chat-agents publish ca_abc --version 3 --title "August production"
retell chat-agents delete-version ca_abc --version 2
retell chat-agents delete ca_abc
```

### Phone Numbers (Full CRUD)

```bash
# Purchase a new number
retell phone-numbers create --area-code 415 --nickname "Frontdesk" \
  --inbound-agent agent_xxx

# Update a purchased number (weighted agents + SIP)
retell phone-numbers update +14157774444 \
  --inbound-agents "agent_1:0.6,agent_2:0.4" \
  --nickname "Support"

# Release a number
retell phone-numbers delete +14157774444
```

### Flow Components

```bash
retell flow-components list --limit 25 --sort-order descending
retell flow-components get comp_abc
retell flow-components create --file component.json
retell flow-components update comp_abc --file updates.json
retell flow-components delete comp_abc
```

### Concurrency

```bash
retell concurrency get
retell concurrency get --fields concurrency_limit,current_concurrency
```

### Agent MCP Tools

```bash
retell agents mcp-tools agent_abc --mcp-id mcp_1
retell agents mcp-tools agent_abc --mcp-id mcp_1 --component-id comp_1 --version 3
```

## Common Workflows

### Analyzing Failed Calls

```bash
# List recent calls (look for error status)
retell transcripts list --limit 50 > calls.json

# Filter for failed calls (using jq)
jq '.items[] | select(.call_status == "error")' calls.json

# Analyze each failed call
retell transcripts analyze call_xyz789
```

### Bulk Prompt Updates

```bash
# Pull prompts for all agents
for agent_id in $(retell agents list | jq -r '.[].agent_id'); do
  retell prompts pull $agent_id --output ./prompts
done

# ... edit files under ./prompts/<agent_id>/ ...

# Update all agents
for dir in ./prompts/*/; do
  agent_id=$(basename "$dir")
  # Only publish if the update succeeded (e.g. not refused with REMOTE_CHANGED)
  retell prompts update $agent_id --source ./prompts \
    && retell agents publish $agent_id
done
```

### Daily Performance Monitoring

```bash
#!/bin/bash
# Save as: daily-report.sh

# Get all calls from today
retell transcripts list --limit 100 > today-calls.json

# Analyze each call and save report
for call_id in $(jq -r '.items[].call_id' today-calls.json); do
  retell transcripts analyze $call_id > "analysis-${call_id}.json"
done

# Generate summary report (using jq)
echo "Performance Summary:"
jq -s '[.[] | .performance.latency_p50_ms.e2e] | add / length' analysis-*.json
```

## For AI Agents

**This CLI was specifically designed for AI assistants** to access Retell AI efficiently without the token overhead of MCP servers. All commands output JSON by default, making it perfect for Claude Code, Cursor, Aider, and other AI coding assistants.

### Why This Tool Exists

Traditional MCP (Model Context Protocol) servers can consume significant context windows when working with Retell AI data. This CLI provides a lightweight, token-efficient alternative that:

- **Reduces token usage by 50-90%** with field selection (`--fields`)
- **Provides structured JSON output** for easy parsing
- **Offers hotspot detection** for focused troubleshooting
- **Enables safe prompt updates** with diff and dry-run features
- **Works across all shells** (bash, zsh, fish) for maximum compatibility

### Example AI Workflow

```bash
# AI agent lists all calls and finds issues
retell transcripts list | jq '.items[] | select(.call_status == "error")'

# AI analyzes a problematic call
retell transcripts analyze call_123

# AI pulls current prompts
retell prompts pull agent_456

# AI reads and suggests improvements to prompts
# (Edits .retell-prompts/agent_456/general_prompt.md)

# AI shows what changed
retell prompts diff agent_456

# AI explains the changes and uses dry-run to verify
retell prompts update agent_456 --dry-run

# Apply changes
retell prompts update agent_456
retell agents publish agent_456
```

### Error Format

Every failure — including usage errors like unknown commands, unknown options,
and missing arguments — exits with code `1` and writes JSON to **stderr**.
Successful output is JSON on **stdout**.

```json
{
  "error": "Descriptive error message",
  "code": "ERROR_CODE"
}
```

API errors also include `status` (HTTP status) and `api_message` (Retell's own
message). Usage errors may include `suggestion` (for example, `"agents"` for a
mistyped `agnets`).

**Error codes:**
- `USAGE_ERROR` - Unknown command/option or missing argument
- `VALIDATION_ERROR` - Invalid flag value or input
- `NO_CONFIG` / `INVALID_CONFIG` / `INVALID_JSON` - Missing or unreadable credentials config
- `AUTH_ERROR` - Invalid API key
- `PERMISSION_DENIED` - API key lacks permission
- `NOT_FOUND` - Resource not found
- `BAD_REQUEST` / `API_ERROR` - Request rejected by the Retell API
- `RATE_LIMIT` - Rate limited; retry later
- `SERVER_ERROR` / `CONNECTION_ERROR` / `TIMEOUT_ERROR` - Transient; retry later
- `CUSTOM_LLM_ERROR` - Cannot manage custom LLM agents
- `TYPE_MISMATCH` - Prompt file type doesn't match agent type

### Compact Output for Agents

Pass `--compact` (or set `RETELL_OUTPUT=compact`) to emit single-line JSON on
stdout and stderr. This saves tokens when an AI agent consumes the output:

```bash
retell --compact agents list --fields agent_id,agent_name
RETELL_OUTPUT=compact retell transcripts list --limit 5
```

## Troubleshooting

### "API key is missing or invalid"

**Solution:**
1. Run `retell login` to set up authentication
2. Or set `RETELL_API_KEY` environment variable
3. Verify your API key in the [Retell dashboard](https://app.retellai.com)

### "Cannot manage custom LLM agents"

**Cause:** Custom LLM agents use external WebSocket connections and cannot be managed via the API.

**Solution:** Use the [Retell dashboard](https://app.retellai.com) to manage custom LLM agents.

### "Type mismatch" error

**Cause:** The prompt file type must match the agent's response engine type.

**Solution:** Check your agent type:
```bash
retell agents info <agent_id> | jq '.response_engine.type'
```

Ensure your prompt file has the correct type:
- `retell-llm` - For Retell LLM agents
- `conversation-flow` - For Conversation Flow agents

### Permission denied on config file

**Cause:** The CLI creates `.retellrc.json` with restricted permissions (0600) for security.

**Solution:** Check file ownership and permissions:
```bash
ls -la .retellrc.json
# Should show: -rw------- (readable/writable by owner only)
```

### Command not found after installation

**Solution:** Ensure npm global bin directory is in your PATH:
```bash
npm config get prefix
# Add this path to your PATH environment variable
```

For npm global installs:
```bash
export PATH="$(npm config get prefix)/bin:$PATH"
```

## Development

Want to contribute or run the CLI locally? See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup and guidelines.

```bash
# Clone the repository
git clone https://github.com/awccom/retell-cli.git
cd retell-cli

# Install dependencies
npm ci

# Build
npm run build

# Run tests
npm test

# Optional: live end-to-end test against a real Retell account.
# Creates throwaway agents/LLMs/flows named retell-cli-e2e-* and deletes them
# afterwards. Skipped unless RETELL_E2E_API_KEY is set.
RETELL_E2E_API_KEY=key_... npm run test:e2e

# Link for local development
npm link
retell --version
```

## Shell Compatibility

The Retell CLI is fully compatible with:
- **Bash** (GNU Bash 5.x)
- **Zsh** (5.x)
- **Fish** (3.x)

See [docs/shell-compatibility.md](docs/shell-compatibility.md) for detailed test results.

## Contributing

Contributions are welcome! Please see [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

## License

MIT License - see [LICENSE](LICENSE) for details.

## Resources

- [Documentation](https://docs.retellai.com)
- [User Guide](docs/user-guide.md)
- [GitHub Issues](https://github.com/awccom/retell-cli/issues)
- [Retell AI Dashboard](https://app.retellai.com)
- [Retell AI API Docs](https://docs.retellai.com/api-references/overview)

## Support

If you encounter any issues or have questions:

1. Check the [Troubleshooting](#troubleshooting) section
2. Review the [User Guide](docs/user-guide.md)
3. Search [existing issues](https://github.com/awccom/retell-cli/issues)
4. Open a [new issue](https://github.com/awccom/retell-cli/issues/new)

---

Built by the community for AI-assisted Retell AI development. Not affiliated with or endorsed by Retell AI.
