# omb_ca_browser

The namespace `browser` of `eval`: pages in browser blocks of the terminal Tern, driven over the socket of its daemon. There is no other browser.

```blood
let answer = answer_browser(parameters, place, signal)?   // what omp's prelude sends: {action: "call", name, chain: [{method, args}]}
print(answer.text)                                        // the cell prints it; answer.pictures go to the model
```

A session provides `Browsers.Tern`, which holds its connection and its tabs, runs `keep_browsers` beside its work and calls `close_browsers` at its end. An agent has its own.

| File | Holds |
|---|---|
| `calls.blood` | `answer_browser`: which helper a call means, and what it gets |
| `tabs.blood` | `Browsers`: the connection, and what is known of each tab |
| `page.blood` | requests for one page, its events, and the questions about addresses |
| `open.blood` | opening, borrowing, listing and closing pages; dialogs; the task that looks after them |
| `actions.blood`, `keys.blood` | mouse, keyboard, forms, files |
| `waits.blood` | waiting for elements, texts, addresses, new pages and downloads |
| `look.blood` | texts, values, elements, the tree, pictures, frames, code of the cell |
| `selectors.blood` | selectors, and patterns for addresses |
| `prompts.blood` | what the model reads |
| `kit_data.blood`, `kit/embed.ts` | the script that runs in the page, omp's own, and what writes it here |

The client of the daemon is `tern_client.blood` in `omb_ca_util`; the preludes and the way from a cell to here are in `omb_ca_eval`.

## Rules

- Before a page is read, the events say where it is now (`settle_place`), and behind the reading the page itself (`settle_document`). An address inside this machine or its network, and a file, is asked about as the tool `read` would (`admit`). What the user allows holds for that tab, for the origin or the file. A frame is asked about by its own address and by those of the frames around it, a download by the addresses that it came from.
- Nothing waits without an end. Each request has a time and looks for the stop of the cell. While the page works, its events are read four times a second: a confirm or prompt ends the call (`page_send`). A page that nobody waits for any more is closed when Tern opens it after all. All pages close within one time of three seconds.
- A tab is lent to one call at a time (`Browsers.take`, `put`). `waitForDownload` gives it back between its looks, so that a click can come after it.
- The kit runs in a world of its own, where scripts of the page cannot reach it. What a password field holds leaves the page as dots, also from its attribute, in HTML and in the tree; only code of the cell (`evaluate`) can read it.
- Texts of pages are cleaned (`display_text`) in what the cell prints about tabs and in errors that name addresses.
- A block of the user is released, never closed. One that another program or agent drives is not borrowed, and what the block reported before is skipped: his downloads and answered questions are none of omb's business.
- A name is claimed before a page opens (`Browsers.claim`, `fill`), and `put` and `remove` act on that very tab (`ticket`), so that calls side by side lose no page. A tab belongs to the connection over which it was opened (`line`).
- A picture shows frames and pictures from elsewhere, so `settle_shown` asks about all of them before and after it is taken. Pictures are found by elements and computed styles, and by a script that notes from the start of each document what it loads (`watch_script`): the page can empty its own list. A frame without an address is looked at from the one around it, and one that is gone is passed over; when a frame stays and nobody can tell where it is from there is no picture.
- Whoever gets something of a page names it (`note_page`): `omb_ca_eval` marks the output of the cell as untrusted.
