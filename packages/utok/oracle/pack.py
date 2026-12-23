"""Writes `data/*.blood` from the vocabularies in upstream's `crates/natives/data`.

    python3 pack.py <oh-my-pi checkout>                 # needs the `zstd` program
    python3 pack.py <oh-my-pi checkout> --gemma <dir>   # writes gemma3.utok and gemini4.utok instead

The Gemma Terms of Use apply to the two files of the second form, so they stay out of the repository.
They have the format below without zstd. `files.blood` names their SHA-256.

A vocabulary is a list of tokens, and many of them share most of their tokens, so most are stored as
what they change in another one. The format, before zstd, with LEB128 numbers:

    number of tokens, bytes in `refs`, bytes in `lens`, bytes in `more`
    refs    for each token: 0 an empty slot, 1 a new token, otherwise 2 + zigzag(d) for token
            `last + 1 + d` of the base; `last` is the base token before it (an empty slot counts)
    lens    the length of each new token
    more    what the kind of vocabulary needs besides (see `spm`)
    text    the bytes of the new tokens

Everything is checked here: unpacking gives the tokens, scores and merges of upstream's file.
"""

import base64
import hashlib
import json
import struct
import subprocess
import sys
from pathlib import Path

if len(sys.argv) != 2 and (len(sys.argv) != 4 or sys.argv[2] != "--gemma"):
    sys.exit(__doc__)
SOURCE = Path(sys.argv[1]) / "crates/natives/data"
TARGET = Path(__file__).parent.parent / "data"


def zstd(args, data):
    return subprocess.run(["zstd", "-q", "-c", "--single-thread", *args], input=data, stdout=subprocess.PIPE, check=True).stdout


def number(n):
    out = bytearray()
    while n > 127:
        out.append(n & 127 | 128)
        n >>= 7
    return bytes(out) + bytes([n])


def read_number(data, at):
    n = shift = 0
    while True:
        byte = data[at]
        at += 1
        n |= (byte & 127) << shift
        shift += 7
        if byte < 128:
            return n, at


def pack(tokens, base, more=b""):
    where = {token: i for i, token in enumerate(base) if token}
    refs, lens, text = bytearray(), bytearray(), bytearray()
    last = -1
    for token in tokens:
        if not token:
            refs += number(0)
            last += 1
        elif token in where:
            d = where[token] - last - 1
            refs += number(2 + (2 * d if d >= 0 else -2 * d - 1))
            last = where[token]
        else:
            refs += number(1)
            lens += number(len(token))
            text += token
    out = number(len(tokens)) + number(len(refs)) + number(len(lens)) + number(len(more)) + bytes(refs + lens) + more + bytes(text)
    assert unpack(out, base) == (tokens, more)
    return out


def unpack(data, base):
    count, at = read_number(data, 0)
    n_refs, at = read_number(data, at)
    n_lens, at = read_number(data, at)
    n_more, at = read_number(data, at)
    refs, lens = at, at + n_refs
    text = lens + n_lens + n_more
    more = data[lens + n_lens : text]
    tokens, last = [], -1
    for _ in range(count):
        ref, refs = read_number(data, refs)
        if ref == 0:
            tokens.append(b"")
            last += 1
        elif ref == 1:
            size, lens = read_number(data, lens)
            tokens.append(data[text : text + size])
            text += size
        else:
            ref -= 2
            last += 1 + (-(ref + 1) // 2 if ref & 1 else ref // 2)
            tokens.append(base[last])
    assert text == len(data)
    return tokens, more


def ranks(name):
    data = zstd(["-d"], (SOURCE / f"{name}.bin.zst").read_bytes())
    assert data[:6] == b"UTOK1\n"
    count, at, out = struct.unpack("<I", data[6:10])[0], 10, []
    for _ in range(count):
        size, at = read_number(data, at)
        out.append(data[at : at + size])
        at += size
    assert at == len(data)
    return out


def model(name):
    """The pieces of a SentencePiece `ModelProto`: text, score, kind."""
    data = zstd(["-d"], (SOURCE / f"{name}.bin.zst").read_bytes())
    at, pieces = 0, []
    while at < len(data):
        tag, at = read_number(data, at)
        size, at = read_number(data, at)
        field, at = data[at : at + size], at + size
        if tag >> 3 != 1:
            continue
        text, score, kind, i = "", 0.0, 1, 0
        while i < len(field):
            tag, i = read_number(field, i)
            if tag == 10:
                size, i = read_number(field, i)
                text, i = field[i : i + size].decode(), i + size
            elif tag == 21:
                score, i = struct.unpack("<f", field[i : i + 4])[0], i + 4
            else:
                assert tag == 24
                kind, i = read_number(field, i)
        pieces.append((text, score, kind))
    return pieces


def runs(values):
    out, i = b"", 0
    while i < len(values):
        j = i
        while j < len(values) and values[j] == values[i]:
            j += 1
        out += number(values[i]) + number(j - i)
        i = j
    return out


# What a token of a SentencePiece vocabulary is.
NONE, WORD, SYMBOL, BYTE, TIED = 0, 1, 2, 3, 4


def spaced(text):
    """Texts are matched with spaces in place of ▁, which stands for them."""
    assert " " not in text
    return text.replace("▁", " ").encode()


def spm(name):
    """Tokens in the order of their ids, and `more`: the kind of each as runs of (kind, length).
    Words are in the order of their score, best first; TIED ones score as the word before them."""
    tokens, kinds, best = [], [], None
    for text, score, kind in model(name):
        tokens.append(spaced(text))
        if kind == 1:
            assert best is None or score <= best
            kinds.append(TIED if score == best else WORD)
            best = score
        else:
            kinds.append({2: NONE, 3: NONE, 4: SYMBOL, 6: BYTE}[kind])
    assert [t for t, k in zip(tokens, kinds) if k == BYTE] == [b"<0x%02X>" % i for i in range(256)]
    return tokens, kinds


def gemma4():
    """The same for Gemma 4, whose file is a Hugging Face `tokenizer.json`. Its SYMBOL tokens are the
    added ones. Its merges are all ways to split a token in two known ones, best token first and
    then longest left part first, except that

    - the splits of some tokens come before all others, by the lengths of their parts. These tokens
      are TIED here;
    - a few splits are missing. `more` goes on with them, as pairs of a token's distance from the
      one before and the number of characters in the left part.
    """
    data = json.loads(zstd(["-d"], (SOURCE / "gemma4.bin.zst").read_bytes()))
    vocab, merges = data["model"]["vocab"], [tuple(pair) for pair in data["model"]["merges"]]
    texts = [None] * len(vocab)
    for text, i in vocab.items():
        texts[i] = text
    added = {token["content"] for token in data["added_tokens"]}
    results = {a + b for a, b in merges}
    # The others are the longest end of the list that is in their order.
    order = [(vocab[a + b], -len(a)) for a, b in merges]
    start = len(order) - 1
    while start > 0 and order[start - 1] < order[start]:
        start -= 1
    first_ones = {a + b for a, b in merges[:start]}
    singles = {text for text in vocab if len(text) == 1}
    kinds = []
    for text in texts:
        if text in added:
            kinds.append(SYMBOL)
        elif len(text) == 6 and text.startswith("<0x"):
            kinds.append(BYTE)
        elif text in results or text in singles:
            assert set(text) <= singles
            kinds.append(TIED if text in first_ones else WORD)
        else:
            kinds.append(NONE)
    present = set(merges)
    first, rest, missing = [], [], []
    for i, text in enumerate(texts):
        if kinds[i] not in (WORD, TIED):
            continue
        assert len(text) < 64
        for at in range(1, len(text)):
            pair = (text[:at], text[at:])
            if pair[0] in vocab and pair[1] in vocab:
                if pair not in present:
                    missing.append((i, at))
                elif kinds[i] == TIED:
                    assert len(text) < 32
                    first.append((-at, at - len(text), i, pair))
                else:
                    rest.append((i, -at, pair))
    ordered = [entry[-1] for entry in sorted(first)] + [entry[-1] for entry in sorted(rest)]
    assert ordered == merges
    more, last = number(len(missing)), 0
    for i, at in missing:
        more += number(i - last) + number(at)
        last = i
    return [spaced(text) for text in texts], kinds, more


def write(name, data, about):
    packed = zstd(["--ultra", "-22"], data)
    text = base64.b64encode(packed).decode()
    width = 4000
    lines = [text[i : i + width] for i in range(0, len(text), width)]
    const = name.upper()
    body = "".join(f'    "{line}",\n' for line in lines)
    (TARGET / f"{name}.blood").write_text(
        f"/// {about} Written by `oracle/pack.py`; `NOTICE.md` says whose data it is.\n"
        f"namespace omb_utok.data\n\npub const {const}_BYTES: u64 = {len(data)}\n\n"
        f"/// A zstd frame in base64.\npub const {const}: [str; {len(lines)}] = [\n{body}]\n"
    )
    print(f"{name:12} {len(data):9} {len(packed):9} {len(text):9}")
    return len(text)


def main():
    TARGET.mkdir(exist_ok=True)
    total = 0
    o200k, qwen2 = ranks("o200k_base"), ranks("qwen2")
    total += write("o200k", pack(o200k, []), "The tokens of `o200k_base`.")
    total += write("qwen2", pack(qwen2, []), "The tokens of Qwen 2.")
    for name, file, title in [("cl100k", "cl100k_base", "`cl100k_base`"), ("glm5", "glm5", "GLM-5"), ("qwen3", "qwen3", "Qwen 3.5"),
                              ("kimi_k2", "kimi_k2", "Kimi K2"), ("deepseek3", "deepseek3", "DeepSeek V3")]:
        total += write(name, pack(ranks(file), qwen2), f"The tokens of {title}, as changes to those of Qwen 2.")
    for name, title in [("minimax", "MiniMax"), ("llama4", "Llama 4"), ("jev_base", "Jev that pieces merge from"), ("jev_whole", "Jev that are whole words")]:
        total += write(name, pack(ranks(name), o200k), f"The tokens of {title}, as changes to those of `o200k_base`.")
    tokens, kinds, missing = gemma4()
    total += write("gemma4", pack(tokens, [], number(len(runs(kinds))) + runs(kinds) + missing), "The tokens of Gemma 4.")
    for name, title in [("ctok_v3", "Claude 3"), ("ctok_v4_7", "Claude Opus 4.7")]:
        total += write(name, zstd(["-d"], (SOURCE / f"{name}.bin.zst").read_bytes()), f"The pieces measured for {title}, as upstream packs them.")
    print("base64 in all", total)


def write_gemma(target):
    target.mkdir(parents=True, exist_ok=True)
    for name in ["gemma3", "gemini4"]:
        tokens, kinds = spm(name)
        data = pack(tokens, [], runs(kinds))
        (target / f"{name}.utok").write_bytes(data)
        print(f"{name}.utok", len(data), hashlib.sha256(data).hexdigest())


if __name__ == "__main__":
    if len(sys.argv) == 4:
        write_gemma(Path(sys.argv[3]))
    else:
        main()
