# dsh-flashcards

[English](README.md) · [中文](README.zh-CN.md)

> Turn a conversation or a document into cards you can flip, mark, and come back to.

`dsh-flashcards` puts a **Flashcards** tab in the DeepSeek Harness right sidebar. You ask for cards in chat — “turn this into eight flashcards” — and the model writes them through the `flashcards` tool; the plugin validates, stores and plays them. There is no hidden model call: the deck comes from the model you are already talking to.

A study session starts in seconds: click a deck, flip through the cards, mark what stuck, and the panel reopens where you stopped.

![Flashcards tab in the DSH right sidebar](docs/images/cards.png)

*Decks on the left, one card at a time on the right; a card is a question on the front and a short answer on the back.*

## Features

- **Cards from a conversation or a file.** The tool accepts a deck title and a source, so the same flow works for “what we just discussed” and for a document path in the workspace.
- **A player, not a table.** Click a card to flip it, swipe or use `←` / `→` to move, then mark **again** or **known**. Shuffle, review only the cards you missed, and redo just the misses at the end.
- **Resume where you stopped.** The deck remembers the last card and whether you were in “all” or “missed” mode, so reopening a deck continues the session instead of restarting it.
- **Decks belong to the profile.** The tab lives in the current session, but the deck library belongs to the whole DSH profile: generate in one conversation and review in another.
- **One recall point per card.** The model is instructed to keep cards atomic — a question or term on the front, one or two sentences on the back, with an optional hint and an optional verbatim quote from the source.
- **Local only.** Decks live in one JSON file under the DSH home directory and never leave the machine.
- **English and Chinese labels**, through the DSH client locale service.

## Install

Requirements: DeepSeek Harness `0.2.2-rc.5` or newer, Node.js 20 or newer.

Install from a local checkout:

```sh
git clone https://github.com/wayblink/dsh-flashcards.git
cd dsh-flashcards
dsh plugin --profile desktop add link:$PWD
```

Use the profile you actually run (`desktop` for the app, `web` for `dsh web`), or point the app's **Add plugin** at this directory. Restart DSH, then **start a new conversation** — see the note below.

## Usage

1. Ask in chat:

   > Turn the last part of this conversation into 8 flashcards and save them with the flashcards tool. One recall point per card: a question or term on the front, one or two sentences on the back. Add a verbatim quote when you can.

   The model calls `flashcards`; the plugin validates the cards, stores the deck and answers with its title.

2. Open the right sidebar and choose the **Flashcards** tab (if the sidebar is already open, pick it from the tab menu).
3. Click a deck to start. Click the card to flip; `←` / `→` move; `space` flips; `1` marks **again**, `2` marks **known**; `Esc` closes the player. The top bar shuffles, filters to missed cards, and at the end offers to redo only the missed ones.

The tool list is assembled when a session starts. A conversation that was already open before you installed the plugin will not have `flashcards` available — start a new session and use the prompt above. The sidebar tab itself is available immediately.

## Configuration

There is nothing to configure; decks are created from chat and managed in the panel.

| What | Where |
|---|---|
| Decks, cards, marks, resume position | `<DSH_HOME>/dsh-flashcards.json` — atomic writes, serialized mutations |
| HTTP routes | `/api/dsh-flashcards/state`, `/deck`, `/action` on the DSH web server |

`<DSH_HOME>` defaults to `~/.dsh`. Writes go through `POST /api/dsh-flashcards/action` with `content-type: application/json` and the `x-dsh-flashcards-write: 1` header; the read routes add no authentication of their own beyond the DSH web login, so another local process can read the decks. Disabling the plugin unloads the panel and keeps the file. Delete a deck from the list to remove it.

## How it works

The Host half (`index.js`) owns the JSON document, a small store with atomic replacement, the routes above and the `flashcards` tool. The browser half (`client.js`) is a plain panel module that renders decks and the player; generation is not its job.

Validation happens in the Host: 1–30 cards per deck, front up to 200 characters, back up to 600, hint and quote up to 300, duplicate fronts rejected, ids assigned by the Host. Marks are `known` / `again` together with a seen count and timestamp, and the deck keeps `lastCardId` and the current mode so the next visit resumes.

The player is rendered through a `react-dom` portal on `<body>` because it has to cover the right sidebar's fullscreen and floating panels (z-index 40/60). On a shell without `react-dom` it falls back to rendering inside `shell.overlay`, where a fullscreen sidebar may cover it.

## Limitations

- **Practice, not spaced repetition.** Marks are only `known` / `again`; there is no due queue, no FSRS scheduling and no review log. Treat it as a three-minute pass, not an Anki replacement.
- **One global library.** Decks are not scoped to a conversation; everything you generate in a profile shows up in every session's tab.
- **The model writes the cards.** The plugin checks structure, not truth: it does not verify that a quote supports its answer.
- **Single file, single host.** Two DSH instances sharing one `<DSH_HOME>` write the same file; run one.
- This plugin is an incubation of the civil deck/card/mark model; moving it into civil means swapping the JSON store for Postgres/API while keeping the player.

## Development

There is no build step: the client is a DSH module-table module (`window.__ModuleLoader__.load`) and the Host uses Node built-ins only.

```sh
node --check index.js
node --check lib/model.js
node --check lib/store.js
node --check client.js
node --test
```

`test/model.test.js` covers deck/card/mark invariants and store normalization; `test/client-wiring.test.js` loads the module with a stub loader and checks that the panel registers its tab, body and player without a browser.

## License

MIT — declared in [`package.json`](package.json).
