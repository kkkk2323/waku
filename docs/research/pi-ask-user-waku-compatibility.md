# Pi ask-user extension compatibility with Waku Pi's `extension_ui_request`

Concise sourced findings, researched 2026-08-25. All sources primary (npm
registry/tarballs, GitHub via `gh` authenticated API, and the Waku tree in
this repo).

## Sources used

| Source | What it proves |
| --- | --- |
| `crates/waku-core/src/driver/pi.rs` (lines 173–360: queue + `extension_ui_request` mapping; 345–360: `extension_ui_response_frame`; 449: `--mode rpc` launch; tests 2526–2760) | Waku's current Pi dialog handling |
| `docs/pi-extension-dialogs.md` (whole file) | Waku's design + stated limitations |
| `docs/providers.md` line 326 | Waku's inbound-stream table for `extension_ui_request` |
| `@earendil-works/pi-coding-agent@0.84.3` tarball: `dist/modes/rpc/rpc-types.d.ts` (385–453), `docs/rpc.md` (1140–1330), `examples/rpc-extension-ui.ts` | Pi's official RPC extension-UI protocol (protocol definitions are the same across `@earendil-works`, `@mariozechner` (pi-mono), and `@oh-my-pi` packages — same `rpc-types`) |
| `pi-ask-user@0.14.0` tarball: `index.ts` (1927–1991 fallback `askViaDialogs`, 1992+ `registerTool`, 2000–2004 prompt guidelines), `package.json` (peer deps) | pi-ask-user's RPC behavior |
| `@zhushanwen/pi-ask-user@7.0.14` tarball: `README.md`, `src/channel-handler.ts` (153–177), `src/index.ts` (279–299) | Multi-question alternative and its RPC path |
| npm registry + `api.npmjs.org/downloads`; `gh api repos/edlsh/pi-ask-user`, `repos/egoist/waku/issues/152`, `repos/egoist/waku/pulls/154` | Adoption numbers, PR/issue provenance |

Waku context: this tree is the `kkkk2323/waku` fork of `egoist/waku`. Issue
**egoist/waku#152** ("Pi and Oh My Pi: extension dialogs are auto-cancelled,
never shown", opened 2026-08-23) and the open PR **egoist/waku#154** ("Answer
Pi and Oh My Pi extension dialogs in the question panel", `ch1y1z1`,
closes #152) describe exactly the implementation present in this tree
(commit `63a03f2`). PR #154 is currently **open, unmerged** upstream; the
fork carries it already.

## 1. Actual adoption of pi-ask-user (edlsh)

Low but real; the most-adopted "ask user" Pi extension. All numbers current as
of 2026-08-23/25:

- npm `pi-ask-user` latest **0.14.0** (published 2026-08-03; first release
  2026-02-16; 23 releases in ~5.5 months — actively maintained).
- Downloads (npm API): **2,323 / week** (2026-08-17→23), **10,160 / month**
  (2026-07-25→08-23), **42,850 since 2026-01-01**.
- GitHub `edlsh/pi-ask-user`: **141 stars, 30 forks, 10 open issues**, last
  push 2026-08-03, not archived. Desc: "Interactive decision-gating
  extension for pi".
- Context: `@earendil-works/pi-coding-agent` (the official Pi this package
  targets) has ~2.15 M weekly downloads, so pi-ask-user is ~0.1% of Pi
  installs — niche, but it is the canonical/named package (`pi install
  npm:pi-ask-user`), and third parties republish it (`@yassimba/pi-ask-user`,
  102/mo "reviewed, pinned distribution"; `@d3ara1n/pi-ask-user`, 1,081/mo).
- Close alternatives, all TUI-first, monthly downloads:
  `@zhushanwen/pi-ask-user` 4,871 (multi-question), `@hank-warren/pi-ask-user-question` 1,552,
  `@d3ara1n/pi-ask-user` 1,081, `avtc-pi-ask-user-question` 418, `@jyooi/...` and
  `@zhcsyncer/...` smaller.

## 2. Can one tool call contain multiple questions?

**No, not as a batch — by deliberate design in pi-ask-user, and by protocol in Pi.**

- pi-ask-user registers a single `ask_user` tool with one required `question`
  parameter; options/`allowMultiple`/`allowFreeform` enrich *that one*
  question. Its `promptGuidelines` explicitly instruct the model: "Ask
  exactly one focused question per ask_user call. Do not combine multiple
  numbered, multipart, or unrelated questions into one ask_user prompt."
  (`index.ts:2000-2004`).
- Pi's RPC dialogs are one question per frame: each `extension_ui_request`
  carries one `id` and one dialog (`select`/`confirm`/`input`/`editor`); the
  response must match that `id` (`dist/modes/rpc/rpc-types.d.ts:385-428`,
  `docs/rpc.md:1167`). There is no batch/multi-question frame.
- The only upstream "multi-question" tool is `@zhushanwen/pi-ask-user`
  (1–4 questions, tabbed UI), but that is a custom-TUI feature — see §3.

## 3. Behavior in Pi RPC + Waku, per feature

Waku drives Pi with `pi --mode rpc` (`pi.rs:449`), so extension code sees
`ctx.mode === "rpc"`. Pi's own RPC contract downgrades TUI features
(`docs/rpc.md`): `ctx.ui.custom()` **returns `undefined`**, and
`setWorkingMessage`/`setFooter`/`setEditorComponent`/etc. are no-ops.
Only the four dialog methods plus fire-and-forget frames exist.

| Feature | In Pi RPC protocol | Under Waku (`pi.rs:246-344`) |
| --- | --- | --- |
| **Custom TUI** | Unavailable by design — `custom()` returns `undefined` in RPC mode | N/A. pi-ask-user's rich overlay (searchable list, split pane, `alt+o` toggle) **never renders**; it detects `custom() === undefined` and degrades (`index.ts:1927-1991`, execute path at ~2130: "RPC/headless mode: degrade to select()/input() dialog protocol"). |
| **Multi-select** | Not in protocol: `select` takes `options: string[]` only, no `multiple` flag | `multi_select` exists on Waku's `UserInputQuestion` (`crates/waku-protocol/src/model.rs:1998`) but Pi mapping hardcodes `false`. pi-ask-user's fallback maps `allowMultiple` to a free-text `input` dialog: "Options (select one or more): … Type your selection(s)…", parsed by splitting text (`index.ts:1949-1962`). |
| **Descriptions** | Not in protocol: options are plain strings | Dropped. pi-ask-user fallback passes only option titles to `ui.select`; descriptions survive only as text pasted into the multi-select/`input` prompt. |
| **Multi-question batches** | No batch frame; a tool that wants N answers issues N dialogs (or one dialog with multi-select). pi-ask-user serializes: e.g. `allowComment` becomes a *second* `ui.input` dialog after the first | Waku queues concurrent dialogs one-deep (`ExtensionRequestQueue`, `pi.rs:179-217`): the second question appears only after the first is answered. Works, just sequentially. `PendingExtensionRequest.questions` is a `Vec` but Pi always builds exactly one. |
| **Editor prefill** | **In the protocol** — `editor` carries `prefill` (`rpc-types.d.ts:429-431`) | Dropped by Waku deliberately: "the editor's `prefill` can be an entire file, so it stays out of the question text" (`pi.rs:336-338`; `docs/pi-extension-dialogs.md` "Lossy by intent"). This is a **Waku implementation choice**, not a protocol limit. |
| **Placeholder** | In protocol (`input.placeholder`) | Repurposed as the question text (`pi.rs:330-335`); title becomes the header. |
| **Timeout** | In protocol (`timeout` ms); Pi auto-resolves with the caller's default | Ignored by Waku — correct: Pi resolves timeouts itself, a late/cancelled answer is harmless. |
| **Confirm** | `confirmed: bool` | Rendered as localized Yes/No options, mapped back to the boolean (`pi.rs:295-313`). |

Fallback detail (`pi-ask-user/index.ts:1927-1990`): with `allowMultiple`, it
uses `input` (not `select`) and parses the typed selections; with freeform,
it appends a "✍️ Type custom response..." sentinel option to `select` and
chains an `input` dialog if that sentinel is picked. Either way every step is
one `select`/`input` dialog — precisely the frames Waku maps.

## 4. Intrinsic protocol limits vs Waku implementation limits

**Intrinsic to Pi's RPC protocol (not Waku's fault — no client can show them):**

- Custom TUI rendering (`ctx.ui.custom`) — RPC mode returns `undefined` by
  spec (`docs/rpc.md`). Any extension's fancy UI (pi-ask-user overlay,
  zhushanwen tabs) is TUI-only.
- Multi-select and option descriptions — `select.options` is `string[]`
  (`rpc-types.d.ts:385-393`); there is no field for either, so *any* RPC
  client must degrade (which is why pi-ask-user types out the options as
  message text).
- Multi-question batches — one dialog per frame, one `id` per dialog.

**Waku implementation choices (protocol supports them, Waku currently drops/queues):**

- `editor.prefill` dropped (`pi.rs:336-338`) — Waku's question panel has no
  multi-line editor; adding it is a Waku-side UI change.
- `input.placeholder` demoted to question text (`pi.rs:330-335`).
- Concurrent dialogs serialized through a one-deep queue (`pi.rs:179-217`) —
  the shared question-panel model shows one pending question per session;
  the protocol permits several outstanding dialog frames, so side-by-side
  multi-question display is *possible* in Waku later (it would surface each
  queued `UserInputRequested` without waiting), but extension-side
  `ctx.ui.select` blocks, so real concurrency only arises across separate
  extension paths.

Note: `@zhushanwen/pi-ask-user`'s multi-question tabbed UI is
custom-TUI-only; worse, its RPC path does **not** use plain `extension_ui_request`
dialogs — it forwards `ctx.ui.select` over a GUI-sidecar socket
(`src/channel-handler.ts:153-177`, "GUI sidecar 渲染"). Waku provides no such
sidecar, so that extension's multi-question flow is not Waku-compatible.

## 5. Concrete install recommendation

**Install `pi-ask-user` (edlsh) on the Pi side: `pi install npm:pi-ask-user`
(0.14.0).** It is the best fit for Waku Pi:

1. Targets the Pi flavor Waku drives: peer deps
   `@earendil-works/pi-coding-agent >= 0.74.0` + `@earendil-works/pi-tui`
   (`package.json`) — not the stalled `@mariozechner` line.
2. Has an explicit, tested RPC/headless fallback that speaks exactly the four
   dialog methods Waku maps (`select`/`confirm`/`input`/`editor`) incl. the
   `timeout` passthrough — so it works under Waku today, no Waku changes.
3. Most adopted and actively maintained of all ask-user extensions
   (2.3 K/wk, 141 stars, 0.14.0 published 2026-08-03).

Set expectations: under Waku it runs in fallback mode — no split-pane
descriptions, multi-select becomes "type the numbers" free text, comments
add a second sequential dialog (user answers twice). Those losses are
intrinsic to Pi's RPC dialog protocol (§4), not Waku bugs.

Do not recommend the multi-question alternatives for Waku: `@zhushanwen`'s
RPC path needs its GUI sidecar; the others are TUI-overlay extensions with
the same (or no) RPC fallback. If Waku wants true multi-question UX, the
durable route is Waku-side: (a) reuse the existing `multi_select` field when
a dialog-issuing extension asks several things via queued dialogs, and/or
(b) render the one-deep queue as stacked questions; and consider surfacing
`editor.prefill` in a multi-line input — all protocol-compatible.

## Open questions / risks

- PR #154 is unmerged upstream (egoist/waku); this fork already carries the
  code, but upstream review may still change semantics.
- npm download counts include CI/installer fetches; treat them as
  signal, not exact installs.
- Oh My Pi compatibility of pi-ask-user is unstated by its author (it targets
  `@earendil-works`), though Waku's doc verified Oh My Pi emits identical
  dialog shapes.
