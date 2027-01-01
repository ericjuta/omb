#!/usr/bin/env python3
"""Writes `texts.blood` from omp's copies of the texts of watchexec 2.3.2: `texts.py UPSTREAM/crates/builtins/src > texts.blood`."""

import base64
import pathlib
import sys
import zlib

here = pathlib.Path(sys.argv[1])
SHELLS = ("bash", "elvish", "fish", "nu", "powershell", "zsh")
print("""/// The manual page and the completion scripts of watchexec 2.3.2 (Apache-2.0, see `LICENSE-watchexec`), as its release has them.
/// `oracle/texts.py` writes this file.
namespace omb_builtins_watchexec

/// A text of `size` bytes, packed with zlib.
priv fn unpacked(packed: str, size: u64) -> str {
    let bytes = std.enc.base64_decode_vec(packed, .Standard) catch { std.Malformed { .. } => [] }
    let text = std.compress.deflate.inflate_zlib(bytes, std.compress.deflate.Options { max_out: size }) catch { _ => [] }
    // Only a damaged build gets here without it.
    assert text.len() == size
    lossy(text)
}
""")
sizes = {}
for name in ("manual", *SHELLS):
    file = here / ("watchexec-manual.txt" if name == "manual" else f"watchexec-completions-{name}.txt")
    data = file.read_bytes()
    data.decode()
    sizes[name] = len(data)
    print(f'priv const {name.upper()}: str = "{base64.b64encode(zlib.compress(data, 9)).decode()}"')
print(f"\nfn manual_text() -> str {{ unpacked(MANUAL, {sizes['manual']}) }}\n")
print("/// The script for `shell`, which is one of those that `--completions` names.\nfn completions_text(shell: str) -> str {\n    match shell {")
for name in SHELLS[:-1]:
    print(f'        "{name}" => unpacked({name.upper()}, {sizes[name]}),')
print(f"        _ => unpacked(ZSH, {sizes['zsh']}),\n    }}\n}}")
