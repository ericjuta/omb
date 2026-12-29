"""Read the recorded cells with the display conventions of the Python under test."""

import collections
import json
from pathlib import Path
import sys
import traceback


def short_error(said):
    # The recorder keeps the first and last 800 characters. Without the
    # ten-byte PEP 657 line, one more seven-byte printed row fits in the tail.
    meta = said["truncation"]
    trace = said["output"].split("Traceback", 1)[1]
    full = "".join(f"n {i}\n" for i in range(9000)) + "Traceback" + trace
    meta["totalLines"] = len(full.splitlines())
    meta["totalBytes"] = len(full.encode())
    meta["outputBytes"] -= len("    ~~^~~\n") - len("n 8999\n")
    meta["shownRange"]["end"] -= 1
    meta["shownRange"]["start"] -= 1
    for text in (said["output"], said["content"][0]):
        length = int(text[800:].split(">", 1)[0][1:]) - 3
        tail = full + text.split("division by zero", 1)[1]
        yield f"{text[:800]}<{length}>{tail[-800:]}"


def adapt(cell):
    code = cell["args"]["code"]
    said = cell["said"]
    if code == "import collections\ncollections.OrderedDict(a=1)":
        said["output"] = said["content"][0] = repr(collections.OrderedDict(a=1))
    elif code == "if True:\nprint('x')":
        try:
            compile(code, "<cell-7>", "exec")
        except IndentationError as error:
            message = "".join(traceback.format_exception_only(type(error), error)).strip()
            said["content"][0] = said["content"][0].replace(said["output"], message)
            said["output"] = message
    elif sys.version_info < (3, 11) and (code.endswith("1 / 0") or "except ZeroDivisionError" in code or code == "assert 1 == 2, 'unequal'"):
        for mark in ("    ~~^~~\n", "           ^^^^^^\n"):
            said["output"] = said["output"].replace(mark, "")
            said["content"][0] = said["content"][0].replace(mark, "")
        if code.startswith("for i in range(9000):"):
            said["output"], said["content"][0] = short_error(said)


with Path(__file__).with_name("cells.jsonl").open(encoding="utf-8") as cells:
    for line in cells:
        cell = json.loads(line)
        adapt(cell)
        print(json.dumps(cell, ensure_ascii=True, separators=(",", ":")))
