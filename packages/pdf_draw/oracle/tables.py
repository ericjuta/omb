"""Writes `page/name_tables.blood`, `page/foxit_fonts.blood` and `page/cmyk_profile.blood`.

    python3 tables.py HAYRO_FONT HAYRO_INTERPRET PACKAGE

The first two are the unpacked crates hayro-font 0.6.0 and hayro-interpret 0.10.0, the last is this package.
"""
import base64, re, sys

font, interpret, package = sys.argv[1:4]


def rust(name):
    return open(f"{font}/src/generated/{name}.rs", encoding="utf-8").read()


def by_code(name):
    text = re.search(r"phf::Map<u8, &'static str> = phf_map! \{(.*?)\n\}", rust(name), re.S).group(1)
    return {int(c): n for c, n in re.findall(r'(\d+)_u8 => "([^"]*)"', text)}


def text_const(name, words, note):
    lines, line = [], ""
    for w in words:
        if len(line) + len(w) + 1 > 118:
            lines.append(line)
            line = ""
        line += w + " "
    lines.append(line)
    body = "".join(f'    "{l}",\n' for l in lines)
    return f"/// {note}\nconst {name}: [str; {len(lines)}] = [\n{body}]\n"


out = ["""/// What the codes of the standard encodings are called and how wide the glyphs of the 14 standard fonts are, from the tables of
/// hayro-font 0.6 (`src/generated/`, MIT or Apache-2.0), which took the encodings from PDFBox (Apache-2.0) and the widths
/// from Adobe's font metrics. Made by `oracle/tables.py`.
namespace omb_pdf_draw
"""]
for const, name, note in [
    ("STANDARD_NAMES", "standard", "Codes and names of the standard encoding."),
    ("MAC_ROMAN_NAMES", "mac_roman", "Codes and names of MacRomanEncoding."),
    ("MAC_OS_NAMES", "mac_os_roman", "What the Macintosh has beyond MacRomanEncoding."),
    ("WIN_ANSI_NAMES", "win_ansi", "Codes and names of WinAnsiEncoding."),
    ("MAC_EXPERT_NAMES", "mac_expert", "Codes and names of MacExpertEncoding."),
    ("SYMBOL_NAMES", "symbol", "Codes and names of the font Symbol."),
    ("DINGBATS_NAMES", "zapf_dings", "Codes and names of the font ZapfDingbats."),
]:
    table = by_code(name)
    out.append(text_const(const, [f"{c} {table[c]}" for c in sorted(table)], note))

metrics = {}
for name, body in re.findall(r"static (\w+): phf::Map<&'static str, f32> = phf_map! \{(.*?)\n\};", rust("metrics"), re.S):
    metrics[name] = dict((n, w) for n, w in re.findall(r'"([^"]*)" => ([\d.]+)_f32', body))
print({k: len(v) for k, v in metrics.items()}, file=sys.stderr)
kinds = []
for name in ["HELVETICA", "HELVETICA_BOLD", "HELVETICA_OBLIQUE", "HELVETICA_BOLD_OBLIQUE", "COURIER", "COURIER_BOLD", "COURIER_OBLIQUE",
             "COURIER_BOLD_OBLIQUE", "TIMES_ROMAN", "TIMES_BOLD", "TIMES_ITALIC", "TIMES_BOLD_ITALIC", "ZAPF_DING_BATS", "SYMBOL"]:
    same = next((k for k, v in kinds if v == metrics[name]), None)
    if same:
        print(name, "is", same, file=sys.stderr)
        continue
    kinds.append((name, metrics[name]))
    out.append(text_const(f"{name}_WIDTHS", [f"{n} {w.rstrip('0').rstrip('.') if '.' in w else w}" for n, w in metrics[name].items()],
                          "Names and widths, in thousandths of the size."))
tex = re.findall(r'"([^"]*)" => "((?:\\u\{[0-9A-Fa-f]+\})+)"', rust("tex_glyph_names"))
out.append(text_const("TEX_NAMES", [f"{n} {'_'.join(re.findall(r'[0-9A-Fa-f]{4,}', u))}" for n, u in tex], "Glyph names of TeX and their characters."))
open(f"{package}/page/name_tables.blood", "w", encoding="utf-8").write("\n".join(out))

names = ["FoxitSans", "FoxitSansBold", "FoxitSansItalic", "FoxitSansBoldItalic", "FoxitFixed", "FoxitFixedBold", "FoxitFixedItalic",
         "FoxitFixedBoldItalic", "FoxitSerif", "FoxitSerifBold", "FoxitSerifItalic", "FoxitSerifBoldItalic", "FoxitDingbats", "FoxitSymbol"]
out = ["""/// The fonts that stand in for the 14 standard ones, as bare CFF in Base64: those of PDFium, which hayro-font 0.6 has in its
/// `assets/`. Copyright 2014 The PDFium Authors, original code copyright 2014 Foxit Software Inc.; see `LICENSE-foxit`.
/// Made by `oracle/tables.py`.
namespace omb_pdf_draw

fn foxit_font(index: u64) -> Vec<u8> {
    decode_base64(match index {
""" + "".join(f"        {i} => {re.sub('(?<!^)(?=[A-Z])', '_', n).upper()},\n" for i, n in enumerate(names[:-1])) + "        _ => FOXIT_SYMBOL,\n    })\n}\n"]
for n in names:
    data = base64.b64encode(open(f"{font}/assets/{n}.pfb", "rb").read()).decode()
    out.append(f"const {re.sub('(?<!^)(?=[A-Z])', '_', n).upper()}: str = \"{data}\"\n")
open(f"{package}/page/foxit_fonts.blood", "w").write("\n".join(out))

data = base64.b64encode(open(f"{interpret}/assets/CGATS001Compat-v2-micro.icc", "rb").read()).decode()
open(f"{package}/page/cmyk_profile.blood", "w").write(f"""/// The profile that CMYK is shown with: `CGATS001Compat-v2-micro.icc` of saucecontrol's Compact ICC Profiles, which hayro-interpret
/// 0.10 has in its `assets/`. Its author gave it up to the public domain (CC0 1.0). Made by `oracle/tables.py`.
namespace omb_pdf_draw

fn cmyk_profile() -> Vec<u8> {{ decode_base64(CMYK_PROFILE) }}

const CMYK_PROFILE: str = "{data}"
""")
