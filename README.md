# Understudy

**Try a different brain on your agent before committing to brain surgery.**

Understudy runs two to four Gas City mayors side by side. Each gets the same starting files, its own [Ring0](https://ring0.run/) microVM and the model you choose. Send one prompt to all of them, follow up with any mayor and compare their replies and file changes.

![Two mayors revising separate ferry dispatch plans](docs/preview.png)

In this fictional case, both mayors gave a confident answer. One assigned 56 people to a sailing with 34 available seats. The other put 28 on a ferry with room for 23. The **Answer key** explains the constraints. **Changes** lets you check what each mayor actually wrote.

## Try the interface

Use Node.js 22.14 or newer on macOS or Linux.

```sh
npm ci
npm run build
npm start
```

Open [Understudy](http://127.0.0.1:4242). Choose **New experiment → Local rehearsal → Review → Start rehearsal**. The rehearsal uses fixed replies. It needs no accounts and creates no VMs. The real comparison above is an example of a live run.

## Run a comparison

1. Create a [dedicated Ring0 test organization](https://ring0.run/docs/guides/organizations-vlans) with automatic default VLAN attachment disabled. Use an API key scoped to that organization.
2. Copy [config.example.json](config.example.json) to `~/.config/understudy/config.json`. Set `orgId` to the exact test organization ID. Put its key in `~/.config/understudy/ring0-test.key` with mode `0600`, or omit `keyFile` and set `UNDERSTUDY_RING0_KEY`. Understudy does not use the Ring0 CLI profile.
3. Choose providers. Each entry names an OpenAI-compatible base URL and exact model IDs. Supply the provider token via `tokenEnv` or `tokenFile`. A relative key path resolves under the Understudy profile and must point to a private file (mode `0600`) owned by the controller user. Set `OPENROUTER_API_KEY` for the example. Live models must support function calling. Providers marked `"tools": false` are rejected before VM creation. HTTPS is required except on loopback. Only keep endpoints you trust.
4. Start or restart the controller. Select **New experiment → Ring0**, then choose the city and models. Choose blind mode here to randomize the order. Review every file and the organization before clicking **Launch on Ring0**.
5. Leave **All mayors** selected and press **Enter** to send the same prompt to every model. Use **Shift + Enter** for a new line. Use the selector for private follow-ups. The arrows move between prompt rounds. Star a mayor before revealing model names. **Activity** shows requested Bash commands, exit status, elapsed time, reported inference cost and tokens when available. Ring0 compute figures are last sampled values.
6. **Archive** purges the experiment VMs and keeps the local record. Type a new message in an archive and choose **Continue → Restore and send** to create new VMs. **Start fresh** lets you change models and begin again with the original files and empty conversations.

A useful first prompt for the included [Port Ember](examples/harbor) city is “Kestrel is cancelled. Can we move all 61 passengers tonight? Give me a short dispatch plan with the seat math, accessibility, and one decision I need to make.” Then ask each mayor to append its proposal to `project/incident.md`.

### Custom inference

Give each endpoint a distinct provider ID. Selecting a model sends requests only to the chosen provider, including follow-ups after a shell command. Understudy appends `/chat/completions` to the base URL. If your endpoint accepts reasoning effort, set `"reasoningEffort": "xhigh"` on its provider entry. Understudy records the choice per mayor and sends `reasoning_effort` with each request. The card shows the requested effort. An endpoint may ignore unsupported options.

### What the mayor can do

Each live mayor has **root Bash and outbound internet** in its own microVM. Ask “What user are you running as, how much disk, CPU and RAM are available, and is your Gas City supervisor healthy?” Then open **Activity** and expand the shell commands. A mayor can use `gc`, install packages, start services, change permissions, rewrite its own memory and alter any file the guest allows root to change. It can also break its own supervisor, delete its work or send data off the VM. Use disposable data that you trust and are willing to share.

Each command starts in `/workspace` with `HOME=/root`. Use a single multiline script for commands that need to share shell state. The guest sends the first 32 KiB of combined output to the model. Longer output stays in a guest log. A command still running after 15 seconds continues with a PID and log path the model can check. **Stop replies** cancels further inference and tool calls for that prompt. Commands already dispatched can continue.

### Continue the conversation

A new experiment begins with identical selected files and the same custom Gas City harness. Each mayor sees its own conversation history, edits and tool results. The local controller sends requests in parallel. The mayors do not see each other’s replies. Blind mode lets you form an opinion before seeing model names and metrics.

Continuing an archive keeps the original record intact. The controller forks a fresh seed, restores each branch’s latest saved workspace text and checks them against the archive before sending the new prompt. The original model assignment, blind order and transcript carry forward. Only the latest eight previous turns are eligible for inference context. VMs, budgets and attempt counters start fresh. A targeted follow-up still restores all the workspaces. Only the chosen mayor receives that follow-up. The old VMs’ running processes and OS state are never replayed.

### Inspect changes

![The same project file compared between two mayors](docs/changes.png)

**Changes → Files** opens a folder tree and a line-numbered diff. Select the target mayor, then choose the original city, another mayor or a single prompt in **Compare**. The arrow points to the target. **Split** aligns the two versions. **Unified** puts removals above additions. Expand unchanged sections or choose **Show all files** to inspect the rest of the staged city. The controller compares workspace text before and after tool use, including new files and deletions.

This automatic preview covers up to 256 regular UTF-8 files in `/workspace`, up to 96 KiB each and 160 KiB of serialized entries in total. Hidden paths, Gas City runtime configuration, `node_modules`, symlinks and binary files stay outside the preview. A file that leaves the preview can appear removed. Ask the mayor to inspect the disk when the preview is partial. The shell has access to the full filesystem. Older runs show a prompt diff only when its starting text can be reconstructed.

**Changes → VM** compares the last sample or a prompt’s sample with that VM’s startup inventory. A guest records installed package versions from the dpkg database and metadata under `/etc/systemd/system`, `/etc/cron.d`, `/usr/local/bin` and `/workspace/project`. The controller samples after prompts and when refreshing a running branch. Snapshots report observed differences, including background changes. They cannot establish authorship or detect transient changes between samples. Old archives have no historical snapshots.

The inventory keeps file modes and numeric ownership. Unmanaged files up to 8 MiB are hashed within a 32 MiB scan budget. Larger or over-budget files use size and modification time. The guest limits inventory to 6,000 entries and 150 reported deltas per sample. Managed file text appears in the workspace diff. Only metadata changes leave the guest through the inventory operation. Model requests never include the VM inventory.

### Bring your own context

Start from a local, sanitized copy containing a regular `city.toml`. Stop the controller before any CLI writes. Preview your selection, inspect the source files and repeat the command with `--save` to stage them locally. Restart the UI to see the result in **City library**.

```sh
node dist/cli.js import ~/my-city --name Harbor \
  --files agents/mayor/prompt.template.md memory/MEMORY.md project/incident.md
```

Only explicitly selected text is copied. The mayor template and `memory/` keep their paths and are writable in each VM. Other files map under `project/`. The importer rejects symlinks, dot paths, the original city configuration, common secret patterns, files over 16 KiB and selections over 40 files or 48 KiB of serialized data. It normalizes line endings. Secret detection is a heuristic. **Review the contents yourself. Each selected provider receives context from those files, prompts, recent history and shell results for its branch.**

This version compares models using a common harness. It does not take an image of your original VM, resume a native agent session, render template directives, import installed tools or run the city's original adapters. No live Slack, Courier, cron jobs, mounted volumes or production credentials are needed. There is no promotion or write-back operation.

## What runs where

| Component | Responsibility |
| --- | --- |
| Local controller | Checks the configured organization, stores the reviewed source and transcript, calls inference providers and validates tool requests. Both kinds of API keys stay here. |
| Temporary seed | A clean Ring0 sandbox downloads a checksum-pinned Gas City 1.5.2 release from GitHub. The controller stages the files and starts a disk-only Ring0 race. It removes the seed after checking the forks. |
| Per-model fork | Gas City supervises an always-on mayor using the subprocess runtime and a file-backed bead store. The mayor runs Bash as UID 0. Ingress is Ring0-only, outbound is open and the fork has no attached VLAN, volumes or injected credentials. |
| Model | Receives up to 49,152 characters from the current versions of staged files and up to eight earlier exchanges from its branch. The model can inspect other files and run arbitrary guest commands through the Bash tool. |

Treat provider responses and edits as untrusted. A model can still write misleading content or follow instructions embedded in data. Blind mode conceals labels and inference metrics in the interface. Answers can give away identity.

### Lifetime and recovery

- The sample configuration requests a one-hour deletion deadline and a $0.50 Ring0 branch compute budget per experiment. Seed charges and model usage are separate. Set provider-side spending controls for a monetary inference cap.
- By default the controller imposes no prompt count, tool round or completion token cap. Set a positive `maxTurns` to opt into a per-mayor prompt limit. Each model can keep requesting tools and incurring charges until it answers, fails or you stop it. Closing the browser leaves work running.
- Refresh samples VM states. Asking or resetting wakes a sleeping mayor. Reset restores the originally staged files and discards the conversation. Extra files, packages, services, system changes and the attempt counter remain. Start fresh for clean machines. Closing the page or stopping the controller leaves VMs subject to their Ring0 lifecycle.
- If interrupted, restart with the same configuration and archive the experiment. Understudy checks ownership and isolation before cleanup. If cleanup reports a mismatch, review the test organization for the exact `understudy-<experiment-id>` seed and its lettered branches. A lost create response can leave a resource until its deadline.
- Saved workspace text, conversations, commands and edits remain in owner-only plaintext `state.json` in `~/.config/understudy` until removed. Use `UNDERSTUDY_HOME` for a separate profile. Archive active experiments before removing local state. Only one controller or CLI writer should use a profile at a time.
- The UI is a single-user local tool. Any trusted process on the host with loopback access can read its contents or start billable work. Keep it off shared hosts and never expose the port publicly.

## CLI

```sh
node dist/cli.js list
node dist/cli.js create "Ferry disruption" --practice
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

Use the experiment ID returned by `create` as `ID`. Pass `--source DIGEST` to use a staged city. Treat CLI output as private since it includes workspace text.

## Verification

```sh
npm run check
npx playwright install --only-shell chromium
npm run test:browser
docker build --platform linux/amd64 -f tests/guest.Dockerfile -t understudy-guest .
docker run --rm --platform linux/amd64 --network none understudy-guest
docker build -t understudy .
docker run --rm --network none understudy list
```

CI runs local tests with fake provider and Ring0 boundaries, a browser rehearsal and a network-disabled guest test using the real Gas City supervisor. Image construction downloads dependencies. No live credentials or paid VMs are used by CI.

To try an ephemeral rehearsal in Docker, run `docker run --rm -e UNDERSTUDY_CONTAINER=1 -p 127.0.0.1:4242:4242 understudy`. The container flag enables listening on all interfaces **inside the container**. Use a dedicated Docker network if other containers are untrusted. Run the native controller for live experiments.
