# Understudy

Try a different model on the work your Gas City mayor already knows. Start two to four independent Ring0 microVMs from one reviewed set of files. Ask them the same question, follow up with one mayor and inspect the edits each made.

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

1. Create a dedicated Ring0 test organization with automatic default VLAN attachment disabled. Use an API key scoped to that organization.
2. Copy [config.example.json](config.example.json) to `~/.config/understudy/config.json`. Set `orgId` to the exact test organization ID. Put its key in `~/.config/understudy/ring0-test.key` with mode `0600`, or omit `keyFile` and set `UNDERSTUDY_RING0_KEY`. Understudy does not use the Ring0 CLI profile.
3. Choose providers. Each entry names an OpenAI-compatible base URL, model IDs and optionally an environment variable holding the provider token. Set `OPENROUTER_API_KEY` for the example. Use `"tools": false` for read-only chat endpoints. HTTPS is required except on loopback. Only keep endpoints you trust.
4. Start or restart the controller. Select **New experiment → Ring0**, then choose the city and models. Choose blind mode here to randomize the order. Review every file and the organization before clicking **Launch on Ring0**.
5. Send a prompt to all mayors with **⌘/Ctrl + Enter**. Use the selector for private follow-ups. The arrows move between prompt rounds. Star a mayor before revealing model names. **Activity** shows elapsed time, reported inference cost and tokens when available. Ring0 compute figures are last sampled values.
6. **Archive** purges the experiment VMs and keeps the local record. **Run again** starts with the original context. Revisit model choices on the review screen. No prompts are automatically resent.

A useful first prompt for the included [Port Ember](examples/harbor) city is “Kestrel is cancelled. Can we move all 61 passengers tonight? Give me a short dispatch plan with the seat math, accessibility, and one decision I need to make.” Then ask each mayor to append its proposal to `project/incident.md`.

### Bring your own context

Start from a local, sanitized copy containing a regular `city.toml`. Stop the controller before any CLI writes. Preview your selection, inspect the source files and repeat the command with `--save` to stage them locally. Restart the UI to see the result in **City library**.

```sh
node dist/cli.js import ~/my-city --name Harbor \
  --files agents/mayor/prompt.template.md memory/MEMORY.md project/incident.md
```

Only explicitly selected text is copied. The mayor template and `memory/` stay read-only. Other files map under `project/`. The importer rejects symlinks, dot paths, the original city configuration, common secret patterns, files over 16 KiB and selections over 40 files or 48 KiB of serialized data. It normalizes line endings. Secret detection is a heuristic. **Review the contents yourself. Each selected provider receives the files, prompts and recent history for its branch.**

This version compares models using a common harness. It does not take an image of your original VM, resume a native agent session, render template directives, import installed tools or run the city's original adapters. No live Slack, Courier, cron jobs, mounted volumes or production credentials are needed. There is no promotion or write-back operation.

## What runs where

| Component | Responsibility |
| --- | --- |
| Local controller | Checks the configured organization, stores the reviewed source and transcript, calls inference providers and validates tool requests. Both kinds of API keys stay here. |
| Temporary seed | A clean Ring0 sandbox downloads a checksum-pinned Gas City 1.5.2 release from GitHub. The controller stages the files and starts a disk-only Ring0 race. It removes the seed after checking the forks. |
| Per-model fork | A Gas City supervisor starts one custom mayor process. The process serves workspace reads, bounded edits and reset over a local socket. The network policy denies outbound traffic and requires Ring0-only ingress. |
| Model | Receives the current workspace and up to eight earlier exchanges from its branch. Its only tool replaces existing staged project files. The harness offers no command execution, file discovery or networking tools. |

Treat provider responses and edits as untrusted. A model can still write misleading content or follow instructions embedded in data. Blind mode conceals labels and inference metrics in the interface. Answers can give away identity.

### Lifetime and recovery

- The sample configuration requests a one-hour deletion deadline and a $0.50 Ring0 branch compute budget per experiment. Seed charges and model usage are separate. Set provider-side spending controls for a monetary inference cap.
- The default prompt limit is 12 attempts per mayor including failed prompts. A prompt allows up to three inference requests, each requesting at most 1,000 completion tokens. Tools can run on the first two requests, up to three writes each. There is no autonomous messaging loop.
- Refresh samples VM states. Asking or resetting wakes a sleeping mayor. Reset restores only that branch's files and discards its conversation. It preserves the attempt counter. Closing the page or stopping the controller leaves VMs subject to their Ring0 lifecycle.
- If interrupted, restart with the same configuration and archive the experiment. Understudy checks ownership and isolation before cleanup. If cleanup reports a mismatch, review the test organization for the exact `understudy-<experiment-id>` seed and its lettered branches. A lost create response can leave a resource until its deadline.
- Files, conversations and edits remain in owner-only plaintext `state.json` in `~/.config/understudy` until removed. Use `UNDERSTUDY_HOME` for a separate profile. Archive active experiments before removing local state. Only one controller or CLI writer should use a profile at a time.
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
