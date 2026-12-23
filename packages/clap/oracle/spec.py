#!/usr/bin/env python3
"""Write a utility's command as Blood: `spec.py cat < ../fixtures/commands.jsonl`.

The output is the body of a function that returns `omb_clap.Command`, for the package that ports
the utility. Parsers that are Rust functions become `.Custom("name")`.
"""

import json
import sys

PAD = "    "


def text(s):
    out = s.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n").replace("\t", "\\t").replace("$", "$$")
    return '"' + out + '"'


def char(c):
    return {"'": "'\\''", "\\": "'\\\\'"}.get(c, f"'{c}'")


def texts(all_):
    return "[" + ", ".join(text(x) for x in all_) + "]"


def choice(p):
    parts = ["name: " + text(p["names"][0])]
    if p["help"]:
        parts.append("help: " + text(p["help"]))
    if p["names"][1:]:
        parts.append("aliases: " + texts(p["names"][1:]))
    return "Choice { " + ", ".join(parts) + " }"


def choices(a):
    if all(not p["help"] and len(p["names"]) == 1 for p in a["possible"]):
        return "names(" + texts(p["names"][0] for p in a["possible"]) + ")"
    return "[" + ", ".join(choice(p) for p in a["possible"]) + "]"


def kind(a):
    name, value, bounds = a["parser"]
    if a["action"] in ("SetTrue", "Count") or not name or "::StringValueParser" in name:
        return None
    for part, out in [("::BoolValueParser", ".Bool"), ("::NonEmptyStringValueParser", ".NonEmptyText"), ("::PathBufValueParser", ".Path"),
                      ("::OsStringValueParser", ".Bytes"), ("::LossyString", ".Bytes"), ("::OptionalPathBufParser", ".Bytes"),
                      ("::NonEmptyOsStringParser", '.CustomBytes("not-empty")')]:
        if part in name:
            return out
    for part, out in [("::PossibleValuesParser", "OneOf"), ("::EnumValueParser", "Enum"), ("::ShortcutValueParser", "Shortcut")]:
        if part in name:
            return f".{out}({choices(a)})"
    if "::Ranged" in name:
        low, high = bounds.replace("=", "").split("..")
        signed = "I64" in name
        parts = []
        if low != ("-9223372036854775808" if signed else "0"):
            parts.append("min: " + low)
        if high != ("9223372036854775807" if signed else "18446744073709551615"):
            parts.append("max: " + high)
        return (".Int" if signed else ".Uint") + (" { " + ", ".join(parts) + " }" if parts else " {}")
    if value == "usize" and "ParseIntError" in name:
        return ".Uint {}"
    if name.startswith("fn("):
        name = value  # `FromStr` of that type
    return f'.Custom("{name.split("::")[-1]}")'


def num_args(a):
    if a["num_vals"] is None:
        return None
    low, high = a["num_vals"]
    if high is None:
        return f".AtLeast({low})"
    return f".Exactly({low})" if low == high else f".Between {{ min: {low}, max: {high} }}"


def arg(a):
    out = ["id: " + text(a["id"])]

    def add(key, value):
        if value is not None:
            out.append(f"{key}: {value}")

    for key, field in [("short", "short"), ("value_delimiter", "delim")]:
        if key == "short":
            add(key, char(a[field]) if a[field] else None)
    for key, field in [("long", "long"), ("help", "help"), ("long_help", "long_help")]:
        add(key, text(a[field]) if a[field] else None)
    if a["action"] not in (None, "Set"):
        add("action", "." + a["action"])
    elif a["action"] == "Set" and a["num_vals"] and a["num_vals"][1] is None and not a["short"] and not a["long"]:
        add("action", ".Set")
    add("value", kind(a))
    add("num_args", num_args(a))
    add("value_name", text(a["val_names"][0]) if a["val_names"] and a["action"] not in ("SetTrue", "Count", "Help", "Version") else None)
    for shown, prefix in [(False, ""), (True, "visible_")]:
        longs = [n for n, v in a["aliases"] if v == shown]
        shorts = [n for n, v in a["short_aliases"] if v == shown]
        add(prefix + "aliases", texts(longs) if longs else None)
        add(prefix + "short_aliases", "[" + ", ".join(map(char, shorts)) + "]" if shorts else None)
    for key, field in [("default_values", "defaults"), ("default_missing_values", "missing"), ("conflicts_with", "conflicts"),
                       ("overrides_with", "overrides"), ("required_unless_present", "r_unless")]:
        add(key, texts(a[field]) if a[field] else None)
    add("requires_args", texts(i for _, i in a["requires"]) if a["requires"] else None)
    add("required_if_eq", "[" + ", ".join(f"({text(i)}, {text(v)})" for i, v in a["r_ifs"]) + "]" if a["r_ifs"] else None)
    add("value_delimiter", char(a["delim"]) if a["delim"] else None)
    add("value_terminator", text(a["terminator"]) if a["terminator"] else None)
    add("help_heading", text(a["heading"]) if a["heading"] else None)
    add("index", a["index"] or None)
    for f in a["flags"]:
        add(f, "true")
    return out


def literal(name, fields, depth):
    line = f"{name} {{ " + ", ".join(fields) + " }"
    if len(line) + 4 * depth <= 110:
        return line
    pad = PAD * (depth + 1)
    return f"{name} {{\n" + "".join(f"{pad}{f},\n" for f in fields) + PAD * depth + "}"


def command(c, depth):
    out = ["name: " + text(c["name"])]
    for key, field in [("about", "about"), ("version", "version"), ("help_template", "template"),
                       ("after_help", "after_help"), ("after_long_help", "after_long_help"),
                       ("override_usage", "usage")]:
        if c[field]:
            out.append(f"{key}: {text(c[field])}")
    if c["max_term_width"]:
        out.append(f"max_term_width: {c['max_term_width']}")
    out += [f"{s}: true" for s in c["settings"] if s != "trailing_var_arg"]
    if "trailing_var_arg" in c["settings"]:  # an old spelling of the argument's own setting
        [a for a in c["args"] if not a["short"] and not a["long"]][-1]["flags"].append("trailing_var_arg")

    def many(key, items):
        if items:
            pad = PAD * (depth + 2)
            out.append(f"{key}: [\n" + "".join(f"{pad}{i},\n" for i in items) + PAD * (depth + 1) + "]")

    ids = [a["id"] for a in c["args"]]
    groups = c["groups"]
    if len(groups) == 1 and groups[0]["args"] == ids:
        out.append("struct_name: " + text(groups[0]["id"]))
        groups = []
    many("groups", [literal("Group", ["id: " + text(g["id"]), "args: " + texts(g["args"])], depth + 2) for g in groups])
    many("args", [literal("Arg", arg(a), depth + 2) for a in c["args"]])
    many("subcommands", [command(s, depth + 2) for s in c["subcommands"]])
    pad = PAD * (depth + 1)
    return "Command {\n" + "".join(f"{pad}{f},\n" for f in out) + PAD * depth + "}"


class Fields(dict):
    """An object of commands.jsonl, which leaves out empty fields."""

    def __missing__(self, key):
        return [] if key in ("args", "subcommands", "groups", "settings", "aliases", "short_aliases", "flags", "requires", "r_ifs") else None


for line in sys.stdin:
    spec = json.loads(line, object_hook=lambda d: Fields(d))
    if spec["tool"] == sys.argv[1]:
        print(command(spec["cmd"], int(sys.argv[2]) if len(sys.argv) > 2 else 0))
