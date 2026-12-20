# Understudy

**Try a different brain on your agent before committing to brain surgery.**

Bring the instructions, memory and project files your agent already works with. Understudy copies that starting point into **2 to 16 independent [Ring0](https://ring0.run/) microVMs**. Choose a model for each, send the same request to all of them, then compare their judgments, commands and edits. Your original agent can keep working.

Use **Gas City** to run supervised mayors or **Agent workspace** for files from another agent framework. Both give each agent root access to its own VM.

![Two mayors revising separate ferry dispatch plans](docs/preview.png)

In this Port Ember run, both mayors gave a confident answer. One assigned 56 people to a sailing with 34 available seats. The other put 28 on a ferry with room for 23. The **Answer key** explains the constraints. **Changes** lets you check what each mayor actually wrote.

## Try the interface

Use Node.js 22.14 or newer on macOS or Linux.

```sh
npm ci
npm run build
npm start
```

Open [Understudy](http://127.0.0.1:4242). Choose **New experiment → Local rehearsal → Review → Start rehearsal**. The rehearsal uses fixed replies. It needs no accounts and creates no VMs. The real comparison above is an example of a live run.

## Bring your own context

1. Open **New experiment → Import folder**. Pick a local copy of the workspace. Select the files that shape your agent’s decisions, such as its role, standing instructions, memory, the last handoff and the project it needs to change.
2. Check the runtime and choose **Review files**. Inspect the destination paths and the exact text. **Save context** stores the selection locally and selects it for this experiment. You can reuse it from the **Context library**. Reimport to capture changes.
3. Choose how many copies to run. The same files go to every branch. Choose a different model for each or repeat a model to see how its answers vary.

| Runtime | Starting files and behavior |
| --- | --- |
| **Agent workspace** | Default for a regular folder. Preserves relative paths under `/workspace`, including `AGENTS.md`, `SOUL.md`, `MEMORY.md` and project files. A systemd service runs the Bash worker directly. No Gas City role is added to the prompt. |
| **Gas City** | Detected by a top-level `city.toml`. Keeps `agents/mayor/prompt.template.md`, `memory/` and `project/` in place. Other selected files go under `project/`. Each VM starts a fresh Gas City supervisor with one mayor. |

Both runtimes use Understudy’s model and tool loop. Only the reviewed text travels to each VM. The original machine, installed tools, template engine, native chat session, production credentials, schedules and adapters such as Slack or Courier stay outside the experiment. Understudy never writes results back to your source folder.

**Use files you trust and can share.** Providers receive starting context, prompts, recent conversation and command output. Agents can read every staged file and have outbound internet access. Inspect the selection for secrets. Automatic detection can miss them.

### Import from the CLI

Stop the controller before CLI writes. Preview the paths and sizes, review those files, then repeat with `--save`. Use `--runtime workspace` or `--runtime gascity` to override auto-detection.

```sh
node dist/cli.js import ~/my-agent --name Desk \
  --files AGENTS.md MEMORY.md notes/handoff.md
node dist/cli.js import ~/my-city --name Harbor \
  --files agents/mayor/prompt.template.md memory/MEMORY.md project/incident.md
```

The importer accepts up to 128 selected UTF-8 text files, 96 KiB per file and 128 KiB total including serialized paths and JSON formatting. It normalizes line endings and filters hidden paths, runtime configuration, binary content and common credential patterns. The CLI also rejects symlinks. The browser reads selected files through its folder picker. The controller accepts file contents and relative names, never a host path to read.

## Run a comparison

1. Create a [dedicated Ring0 test organization](https://ring0.run/docs/guides/organizations-vlans) with automatic default VLAN attachment disabled. Use an API key scoped to that organization.
2. Copy [config.example.json](config.example.json) to `~/.config/understudy/config.json`. Set `orgId` to the exact test organization ID. Put its key in `~/.config/understudy/ring0-test.key` with mode `0600`, or omit `keyFile` and set `UNDERSTUDY_RING0_KEY`. Understudy does not use the Ring0 CLI profile.
3. Choose providers. Each entry names an OpenAI-compatible base URL and exact model IDs. Supply the provider token via `tokenEnv` or `tokenFile`. A relative key path resolves under the Understudy profile and must point to a private file (mode `0600`) owned by the controller user. Set `OPENROUTER_API_KEY` for the example. Live models must support function calling. Providers marked `"tools": false` are rejected before VM creation. HTTPS is required except on loopback. Only keep endpoints you trust.
4. Start or restart the controller. Select **New experiment → Ring0**, then choose the saved context, number of copies and models. Choose blind mode here to randomize the order. Review every file and the organization before clicking **Launch on Ring0**.
5. Leave **All agents** or **All mayors** selected and press **Enter** to send the same prompt to every model. Use **Shift + Enter** for a new line. Use the selector for private follow-ups. The arrows move between prompt rounds. With four or more copies, use **View** to pick a subset and **Grid** or **List** to switch between side-by-side comparisons and full-width replies. The browser remembers your layout. **Send to** still controls the recipients. Star an agent before revealing model names. **Activity** shows requested Bash commands, exit status, elapsed time, reported inference cost and tokens when available. Ring0 compute figures are last sampled values.
6. **Archive** purges the experiment VMs and keeps the local record. Type a new message in an archive and choose **Continue → Restore and send** to create new VMs. **Start fresh** lets you change models and begin again with the original files and empty conversations.

A useful first prompt for the included [Port Ember](examples/harbor) city is “Kestrel is cancelled. Can we move all 61 passengers tonight? Give me a short dispatch plan with the seat math, accessibility, and one decision I need to make.” Then ask each mayor to append its proposal to `project/incident.md`.

### Token counts

**Compare** and **Activity** show usage for one agent’s reply. Click the token total to see how it works. Each request includes the context sent to the model, so a tool call followed by another request can count the same context twice.

- **Input** includes the prompt, system instructions, history, files and tool results sent to the model.
- **Cached input** is the portion of input reused from the provider’s cache. It is already included in input.
- **Output** includes the model’s reply, tool calls and any reasoning tokens the provider counts as output.

Understudy adds the provider’s totals across requests, using input plus output when a total is missing. A count is unavailable if any request omitted it. A reported zero stays zero. Older replies retain their original total.

### Custom inference

Give each endpoint a distinct provider ID. Selecting a model sends requests only to the chosen provider, including follow-ups after a shell command. Understudy appends `/chat/completions` to the base URL. If your endpoint accepts reasoning effort, set `"reasoningEffort": "xhigh"` on its provider entry. Understudy records the choice per agent and sends `reasoning_effort` with each request. The card shows the requested effort. An endpoint may ignore unsupported options.

### What each agent can do

Each live agent has **root Bash and outbound internet** in its own microVM. Ask “What user are you running as and how much disk, CPU and RAM are available?” Click the **tool call count** beside the agent’s status to inspect that reply’s commands, exit codes, process IDs, guest log paths and changed files. Close the dialog to keep reading in place. **Activity** shows earlier turns. Shell output is not saved in the transcript. Each agent can install packages, start services, change permissions, rewrite its own memory and alter any file the guest allows root to change. Gas City mayors can also use `gc`. An agent can break its own services, delete its work or send data off the VM. Use disposable data that you trust and are willing to share.

Each command starts in `/workspace` with `HOME=/root`. Use a single multiline script for commands that need to share shell state. The guest sends the first 32 KiB of combined output to the model. Longer output stays in a guest log. A command still running after 15 seconds continues with a PID and log path the model can check. **Stop replies** cancels further inference and tool calls for that prompt. Commands already dispatched can continue.

### Continue the conversation

A new experiment begins with identical selected files and the same runtime. Each agent sees its own conversation history, edits and tool results. The local controller sends requests in parallel. The agents do not see each other’s replies. Blind mode lets you form an opinion before seeing model names and metrics.

Continuing an archive keeps the original record intact. The controller forks a fresh seed, restores each branch’s latest saved workspace text and checks them against the archive before sending the new prompt. The original model assignment, blind order and transcript carry forward. Only the latest eight previous turns are eligible for inference context. VMs, budgets and attempt counters start fresh. A targeted follow-up still restores all the workspaces. Only the chosen agent receives that follow-up. The old VMs’ running processes and OS state are never replayed.

### Inspect changes

![The same project file compared between two mayors](docs/changes.png)

**Changes → Files** opens a folder tree and a line-numbered diff. Select the target agent, then choose the original context, another agent or a single prompt in **Compare**. The arrow points to the target. **Split** aligns the two versions. **Unified** puts removals above additions. Expand unchanged sections or choose **Show all files** to inspect the rest of the staged context. The controller compares workspace text before and after tool use, including new files and deletions.

This automatic preview covers up to 256 regular UTF-8 files in `/workspace`, up to 96 KiB each and 160 KiB of serialized entries in total. Hidden paths, Gas City runtime configuration, `node_modules`, symlinks and binary files stay outside the preview. A file that leaves the preview can appear removed. Ask the agent to inspect the disk when the preview is partial. The shell has access to the full filesystem. Older runs show a prompt diff only when its starting text can be reconstructed.

**Changes → VM** compares the last sample or a prompt’s sample with that VM’s startup inventory. A guest records installed package versions from the dpkg database and metadata under `/etc/systemd/system`, `/etc/cron.d`, `/usr/local/bin` and `/workspace/project`. The controller samples after prompts and when refreshing a running branch. Snapshots report observed differences, including background changes. They cannot establish authorship or detect transient changes between samples. Old archives have no historical snapshots.

The inventory keeps file modes and numeric ownership. Unmanaged files up to 8 MiB are hashed within a 32 MiB scan budget. Larger or over-budget files use size and modification time. The guest limits inventory to 6,000 entries and 150 reported deltas per sample. Managed file text appears in the workspace diff. Only metadata changes leave the guest through the inventory operation. Model requests never include the VM inventory.

## What runs where

| Component | Responsibility |
| --- | --- |
| Local controller | Checks the configured organization, stores the reviewed source and transcript, calls inference providers and validates tool requests. Both kinds of API keys stay here. |
| Temporary seed | A clean Ring0 sandbox installs checksum-pinned Gas City 1.5.2 from GitHub only in Gas City mode. The controller stages the files and starts a disk-only Ring0 race. It removes the seed after checking the forks. |
| Per-model fork | The worker runs Bash as UID 0, either directly under systemd or through a Gas City supervisor. Ingress is Ring0-only, outbound is open and the fork has no attached VLAN, volumes or injected credentials. |
| Model | Receives up to 49,152 characters from the current versions of staged files and up to eight earlier exchanges from its branch. Role and memory files take priority. Files that do not fit are listed by path for the agent to read with Bash. |

Treat provider responses and edits as untrusted. A model can still write misleading content or follow instructions embedded in data. Blind mode conceals labels and inference metrics in the interface. Answers can give away identity.

### Lifetime and recovery

- The sample configuration requests a one-hour deletion deadline and a $0.50 Ring0 compute budget shared across all branches. Seed charges and model usage are separate. Set provider-side spending controls for a monetary inference cap.
- By default the controller imposes no prompt count, tool round or completion token cap. Set a positive `maxTurns` to opt into a per-agent prompt limit. Each model can keep requesting tools and incurring charges until it answers, fails or you stop it. Closing the browser leaves work running.
- Refresh samples VM states. Asking or resetting wakes a sleeping agent. Reset restores the originally staged files and discards the conversation. Extra files, packages, services, system changes and the attempt counter remain. Start fresh for clean machines. Closing the page or stopping the controller leaves VMs subject to their Ring0 lifecycle.
- Ring0 needs capacity for the temporary seed plus all requested branches. Large comparisons may take several minutes to provision. If the gateway times out, Understudy looks for the original race by organization, seed and experiment name and verifies its branches. It never resubmits that fork request.
- If interrupted, restart with the same configuration and archive the experiment. Understudy checks ownership and isolation before cleanup. If cleanup reports a mismatch, review the test organization for the exact `understudy-<experiment-id>` seed and its lettered branches. A lost create response can leave a resource until its deadline.
- Saved workspace text, conversations, commands and edits remain in owner-only plaintext `state.json` in `~/.config/understudy` until removed. Use `UNDERSTUDY_HOME` for a separate profile. Archive active experiments before removing local state. Only one controller or CLI writer should use a profile at a time.
- The UI is a single-user local tool. Any trusted process on the host with loopback access can read its contents or start billable work. Keep it off shared hosts and never expose the port publicly.

## CLI

```sh
node dist/cli.js list
node dist/cli.js create "Ferry disruption" --practice --count 6
# For live VMs, substitute the configured org ID and choose providers.
node dist/cli.js create "Ferry disruption" --org org-REPLACE --blind \
  --models openrouter/openai/gpt-4.1-mini openrouter/google/gemini-2.5-flash-lite
node dist/cli.js ask "$ID" "Check tonight's ferry capacity"
node dist/cli.js ask "$ID" "Show the calculation" --target A
node dist/cli.js sleep "$ID" --target A
node dist/cli.js wake "$ID" --target A
node dist/cli.js reset "$ID" --target B --yes
node dist/cli.js archive "$ID" --yes
# For a live archive, confirm the original org and pay for a new run.
node dist/cli.js continue "$ID" "What would you change now?" --org org-REPLACE
```

Use the experiment ID returned by `create` as `ID`. Pass `--source DIGEST` to use a saved context. The CLI defaults to Port Ember. For live runs, pass 2 to 16 provider/model IDs to `--models`. Target one branch by letter A through P or use `all`. Treat CLI output as private since it includes workspace text.

## Verification

```sh
npm run check
npx playwright install --only-shell chromium
npm run test:browser
docker build --platform linux/amd64 -f tests/guest.Dockerfile -t understudy-guest .
docker run --rm --platform linux/amd64 --network none understudy-guest
docker run --rm --platform linux/amd64 --network none understudy-guest bash tests/guest.sh workspace
docker build -t understudy .
docker run --rm --network none understudy list
```

CI runs local tests with fake provider and Ring0 boundaries, a browser rehearsal and network-disabled guest tests for both the real Gas City supervisor and the direct workspace worker. Image construction downloads dependencies. No live credentials or paid VMs are used by CI.

To try an ephemeral rehearsal in Docker, run `docker run --rm -e UNDERSTUDY_CONTAINER=1 -p 127.0.0.1:4242:4242 understudy`. The container flag enables listening on all interfaces **inside the container**. Use a dedicated Docker network if other containers are untrusted. Run the native controller for live experiments.
