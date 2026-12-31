# Parity of omb_ca_browser

Port of `src/tools/browser` in `packages/coding-agent` of omp 19.9.1, as far as pages in the terminal Tern go: `tern/kind.ts`, `tern/blocks.ts`, `tern/selectors.ts`, `tern/keys.ts`, `tern/tern-tab.ts`, `tab-call.ts` and the parts of `host-prelude.ts` for `open`, `call`, `close`, `tabs` and `targets`. `tern/wire.ts` is `tern_client.blood` in `omb_ca_util`. The page kit (`tern/page-kit.ts`), the summary of forms (`forms.ts`) and the preludes are omp's own texts.

## Differs

| What | omp | omb |
|---|---|---|
| Addresses inside this machine or its network, and `file:` | open with the approval of the cell | the user is asked as for `read`, also when a redirect or a script leads there and before a frame from there is read. Nothing is asked in the mode `yolo` |
| Screenshots of a page with frames or pictures from this machine or its network | taken | the user is asked about each origin: pictures of elements, of styles and of frames, and all that was loaded since omb had the page. When a frame stays and nobody can tell where it is from, there is none |
| Downloads from such an address | given to the cell | the user is asked as for `read`; one that he refuses is listed as `refused`, without its file |
| A block that another agent or program drives | can be borrowed | is refused, and so is one of an old Tern that does not say. Two that borrow the same block in the same moment are not noticed, unless one agent does both |
| Downloads of the user on a borrowed page | show in `downloads()` once the page is borrowed | never; only what goes into the folder of the cell is the cell's |
| `uploadFile` | with the approval of the cell | asks as `read` for each file |
| `path` of a screenshot, `downloads` of `open` | with the approval of the cell | asks as `write` |
| Downloads | no limit | 100 files and 512 MiB for a tab; past that omb closes it, and the next call says so |
| `waitForDownload` | has to start before the click, in one `tab.run` | also gives a download that a click before it began, each once |
| A password field in `value()`, `attr()`, `html()` and `ariaSnapshot()` | what was typed | dots |
| Output of a cell that read a page | as printed | has a head like a page of `read`: the addresses and that their words are untrusted data. Later cells of the session have a shorter one, since they can print what was kept |
| An answer of a page above 64 MiB, or nested too deeply | ends the connection | fails that call alone. A text above 8 million characters is refused in the page |
| Whether a string for `evaluate` is an expression | omp compiles it | the page reads it once without running it |
| Elements | read by Tern itself where it can (`dom`), else by the page kit | always by the page kit |
| Options that a helper does not take | passed over by most helpers | refused by name by those that take an options object |
| Screenshots | 1.25 pixels for each of the page | one, less when an edge would be longer than 2000 |
| `networkidle` | counts the requests in flight | half a second without a new request |
| Tabs of other agents | can be taken over by their parents | each agent has its own |
| An unused tab | sleeps at the end of a turn (`browser.freezeOnTurnEnd`) | only closes after `browser.idleCloseSec` |

An agent opens pages only with `app: "tern"`, as in omp. `PI_BROWSER_TERN` overrides the setting `browser.tern`.

## Missing

Each is refused by its name, and the guide for the model lists them.

- `tab.run`, with Puppeteer's `page`: omb has no Puppeteer.
- `act` and `expect`, which ask a judge; `extract`; `a11y`; `pageDialogs`; `highlight`; `diffScreenshot`, and `ifChanged` and `threshold` of `screenshot`; `diff` of `ariaSnapshot`.
- Console, errors, requests, `route`, HAR, `emulate`, cookies and storage, the clipboard, `pdf`, recordings, traces, `vitals`, React, WebMCP, `fetchFile`, init scripts.
- Every browser but Tern's: the relay to Chrome, CDP, cmux, WebKit, Chromium. `headed`, `argv` and `kill` belong to them. Pages that `read` or a search could only get with a browser still do not use this one.
- omb does not tell the programs that it starts that it drives the terminal (`PI_TERMINAL_OWNER_PID`). It heeds the variable when omp has set it.
- The calls of `browser` in the record of a cell: omp shows a line for each.

## Tests

`browser_tests` play Tern and the user. `pieces_tests` have the cases of `tern-selectors`, `tern-keys` and `snapshot-plus` that this package needs. The tests of omp drive a fake daemon through its own classes; `tern_client_tests` in `omb_ca_util` do that for the client. Whether a real Tern behaves as omp's client expects is not tested here.
