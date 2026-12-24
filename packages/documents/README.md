# omb_documents

DOCX, PPTX, XLSX and EPUB files as Markdown, and two small things of omp's native addon that work on files and text. [PARITY.md](PARITY.md) lists what differs from upstream.

| File | What it has |
|---|---|
| `registry.blood` | `convert`, `convert_file`, and the service `PdfConverter` |
| `docx.blood`, `pptx.blood`, `xlsx.blood`, `epub.blood` | One converter each, with `accepts` and `convert` |
| `xml.blood` | The parts of a document's package, and their relationships |
| `bun_xml.blood` | `Bun.XML.parse(bytes, { compact: false })`: a whole XML 1.0 parser |
| `line_match.blood` | `LineMatcher`: many patterns against the lines of a text |
| `hpatch.blood` | `apply_binary_patch`: HDiffPatch's single-stream patches |

## Documents

```blood
provide { std.sys.Host, MyPdf } {
    let done = omb_documents.convert(bytes, omb_documents.StreamInfo { extension: .Some(".docx"), image_dir: .Some(dir) })?
    show(done.markdown, done.title)
}
```

- `extension` has its "." and is in lower case. A MIME type works too.
- `ConvertError.message` is the text of upstream's `Error`.
- With `image_dir`, pictures are written there and the Markdown names them. Without it, comments take their place.
- PDF files go to the service `PdfConverter`, which this package only declares. The registry has checked the extension and the MIME type before it calls `convert`, and puts a failure into its own message.
- A conversion is work for a processor, without a point where it could be cancelled. Run it in a task of its own.

Documents come from strangers, so there are limits: 64 MB for one part and 256 MB for all (as upstream), 512 MB with parts read again, 256 MB of Markdown or pictures, and those in `bun_xml.blood` and `docx_limits.blood`.

## Lines

```blood
let m = omb_documents.LineMatcher.new([r"error: (?<what>.+)", r"(?<n>\d+)%"])?
let found = m.match_lines(output)
```

Match `i` is on line `found.lines[i]` for pattern `found.rules[i]`. Its spans are in UTF-16 units, as in JavaScript. A matcher reuses memory, so a call needs it as `mut`.

## Patches

`omb_documents.hpatch.apply_binary_patch(old, patch, new, size)` writes the new file directly, not through a temporary one. Give it a temporary path, never that of the old file, and rename the file once its digest is right. Compare the digests of the old file and the patch before. After a failure there is no new file.

## Tests

The fixtures are answers of upstream's code to random documents, patterns and patches. To make them again, or others:

```sh
S=$(mktemp -d)
cp -r packages/documents/oracle "$S/oracle"
ln -s <checkout of omp> "$S/oracle/upstream"
cp <checkout of omp>/Cargo.lock "$S/oracle/"
(cd "$S/oracle" && cargo +nightly-2026-12-14 build --release --offline)
mkdir "$S/home" && cd "$S/home"
<omb>/scripts/offline HOME="$S/home" UPSTREAM=<checkout of omp> ORACLE="$S/oracle/target/release/documents-oracle" \
    bun --no-install "$S/oracle/documents.ts" <xml|documents|lines|hpatch> <count> <seed>
```

`OMB_DOCUMENTS_CASES=<directory>` makes the tests read `<directory>/xml.jsonl` and so on.
