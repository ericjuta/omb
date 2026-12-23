// Records the addresses of files, as lines of `[path, url]`:
//   bun oracle/file_urls.ts > fixtures/file_urls.jsonl
import { pathToFileURL } from "node:url";

const paths = ["/", "/a b/c", "/ü/漢/😀", "/tab\tnew\nline", "/a/../b//c/.", "/dir/"];
for (let c = 0x21; c < 0x7f; c++) if (c !== 0x2f) paths.push(`/x${String.fromCharCode(c)}y`);
for (const p of paths) console.log(JSON.stringify([p, pathToFileURL(p).href]));
