# omb_ca_export

Writes a session as a web page, as Markdown and as an archive: `/export`, `--export`, `/dump` and `/dump all`.

- `Page.new(Exported)` makes the page, and `write_page(page, path, sources, signal)` writes it. The page is one file that needs no server and no network.
- `read_transcript(file, blobs)` and `read_agents(file, ..)` read a session file and those of its agents, and change neither.
- `dump_text(source)` is the transcript as Markdown, `write_request(source, dir)` the next request as JSON, `write_dump_archive(..)` a zip of both with one file for each agent.

## What a stranger wrote

A session holds text of web pages, files and models. `escape` in `text.blood` is the only way for it into the page:

- Markup in messages shows as text, and so does HTML in Markdown. Links lead to `http`, `https` and `mailto` only. A picture that a message names by an address is a link and is not loaded.
- Attached pictures are PNG, JPEG, GIF, WebP, BMP or AVIF with plain base64, else the page says `[image]`. SVG can hold a script.
- Ids in the page are numbers, not those of the file.
- The page's policy allows no request at all, and only the script and the styles that omb puts in, by their hash.

Known secrets are hidden before anything is shortened, folded or escaped, once more when it is written, and in Markdown again after its marks are gone. Files are readable by their owner only.

## The page's own files

`page/` holds the styles and the script. `page/embed.py` packs them into `page_data.blood`; run it after a change. `template.css` and `palette.css` are omp's (`export/html/template.css`, and what `export/html/web-palette.ts` makes), `page.css` and `viewer.js` are omb's.

Without the script the page shows the conversation up to the current message. Other branches, agents, search and filters need it.
