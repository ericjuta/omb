# Parity with omp 19.8.11

Ported: `export/html/index.ts`, `args.ts`, `web-palette.ts`, `template.css` and what `template.js` shows of a transcript; `session/sub-sessions.ts`; `session/session-dump-format.ts` and the dumps of `session/agent-session.ts`.

## Different on purpose

- **The page is HTML.** omp embeds the whole session as JSON and loads the program that shows it from `build.stencil.so`. omb writes the text into the page, which asks nobody for anything. The raw session is therefore not in the file: no ids, no cache keys, no names of other session files, no settings of compactions.
- **Secrets are hidden** as in requests, in pages, dumps, request JSON and archives. omp writes them out. An answer in which Markdown's marks split a secret, such as `sk\_a\_b`, stands there without its formatting. A text shown as it was written keeps such a split secret, since it is not the secret's own text.
- **Control sequences are taken out** of pages and dumps.
- **Files** are readable by their owner only (omp: by everyone the umask allows). A file appears when it is whole; when writing fails, an older one stays. omp empties it first and then removes it.
- **Links, devices and the session's own transcripts are never written over.** omp writes through a link and over the transcript.
- The request JSON names the model by provider, id and API. omp writes its whole entry, which can hold headers with keys.
- Pictures of other kinds than PNG, JPEG, GIF, WebP, BMP and AVIF, and pictures whose data is gone, show as `[image]`.
- A picture in Markdown is a link. omp loads it from its address.
- Of two results for one call the page shows the one of the branch that is open.
- Branches are drawn at most 40 levels deep; deeper ones line up.
- A session whose entries point at each other in a circle can be exported. omp's page never ends its search for the first one.

## Not there

- The trace view and its timeline.
- A view of its own for each tool. All calls look the same: name, arguments, result, and the changes when the result has some.
- Colours for source code.
- Links that open a page at a message with `?leafId=`; `#e0-5` does that here.
- `/dump anon`, omp's anonymised transcripts.
- What an agent that still runs is doing at the moment of `/dump all`: its state, and the answer that is not finished. Its transcript is there.
- `/share`, custom share scripts and everything else that sends a session somewhere.
