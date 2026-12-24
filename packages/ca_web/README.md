# omb_ca_web

What the coding agent knows of the web: reading an address, documents as Markdown, and web search. A port of `src/web`, `src/tools/fetch.ts` and `src/utils/markit*.ts` of omp's coding-agent package. `omb_web` has the readers of sites and turns HTML into Markdown, `omb_documents` converts office files; this package sends their requests, chooses what to do with an answer and words the result. `PARITY.md` says what differs and what is missing.

What a page says is data. It reaches the model as the result of a tool, below a head that names its address, and nothing here acts on it.

## Reading an address

```blood
if omb_ca_web.parse_web_target(path)? is .Some(target) {
    let page = WebPages.read(WebPageRequest { env, url: target.path, raw: target.selector == .Raw }, signal)?
    return WebPages.result(page)?
}
```

- `parse_web_target` splits `https://host/page:5-10` into address and lines, and gives `None` for paths. The lines are the caller's to cut, from `page.content`.
- `WebPages.read` fails only when it is stopped, or when a filter or a member of an archive that the address names does not work. A page that does not load is a page too: `is_failed_page(page.details.method)`, with the reason in its head.
- `WebPages.to_file` writes a page's text to a file for searches. There a failure is an error, since a search in nothing would seem to find nothing.
- `https://host/x.json?q=.items[0]` runs a jq filter, `https://host/x.zip:dir/file` reads a member of an archive.

`WebPages.Reader` needs the layers in `fetch_tests.blood`. In a program these are `Cookies.Memory`, `omb_web.sites.Cache.Memory`, `omb_pdf_media.NativePdf`, `omb_http.Http.Live` and those of the settings and models; one of each serves the whole process. `PageBrowser.Absent` and `GitlabLogin.None` stand in until other packages have a browser and `glab`. `WebPages.None` refuses every address.

## Rules for addresses

They hold for each request, and again for each redirect (`http_session.blood`):

| | |
| --- | --- |
| schemes | `http` and `https`; never from `https` to `http` |
| user or password in an address | refused, before anything is sent |
| redirects | 10 at most |
| to another origin | no body, and no `Authorization`, `Cookie`, `Host`, `Proxy-Authorization` or `Referer` |
| size | 50 MB, then the body is cut and the result says so |
| time | 30 s for each address, or `tools.maxTimeout`; its redirects and retries count |

Addresses of the own machine and network are allowed, as in upstream: the agent reads the user's development servers with this.

## Documents

`convert_buffer` and `convert_file` keep results in the cache directory for documents, by the digest of the file and the version of omp, up to 256 MB. A damaged entry is removed and the document converted again.

## Tests

`Script.Memory` in `harness_tests.blood` is a web in memory. `live_tests.blood` uses a server on 127.0.0.1 and a resolver in place of DNS.
