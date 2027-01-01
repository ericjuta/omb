#!/usr/bin/env python3
"""Writes defaults.blood, prompts.blood, language_id.blood and capabilities.blood from upstream's files.

Run it in packages/ca_lsp: oracle/generate_data.py <upstream>/packages/coding-agent/src
"""
import json, re, sys

SRC = sys.argv[1].rstrip("/") + "/"


def lit(text):
    return json.dumps(text, ensure_ascii=False).replace("$", "$$")


def capabilities():
    source = open(SRC + "lsp/client.ts").read()
    body = re.search(r"const CLIENT_CAPABILITIES = (\{.*?\n\});", source, re.S).group(1)
    body = re.sub(r"^(\s*)(\w+):", r'\1"\2":', body, flags=re.M)
    body = re.sub(r"\{ (\w+):", r'{ "\1":', body)
    value = json.loads(re.sub(r",(\s*[}\]])", r"\1", body))
    return (
        "/// What omb tells a server that it can do, from upstream's `lsp/client.ts`. Made by `oracle/generate_data.py`; do not edit.\n"
        "namespace omb_ca_lsp\n\n"
        "const CLIENT_CAPABILITIES_JSON: str =\n    " + lit(json.dumps(value, separators=(",", ":"))) + "\n"
    )


def defaults():
    servers = json.load(open(SRC + "lsp/defaults.json"))
    text = "{" + ",\n".join(json.dumps(k) + ":" + json.dumps(v, separators=(",", ":"), ensure_ascii=False) for k, v in servers.items()) + "}"
    return (
        "/// The servers that omb knows without any configuration. Made from upstream's `lsp/defaults.json` by `oracle/generate_data.py`; do not edit.\n"
        "namespace omb_ca_lsp\n\n/// One server of the file on each line, as `\"name\": {..}`.\nconst DEFAULT_SERVERS_JSON: str =\n    " + lit(text) + "\n"
    )


def prompts():
    out = "/// Prompts, byte for byte upstream's. Made by `oracle/generate_data.py`; do not edit.\nnamespace omb_ca_lsp\n\n"
    return out + f"const LSP_PROMPT: str =\n    {lit(open(SRC + 'prompts/tools/lsp.md').read())}\n"


def language_ids():
    source = open(SRC + "utils/lang-from-path.ts").read()
    table = source[source.index("EXTENSION_LANG") : source.index("/** Final segment")]
    by_language = {}
    shared = dict(re.findall(r'^const (\w+): readonly \[string, string\] = \["[^"]+", "([^"]+)"\]', source, re.M))
    for extension, language, name in re.findall(r'^\t(\w+): (?:\["[^"]+", "([^"]+)"\]|([A-Z]+),)', table, re.M):
        by_language.setdefault(language or shared[name], []).append(extension)
    out = open("language_id.blood").read()
    head = out[: out.index("    match extension {\n")] + "    match extension {\n"
    for language, extensions in by_language.items():
        if language != "plaintext":
            head += "        " + " | ".join(lit(e) for e in extensions) + f" => {lit(language)},\n"
    return head + '        _ => "plaintext",\n    }\n}\n'


for file, make in (("defaults.blood", defaults), ("prompts.blood", prompts), ("language_id.blood", language_ids), ("capabilities.blood", capabilities)):
    text = make()
    open(file, "w").write(text)
