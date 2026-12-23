#!/usr/bin/env python3
"""Writes the cases of `fixtures/cases.txt` to stdout. The files named as arguments are added as cases of their own."""
import base64, json, os, random, re, struct, sys, zlib

NS = 'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"'
out = []


def raw(name, svg, w=200, h=200, scale=1):
    assert "\n=== " not in svg
    out.append(f"=== {name} {w} {h} {scale}\n{svg}\n")


def case(name, body, size=64, defs="", attrs="", scale=1):
    d = f"<defs>{defs}</defs>" if defs else ""
    raw(name, f'<svg {NS} viewBox="0 0 {size} {size}" width="{size}" height="{size}" {attrs}>{d}{body}</svg>', scale=scale)


def many(name, bodies, **k):
    for i, b in enumerate(bodies):
        if isinstance(b, tuple):
            case(f"{name}-{i + 1}", b[1], defs=b[0], **k)
        else:
            case(f"{name}-{i + 1}", b, **k)


# Shapes
many("shape", [
    '<rect x="8" y="8" width="48" height="40"/>',
    '<rect x="8.3" y="8.7" width="47.5" height="40.2" fill="#c33"/>',
    '<rect x="8" y="8" width="48" height="40" rx="10" fill="teal"/>',
    '<rect x="8" y="8" width="48" height="40" rx="50" ry="8" fill="teal"/>',
    '<rect x="8" y="8" width="48" height="40" ry="12" fill="navy"/>',
    '<rect x="10%" y="10%" width="50%" height="25%" fill="orange"/>',
    '<circle cx="32" cy="32" r="20" fill="green"/>',
    '<ellipse cx="32" cy="32" rx="26" ry="12" fill="purple"/>',
    '<ellipse cx="32" cy="32" rx="26" fill="purple"/>',
    '<line x1="5" y1="5" x2="60" y2="50" stroke="black"/>',
    '<polyline points="5,5 20,50 35,10 50,50 60 20" fill="none" stroke="blue" stroke-width="3"/>',
    '<polygon points="32,4 60,60 4,24 60,24 4,60" fill="red"/>',
    '<polygon points="32,4 60,60 4,24 60,24 4,60" fill="red" fill-rule="evenodd"/>',
    '<polygon points="5,5 20,50 35" fill="red"/>',
    '<rect width="-5" height="20"/><circle r="0"/><circle cx="30" cy="30" r="9"/>',
    '<circle cx="1.5em" cy="2ex" r="10mm"/>',
    '<rect x="1pt" y="1pc" width=".3in" height="1cm" fill="#0808"/>',
    '<svg x="10" y="10" width="30" height="30" viewBox="0 0 10 10"><circle cx="5" cy="5" r="6"/></svg>',
    '<svg x="10" y="10" width="30" height="20" viewBox="0 0 10 10" preserveAspectRatio="xMaxYMid slice"><circle cx="5" cy="5" r="5"/></svg>',
    '<svg x="10" y="10" width="30" height="20" viewBox="0 0 10 10" preserveAspectRatio="none" overflow="visible"><circle cx="5" cy="5" r="7"/></svg>',
])
many("path", ['<path d="%s" fill="#48a" stroke="#222"/>' % d for d in [
    "M10 10 L50 10 L30 50 Z", "m10 10 40 0 -20 40z", "M10 10H50V50H10z", "m10 10h40v40h-40z", "M10 30 C10 0 50 0 50 30 S30 60 10 40",
    "M5 30 Q20 0 32 30 T60 30", "m5 30 q15 -30 27 0 t28 0", "M10 32 A20 12 0 0 1 50 32", "M10 32 A20 12 30 1 0 50 32", "M10 32 a5 5 0 0 1 40 0z",
    "M10 32a20 12 45 01 30 10a10 20 0 1 1-20 5z", "M10,10 20,20 L30-5.5.5 10 40 40", "M10 10 L50 10 L50 50 M20 20 L30 20 L30 30 Z L10 60", "M10 10 L50 50 X 20 20", "M 10 10 A 0 10 0 0 1 50 50 Z",
    "L10 10 20 20", "M30 30", "M30 30z", "M10 10 L50 10 50 50 10 50Z M20 20 L20 40 40 40 40 20Z", "M1e1 1e1 5e1 10 30 5.0E1z",
]])
case("path-crisp", '<path d="M3 3 L61 20 L30 60z" fill="#a00" shape-rendering="crispEdges"/>')
case("path-huge", '<path d="M-100000 -100000 L100000 32 L-100000 100000z" fill="#a00"/><path d="M0 60 L1e30 1e30 L0 1e30z"/>')
case("path-thin", "".join(f'<rect x="{4 + i * 6}" y="4" width="{0.1 * (i + 1)}" height="56"/>' for i in range(9)))

# Strokes
for cap in ["butt", "round", "square"]:
    for join in ["miter", "round", "bevel"]:
        case(f"stroke-{cap}-{join}", f'<path d="M12 50 L32 12 L52 50 M10 58h10" fill="none" stroke="#264" stroke-width="8" stroke-linecap="{cap}" stroke-linejoin="{join}"/>')
many("stroke", [
    '<path d="M12 50 L20 12 L28 50" fill="none" stroke="#264" stroke-width="6" stroke-miterlimit="2"/>',
    '<path d="M12 50 L20 12 L28 50" fill="none" stroke="#264" stroke-width="6" stroke-linejoin="miter-clip" stroke-miterlimit="3"/>',
    '<circle cx="32" cy="32" r="20" fill="none" stroke="red" stroke-width="10"/>',
    '<rect x="10" y="10" width="40" height="30" fill="gold" stroke="black" stroke-width="0.4"/>',
    '<path d="M4 4 C80 10 -20 40 60 60" fill="none" stroke="black" stroke-width="5"/>',
    '<path d="M4 4 C80 10 -20 40 60 60" fill="none" stroke="black" stroke-width="0.7"/>',
    '<path d="M10 30 L10 30" stroke="black" stroke-width="10" stroke-linecap="round"/><path d="M40 30 z" stroke="black" stroke-width="10" stroke-linecap="square"/>',
    '<path d="M10 10h40v40h-40z" fill="none" stroke="black" stroke-width="4" stroke-dasharray="6 3"/>',
    '<path d="M10 10h40v40h-40z" fill="none" stroke="black" stroke-width="4" stroke-dasharray="6 3 1" stroke-dashoffset="4"/>',
    '<circle cx="32" cy="32" r="22" fill="none" stroke="black" stroke-width="3" stroke-dasharray="5" stroke-dashoffset="-3" stroke-linecap="round"/>',
    '<path d="M4 4 C80 10 -20 40 60 60" fill="none" stroke="black" stroke-width="2" stroke-dasharray="10% 2"/>',
    '<path d="M4 32h56" stroke="black" stroke-width="2" stroke-dasharray="0 6" stroke-linecap="round"/>',
    '<path d="M4 32h56" stroke="black" stroke-width="2" stroke-dasharray="-5 6"/>',
    '<rect x="10" y="10" width="40" height="30" fill="gold" stroke="blue" stroke-width="8" paint-order="stroke"/>',
    '<rect x="10" y="10" width="40" height="30" fill="gold" stroke="blue" stroke-width="8" stroke-opacity="0.5" fill-opacity="40%"/>',
    '<g transform="scale(3 1)"><path d="M4 10 L10 50 L18 10" fill="none" stroke="black" stroke-width="3"/></g>',
    '<path d="M4 20h56M4 30.5h56M20 4v56" stroke="black" stroke-width="1"/>',
])

# Colours
for i, c in enumerate(["#f00", "#00ff0080", "rgb(10%, 50%, 90%)", "rgb(10 200 30 / 50%)", "rgba(200, 10, 30, .4)", "hsl(200, 70%, 40%)", "hsla(-60 100% 50% / 0.7)",
                       "hsl(0.6turn 50% 50%)", "RebeccaPurple", "transparent", "currentColor", "none", "nosuch", "url(#no) red", "url(#no) none", "url(#no)", "hwb(1 1% 1%)", "RED", "context-fill"]):
    case(f"color-{i + 1}", f'<rect x="8" y="8" width="48" height="48" fill="{c}" color="#0a8"/>')

# Transforms
many("transform", ['<rect x="8" y="8" width="20" height="14" fill="#a40" stroke="black" transform="%s"/>' % t for t in [
    "translate(10 20)", "translate(12)", "rotate(30)", "rotate(30 32 32)", "scale(2)", "scale(2 .5)", "skewX(30)", "skewY(-20)", "matrix(1 .3 -.2 1 5 5)",
    "translate(20,20) rotate(45) scale(1.5)", "scale(0)", "scale(-1 1) translate(-60 0)", "bogus(1)", "rotate(45", "translate(10 20),rotate(10)",
]])
case("transform-origin", '<rect x="8" y="8" width="20" height="14" fill="#a40" transform="rotate(45)" transform-origin="18 15"/><rect x="30" y="30" width="20" height="14" transform="scale(1.4)" transform-origin="center"/>')
case("transform-css", '<rect x="8" y="8" width="20" height="14" style="transform: rotate(20deg) translate(10px, 4px)"/>')

# Gradients
G = '<stop offset="0" stop-color="#e33"/><stop offset=".5" stop-color="#3e3" stop-opacity=".6"/><stop offset="1" stop-color="#33e"/>'
BOX = '<rect x="6" y="10" width="52" height="40" fill="url(#g)"/>'
many("linear", [(f'<linearGradient id="g" {a}>{G}</linearGradient>', BOX) for a in [
    "", 'x2="0" y2="1"', 'x1=".3" x2=".6"', 'x1=".3" x2=".6" spreadMethod="reflect"', 'x1=".3" x2=".6" spreadMethod="repeat"',
    'gradientUnits="userSpaceOnUse" x1="10" y1="10" x2="50" y2="40"', 'gradientTransform="rotate(45 .5 .5)"', 'x1=".5" x2=".5"', 'gradientTransform="scale(0)"',
    'x1="10%" x2="90%" y2="100%"', 'gradientTransform="skewX(30)" x2=".4" spreadMethod="repeat"',
]])
many("radial", [(f'<radialGradient id="g" {a}>{G}</radialGradient>', BOX) for a in [
    "", 'r=".3"', 'cx=".3" cy=".3"', 'fx=".3" fy=".4"', 'fx=".9" fy=".9" r=".3"', 'r=".2" spreadMethod="reflect"', 'r=".2" spreadMethod="repeat"', 'fr=".2"', 'fr=".2" fx=".3" r=".4"',
    'gradientUnits="userSpaceOnUse" cx="32" cy="30" r="25" fx="20"', 'gradientTransform="rotate(20) scale(1 .5)"', 'r="0"', 'fr=".5" r=".2"', 'fr=".4" r=".4" fx=".2"',
]])
many("stops", [(f'<linearGradient id="g">{s}</linearGradient>', BOX) for s in [
    '<stop offset="0" stop-color="red"/>', "", '<stop offset="50%" stop-color="red"/><stop offset="20%" stop-color="blue"/>',
    '<stop offset=".5" stop-color="red"/><stop offset=".5" stop-color="blue"/>', '<stop stop-color="red"/><stop offset="1" stop-color="currentColor" color="lime"/>',
    '<stop offset="-1" stop-color="red"/><stop offset="2" style="stop-color:blue;stop-opacity:.2"/>',
    "".join(f'<stop offset="{i / 20}" stop-color="{"red" if i % 2 else "yellow"}"/>' for i in range(21)),
]])
case("gradient-href", '<rect x="6" y="10" width="52" height="40" fill="url(#b)"/>', defs=f'<linearGradient id="a" x2="0" y2="1">{G}</linearGradient><linearGradient id="b" xlink:href="#a" spreadMethod="repeat" y2=".4"/>')
case("gradient-stroke", '<path d="M10 50 L32 10 L54 50" fill="none" stroke="url(#g)" stroke-width="9"/>', defs=f'<linearGradient id="g">{G}</linearGradient>')
case("gradient-line", '<path d="M10 32 H54" stroke="url(#g) red" stroke-width="9"/>', defs=f'<linearGradient id="g">{G}</linearGradient>')
case("gradient-opacity", '<rect x="6" y="10" width="52" height="40" fill="url(#g)" fill-opacity=".5"/>', defs=f'<radialGradient id="g">{G}</radialGradient>')

# Structure
many("use", [
    ('<rect id="r" width="20" height="14"/>', '<use xlink:href="#r" x="10" y="10" fill="red"/><use href="#r" x="30" y="30" transform="rotate(20 30 30)" fill="blue"/>'),
    ('<symbol id="s" viewBox="0 0 10 10"><circle cx="5" cy="5" r="6"/></symbol>', '<use xlink:href="#s" x="10" y="10" width="30" height="40"/>'),
    ('<symbol id="s" viewBox="0 0 10 10" overflow="visible"><circle cx="5" cy="5" r="6"/></symbol>', '<use xlink:href="#s" x="10" y="10" width="30" height="40"/>'),
    ('<svg id="s" viewBox="0 0 10 10" width="20" height="20"><circle cx="5" cy="5" r="5"/></svg>', '<use xlink:href="#s" x="10" y="10" width="30"/>'),
    ('<g id="a"><use xlink:href="#b"/></g><g id="b"><use xlink:href="#a"/><rect width="9" height="9"/></g>', '<use xlink:href="#a"/><circle cx="30" cy="30" r="5"/>'),
    ('<g id="a" fill="green"><rect width="9" height="9"/><rect x="12" width="9" height="9" fill="inherit"/></g>', '<use xlink:href="#a" x="20" y="20" fill="red" opacity=".5"/>'),
    ('<rect id="r" width="20" height="14" fill="context-fill" stroke="context-stroke"/>', '<use xlink:href="#r" x="10" y="10" fill="red" stroke="blue"/>'),
])
many("switch", [
    '<switch><rect width="20" height="20" requiredExtensions="x"/><rect width="30" height="30" systemLanguage="de"/><rect width="40" height="40" systemLanguage="en-GB" fill="green"/><rect width="50" height="50"/></switch>',
    '<switch><g><rect width="20" height="20"/></g></switch>',
])
many("group", [
    '<g opacity=".5"><rect x="5" y="5" width="30" height="30" fill="red"/><rect x="20" y="20" width="30" height="30" fill="blue"/></g>',
    '<g opacity=".5" transform="rotate(20 32 32)"><rect x="5" y="5" width="30" height="30" fill="red"/><rect x="20" y="20" width="30" height="30" fill="blue"/></g>',
    '<g display="none"><rect width="30" height="30"/></g><g visibility="hidden"><rect width="30" height="30"/><rect x="30" y="30" width="20" height="20" visibility="visible"/></g>',
    '<g opacity="0"><rect width="30" height="30"/></g><rect x="30" width="10" height="10" opacity="30%"/>',
    '<g style="isolation:isolate"><rect x="5" y="5" width="30" height="30" fill="red"/><circle cx="40" cy="40" r="15" style="mix-blend-mode:multiply" fill="cyan"/></g>',
])
for m in "multiply screen overlay darken lighten color-dodge color-burn hard-light soft-light difference exclusion hue saturation color luminosity plus-lighter".split():
    case(f"blend-{m}", f'<rect x="4" y="4" width="40" height="40" fill="url(#g)"/><rect x="20" y="20" width="40" height="40" fill="#38a8" style="mix-blend-mode:{m}"/>', defs=f'<linearGradient id="g">{G}</linearGradient>')
raw("root-none", f"<svg {NS}><rect width='30' height='20' fill='red'/></svg>")
raw("root-width", f"<svg {NS} width='40' viewBox='0 0 20 10'><rect width='30' height='20' fill='red'/></svg>")
raw("root-percent", f"<svg {NS} width='50%' height='50%' viewBox='0 0 80 40'><circle cx='20' cy='20' r='20'/></svg>")
raw("root-slice", f"<svg {NS} width='40' height='30' viewBox='0 0 20 10' preserveAspectRatio='xMinYMin slice'><circle cx='5' cy='5' r='5'/></svg>")
raw("root-none-ratio", f"<svg {NS} width='40' height='30' viewBox='0 0 20 10' preserveAspectRatio='none'><circle cx='5' cy='5' r='5'/></svg>")
raw("root-fit", f"<svg {NS} width='400' height='300'><circle cx='200' cy='150' r='120' fill='teal'/><path d='M0 0L400 300' stroke='red'/></svg>", 60, 60)
raw("root-scale", f"<svg {NS} width='20' height='15'><circle cx='10' cy='7' r='5.5' fill='teal'/><path d='M0 0L20 15' stroke='red'/></svg>", 200, 200, 3.3)
raw("root-background", f"<svg {NS} width='20' height='15' style='background-color:#ff08'><circle cx='10' cy='7' r='5.5' fill='teal'/></svg>")
raw("no-namespace", "<svg width='20' height='15'><rect width='9' height='9'/></svg>")
raw("no-size", f"<svg {NS} width='0' height='15'><rect width='9' height='9'/></svg>")
raw("entity", f"<!DOCTYPE svg [<!ENTITY c 'teal'><!ENTITY r '<rect width=\"9\" height=\"9\" fill=\"&c;\"/>'>]><svg {NS} width='20' height='15'>&r;<rect x='10' width='9' height='9' fill='&c;'/></svg>")

# Style sheets
SHAPES = '<g id="top"><rect class="a b" x="4" y="4" width="16" height="16"/><rect class="b" x="24" y="4" width="16" height="16"/><circle id="c" cx="12" cy="34" r="8" data-k="v-1 w"/><g><circle cx="32" cy="34" r="8"/></g></g>'
many("style", [f"<style>{s}</style>{SHAPES}" for s in [
    "rect{fill:red}", ".a{fill:red}.b{fill:blue}", ".b{fill:blue}.a{fill:red}", "#c{fill:lime} circle{fill:red}", "rect.a.b{fill:red} .a{fill:blue}", "g circle{fill:red}", "g > g > circle{fill:red}",
    "g > circle{fill:red}", "rect + rect{fill:red}", "[data-k]{fill:red}", '[data-k="v-1 w"]{fill:red}', "[data-k~=w]{fill:red}", "[data-k|=v]{fill:red}", "[data-k^=v]{fill:red}", "[data-k$=w]{fill:red}",
    "[data-k*='1 ']{fill:red}", "rect:first-child{fill:red}", "*{fill:red}", "rect,circle{stroke:red;fill:none}", "rect{fill:red !important}.a{fill:blue}", "/* c */ rect /* d */ {/* e */fill/**/:/**/red;}",
    "@import url(x); rect{fill:red}", "@media print{rect{fill:blue}} rect{fill:red}", "rect{fill:red;;stroke:blue;stroke-width:2px}", "rect{fill:red", "rect:hover{fill:red}", "circle ~ g{fill:red}", "RECT{fill:red}",
    "<![CDATA[rect{fill:red}]]>", "svg #top .b{fill:red} .b{fill:green}", "rect{fill:nosuch;fill:red}", ".a{opacity:.5;fill:rgb(10,200,10)}", "@font-face{src:url(a)} rect{fill:red}",
]])
case("style-inline", '<style>rect{fill:red}</style><rect width="20" height="20" fill="blue" style="fill:green"/><rect y="30" width="20" height="20" fill="blue" style="/* a */ stroke : black ; bogus ; stroke-width: 3"/>')
case("style-marker", '<style>path{marker:url(#m)}</style><path d="M10 10L50 10 50 50" fill="none" stroke="black"/>', defs='<marker id="m" markerWidth="6" markerHeight="6" refX="3" refY="3"><circle cx="3" cy="3" r="3" fill="red"/></marker>')

# Clips and masks
many("clip", [
    ('<clipPath id="c"><circle cx="32" cy="32" r="20"/></clipPath>', '<rect width="64" height="64" fill="teal" clip-path="url(#c)"/>'),
    ('<clipPath id="c"><rect x="10" y="10" width="20" height="40"/><circle cx="36" cy="32" r="14"/></clipPath>', '<rect width="64" height="64" fill="teal" clip-path="url(#c)"/>'),
    ('<clipPath id="c" clipPathUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".4"/></clipPath>', '<rect x="10" y="4" width="40" height="56" fill="teal" clip-path="url(#c)"/>'),
    ('<clipPath id="c"><path d="M32,4 60,60 4,24 60,24 4,60z" clip-rule="evenodd"/></clipPath>', '<rect width="64" height="64" fill="teal" clip-path="url(#c)"/>'),
    ('<clipPath id="d"><rect width="32" height="64"/></clipPath><clipPath id="c" clip-path="url(#d)"><circle cx="32" cy="32" r="20"/></clipPath>', '<rect width="64" height="64" fill="teal" clip-path="url(#c)"/>'),
    ('<clipPath id="d"><rect width="64" height="32"/></clipPath><clipPath id="c"><circle cx="32" cy="32" r="20" clip-path="url(#d)"/><rect x="4" y="50" width="50" height="8"/></clipPath>', '<rect width="64" height="64" fill="teal" clip-path="url(#c)"/>'),
    ('<clipPath id="c" transform="rotate(20 32 32)"><rect x="16" y="16" width="32" height="32"/></clipPath>', '<g clip-path="url(#c)" opacity=".7"><rect width="64" height="32" fill="teal"/><rect y="32" width="64" height="32" fill="red"/></g>'),
    ('<clipPath id="c"/>', '<rect width="64" height="64" fill="teal" clip-path="url(#c)"/>'),
    ("", '<rect width="64" height="64" fill="teal" clip-path="url(#no)"/>'),
    ('<clipPath id="c"><rect x="16" y="16" width="32" height="32" clip-path="url(#c)"/></clipPath>', '<rect width="64" height="64" fill="teal" clip-path="url(#c)"/><rect width="9" height="9"/>'),
    ('<rect id="r" x="16" y="16" width="32" height="32"/><clipPath id="c"><use xlink:href="#r" transform="rotate(10)"/></clipPath>', '<rect width="64" height="64" fill="teal" clip-path="url(#c)"/>'),
    ('<clipPath id="c"><text x="4" y="44" font-family="DejaVu Sans" font-size="36">Clip</text></clipPath>', '<rect width="64" height="64" fill="teal" clip-path="url(#c)"/>'),
])
many("mask", [
    (f'<linearGradient id="g"><stop stop-color="white"/><stop offset="1"/></linearGradient><mask id="m"><rect width="64" height="64" fill="url(#g)"/></mask>', '<rect width="64" height="64" fill="teal" mask="url(#m)"/>'),
    ('<mask id="m" mask-type="alpha"><circle cx="32" cy="32" r="20" opacity=".6"/></mask>', '<rect width="64" height="64" fill="teal" mask="url(#m)"/>'),
    ('<mask id="m" maskUnits="userSpaceOnUse" x="10" y="10" width="30" height="30"><rect width="64" height="64" fill="white"/></mask>', '<rect width="64" height="64" fill="teal" mask="url(#m)"/>'),
    ('<mask id="m" maskContentUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".4" fill="#fa0"/></mask>', '<rect x="10" y="4" width="40" height="56" fill="teal" mask="url(#m)"/>'),
    ('<mask id="n"><rect width="32" height="64" fill="white"/></mask><mask id="m" mask="url(#n)"><circle cx="32" cy="32" r="20" fill="white"/></mask>', '<g transform="rotate(10)"><rect width="64" height="64" fill="teal" mask="url(#m)"/></g>'),
    ('<mask id="m"/>', '<rect width="64" height="64" fill="teal" mask="url(#m)"/>'),
    ('<mask id="m"><rect width="64" height="64" fill="white" mask="url(#m)"/></mask>', '<rect width="64" height="64" fill="teal" mask="url(#m)"/><rect width="9" height="9"/>'),
])

# Markers and patterns
A = '<path d="M0 0L6 3L0 6z" fill="red"/>'
LINE = '<path d="M10 10L50 14 40 50 14 40" fill="none" stroke="black" stroke-width="2" marker-start="url(#m)" marker-mid="url(#m)" marker-end="url(#m)"/>'
many("marker", [(f'<marker id="m" {a}>{A}</marker>', b) for a, b in [
    ('markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto"', LINE), ('markerWidth="6" markerHeight="6" refX="3" refY="3"', LINE),
    ('markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto-start-reverse"', LINE), ('markerWidth="6" markerHeight="6" refX="3" refY="3" orient="30"', LINE),
    ('markerWidth="10" markerHeight="10" refX="3" refY="3" orient="auto" markerUnits="userSpaceOnUse"', LINE), ('viewBox="0 0 6 6" markerWidth="4" markerHeight="3" refX="3" refY="3" orient="auto"', LINE),
    ('markerWidth="3" markerHeight="3" refX="3" refY="3" overflow="visible"', LINE),
    ('markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto"', '<path d="M10 30 C20 0 40 60 54 30 Q50 60 30 55z" fill="none" stroke="black" marker-start="url(#m)" marker-mid="url(#m)" marker-end="url(#m)"/>'),
    ('markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto"', '<line x1="10" y1="10" x2="50" y2="50" stroke="black" stroke-width="2" marker-end="url(#m)"/><rect x="30" y="4" width="20" height="10" marker-mid="url(#m)" marker-end="url(#m)"/>'),
]])
case("marker-context", '<path d="M10 10L50 14 40 50" fill="none" stroke="green" stroke-width="3" marker-end="url(#m)"/>', defs='<marker id="m" markerWidth="6" markerHeight="6" refX="3" refY="3"><circle cx="3" cy="3" r="3" fill="context-stroke"/></marker>')
P = '<rect width="5" height="5" fill="red"/><circle cx="7" cy="7" r="2.5" fill="blue"/>'
many("pattern", [(f'<pattern id="g" {a}>{P}</pattern>', BOX) for a in [
    'width="10" height="10" patternUnits="userSpaceOnUse"', 'width=".25" height=".25"', 'width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(30) scale(.7)"',
    'width="10" height="10" patternUnits="userSpaceOnUse" viewBox="0 0 10 20"', 'x="3" y="4" width="13.3" height="7.7" patternUnits="userSpaceOnUse"', 'width="0" height="10"',
    'width=".3" height=".3" patternContentUnits="objectBoundingBox"',
]])
case("pattern-nested", BOX, defs='<pattern id="h" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="2" height="2"/></pattern><pattern id="g" width="16" height="16" patternUnits="userSpaceOnUse"><rect width="12" height="12" fill="url(#h)" stroke="red"/></pattern>')
case("pattern-href", '<circle cx="32" cy="32" r="24" fill="url(#g)" stroke="url(#g)" stroke-width="6" stroke-opacity=".5"/>', defs=f'<pattern id="a" width="10" height="10" patternUnits="userSpaceOnUse">{P}</pattern><pattern id="g" xlink:href="#a" width="14"/>')
case("pattern-self", BOX + '<rect width="5" height="5"/>', defs='<pattern id="g" width="16" height="16" patternUnits="userSpaceOnUse"><rect width="12" height="12" fill="url(#g)"/></pattern>')


def png(w, h, px, color=6):
    rows = b"".join(b"\0" + b"".join(bytes(px(x, y)) for x in range(w)) for y in range(h))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, color, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


IMG = "data:image/png;base64," + base64.b64encode(png(8, 6, lambda x, y: (x * 36, y * 50, 128, 255 if (x + y) % 3 else 90))).decode()
GIF = "data:image/gif;base64," + base64.b64encode(b"GIF89a\x02\0\x02\0\x91\0\0\xff\0\0\0\xff\0\0\0\xff\xff\xff\xff!\xf9\4\0\0\0\0\0,\0\0\0\0\2\0\2\0\0\2\3\x44\x34\x05\0;").decode()
INNER = base64.b64encode(f'<svg {NS} width="20" height="10"><rect width="20" height="10" fill="gold"/><circle cx="10" cy="5" r="4" fill="red"/></svg>'.encode()).decode()
many("image", [
    f'<image x="8" y="8" width="48" height="48" xlink:href="{IMG}"/>', f'<image x="8" y="8" width="48" height="48" href="{IMG}" image-rendering="optimizeSpeed"/>',
    f'<image x="8" y="8" width="48" height="48" href="{IMG}" preserveAspectRatio="xMinYMax slice"/>', f'<image x="8" y="8" width="48" height="48" href="{IMG}" preserveAspectRatio="none" image-rendering="smooth"/>',
    f'<image x="8" y="8" href="{IMG}"/>', f'<image x="8" y="8" width="30" href="{IMG}" transform="rotate(20)" opacity=".5"/>', f'<image width="60" height="60" href="{GIF}" image-rendering="pixelated"/>',
    f'<image x="4" y="4" width="50" height="50" href="data:image/svg+xml;base64,{INNER}"/>',
    "<image x='4' y='4' width='50' height='50' href='data:image/svg+xml;utf8,<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 9 9\"><circle cx=\"5\" cy=\"5\" r=\"4\"/></svg>'/>".replace("<svg", "&lt;svg").replace("<circle", "&lt;circle").replace("</svg", "&lt;/svg"),
    '<image width="20" height="20" href="/etc/hostname"/><image width="20" height="20" href="data:image/png;base64,AAAA"/><rect width="5" height="5"/>',
])

# Pictures that `omb_bun_image` has for its own tests, as they stand in a file of any SVG.
for line in open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../bun_image/fixtures/pictures.jsonl")):
    p = json.loads(line)
    if p.get("name") in ("jpeg", "progressive jpeg", "jpeg with a profile", "jpeg turned 6", "webp", "webp with alpha", "lossless webp"):
        case("image-" + p["name"].replace(" ", "-"), f'<image x="2" y="2" width="60" height="60" href="data:image/{p["metadata"]["format"]};base64,{p["input"]}"/>')

# Filters
SRC = '<g filter="url(#f)"><rect x="14" y="14" width="24" height="24" fill="#d33"/><circle cx="40" cy="40" r="10" fill="#3ad" fill-opacity=".7"/></g>'
FE = {
    "blur": '<feGaussianBlur stdDeviation="1"/>', "blur-big": '<feGaussianBlur stdDeviation="4"/>', "blur-xy": '<feGaussianBlur stdDeviation="5 0"/>', "blur-zero": '<feGaussianBlur stdDeviation="0"/>',
    "blur-srgb": '<feGaussianBlur stdDeviation="3" color-interpolation-filters="sRGB"/>', "offset": '<feOffset dx="6" dy="-4"/>', "flood": '<feFlood flood-color="gold" flood-opacity=".5"/>',
    "shadow": '<feDropShadow dx="3" dy="4" stdDeviation="2" flood-color="navy" flood-opacity=".7"/>', "shadow-srgb": '<feDropShadow dx="3" dy="4" stdDeviation="1" color-interpolation-filters="sRGB"/>',
    "merge": '<feGaussianBlur in="SourceAlpha" stdDeviation="3" result="b"/><feOffset dx="3" dy="3"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge>',
    "blend": '<feFlood flood-color="gold"/><feBlend in="SourceGraphic" mode="multiply"/>', "in": '<feFlood flood-color="gold"/><feComposite in2="SourceGraphic" operator="in"/>',
    "out": '<feFlood flood-color="gold"/><feComposite in2="SourceGraphic" operator="out"/>', "atop": '<feFlood flood-color="gold" x="20" width="20"/><feComposite in2="SourceGraphic" operator="atop"/>',
    "xor": '<feFlood flood-color="gold" x="20" width="20"/><feComposite in2="SourceGraphic" operator="xor"/>', "lighter": '<feFlood flood-color="#430"/><feComposite in2="SourceGraphic" operator="lighter"/>',
    "arithmetic": '<feFlood flood-color="gold"/><feComposite in2="SourceGraphic" operator="arithmetic" k1=".4" k2=".2" k3=".6" k4=".1"/>',
    "matrix": '<feColorMatrix values="0 1 0 0 0 0 0 1 0 0 1 0 0 0 0 0 0 0 .8 0"/>', "saturate": '<feColorMatrix type="saturate" values=".2"/>', "hue": '<feColorMatrix type="hueRotate" values="90"/>',
    "luminance": '<feColorMatrix type="luminanceToAlpha"/>',
    "transfer": '<feComponentTransfer><feFuncR type="table" tableValues="1 .2 0"/><feFuncG type="discrete" tableValues="0 .5 1"/><feFuncB type="gamma" amplitude="2" exponent=".5"/><feFuncA type="linear" slope=".6" intercept=".1"/></feComponentTransfer>',
    "convolve": '<feConvolveMatrix kernelMatrix="0 -1 0 -1 5 -1 0 -1 0"/>', "convolve-edge": '<feConvolveMatrix order="3 1" kernelMatrix="1 0 -1" edgeMode="wrap" bias=".5" preserveAlpha="true"/>',
    "convolve-none": '<feConvolveMatrix order="5" kernelMatrix="' + "1 " * 25 + '" edgeMode="none" targetX="0"/>', "erode": '<feMorphology radius="3"/>', "dilate": '<feMorphology operator="dilate" radius="4 1"/>',
    "displace": '<feTurbulence baseFrequency=".05"/><feDisplacementMap in="SourceGraphic" in2="result1" scale="20" xChannelSelector="R" yChannelSelector="G"/>',
    "noise": '<feTurbulence baseFrequency=".07" numOctaves="3" seed="4"/>', "fractal": '<feTurbulence type="fractalNoise" baseFrequency=".07 .02" numOctaves="2"/>', "stitch": '<feTurbulence baseFrequency=".07" stitchTiles="stitch" numOctaves="2"/>',
    "tile": '<feFlood flood-color="gold" x="10" y="10" width="7" height="7"/><feOffset dx="0"/><feTile x="8" y="8" width="40" height="40"/>', "tile2": '<feOffset x="12" y="12" width="13" height="11"/><feTile/>',
    "image": '<feImage href="#pic" x="10" y="10"/>', "image-data": f'<feImage href="{IMG}" x="10" y="10" width="30" height="30"/>',
    "distant": '<feDiffuseLighting surfaceScale="4" lighting-color="#fc8"><feDistantLight azimuth="40" elevation="35"/></feDiffuseLighting>',
    "point": '<feGaussianBlur in="SourceAlpha" stdDeviation="2"/><feSpecularLighting surfaceScale="5" specularConstant=".8" specularExponent="12" lighting-color="white"><fePointLight x="10" y="10" z="30"/></feSpecularLighting>',
    "spot": '<feDiffuseLighting surfaceScale="2"><feSpotLight x="10" y="10" z="40" pointsAtX="35" pointsAtY="35" limitingConeAngle="25" specularExponent="4"/></feDiffuseLighting>',
    "empty": "", "bad": "<feBogus/>", "region": '<feFlood flood-color="gold" x="20" y="22" width="15" height="9"/>',
}
for k, v in FE.items():
    case(f"filter-{k}", SRC, defs=f'<filter id="f">{v}</filter><rect id="pic" width="12" height="20" fill="lime"/>')
case("filter-turned", f'<g transform="rotate(25 32 32) scale(.8)">{SRC}</g>', defs=f'<filter id="f">{FE["shadow"]}</filter>')
case("filter-units", SRC, defs='<filter id="f" filterUnits="userSpaceOnUse" x="10" y="10" width="40" height="40" primitiveUnits="objectBoundingBox"><feOffset dx=".2"/><feGaussianBlur stdDeviation=".05"/></filter>')
case("filter-two", '<rect x="14" y="14" width="24" height="24" fill="#d33" filter="url(#f) blur(1px)"/>', defs=f'<filter id="f">{FE["offset"]}</filter>')
case("filter-missing", '<rect x="14" y="14" width="24" height="24" filter="url(#no)"/><rect width="9" height="9"/>')
many("filter-function", [f'<rect x="14" y="14" width="24" height="24" fill="#d63" filter="{f}"/>' for f in [
    "blur(2)", "drop-shadow(3 4 2 blue)", "brightness(150%)", "contrast(.4)", "grayscale(.6)", "hue-rotate(80deg)", "invert(.8)", "opacity(.4)", "saturate(2)", "sepia()", "grayscale() blur(1)", "bogus(1)", "none",
]])

# Text
T = 'font-family="DejaVu Sans" font-size="16"'


def attrs(a):
    """The usual attributes of a text with `a` in place of those of the same name."""
    given = {k for k, _ in re.findall(r'([\w:-]+)=("[^"]*")', a)}
    return a + "".join(f" {k}={v}" for k, v in re.findall(r'([\w:-]+)=("[^"]*")', f'x="4" y="24" {T}') if k not in given)


many("text", [f'<text {attrs(a)}>{t}</text>' for a, t in [
    ("", "Hello"), ("", "AVATAR To"), ("", "office fi fl"), ('fill="red" stroke="blue" stroke-width=".5"', "Hello"), ('text-anchor="middle" x="32"', "Hello"), ('text-anchor="end" x="60"', "Hello"),
    ('x="4 16 40"', "Hello"), ('y="20 30 40 50"', "Hello"), ('dx="0 5 5" dy="0 5 -5"', "Hello"), ('rotate="0 20 40"', "Hello"), ('letter-spacing="4"', "Hello"), ('letter-spacing="2" word-spacing="6"', "a b c"),
    ('textLength="56"', "Hello"), ('textLength="30" lengthAdjust="spacingAndGlyphs"', "Hello"), ('text-decoration="underline"', "Hello"), ('text-decoration="line-through overline" ', "Hello"),
    ('font-weight="bold"', "Hello"), ('font-style="italic"', "Hello"), ('font-family="DejaVu Sans Mono"', "Hello"), ('font-family="monospace"', "Hello"), ('font-family="Nope, serif"', "Hello"), ('font-family="Nope"', "Hello"),
    ('kerning="0"', "AVATAR"), ('style="font-kerning:none"', "AVATAR"), ('font-variant="small-caps"', "Hello"), ("", "é e&#x301; a&#x308; x&#x323;"), ("", "Привет"), ("", "αβγ"), ("", "a&#x2500;b"), ("", "שלום abc"),
    ('transform="rotate(20)"', "Hello"), ('font-size="30"', "Ag"), ('font-size="7"', "tiny words here"), ('fill="url(#no) red"', "x"), ('opacity=".5"', "Hello"), ('xml:space="preserve"', " a  b "), ("", " a  b \n c "),
    ('text-rendering="optimizeSpeed"', "Hello"), ('font-size="0"', "Hello"), ('writing-mode="tb" x="20" y="8"', "Hey"), ('fill="none" stroke="black"', "Hello"), ('font="bold 20px DejaVu Sans"', "Hi"), ("", "a&#x1F600;b &#x2705;"), ('font-size="40" rotate="20" fill="red" text-decoration="underline"', "&#x2B50;x"), ("", "a&#x2002;b&#x2009;c&#x3000;d&#x202f;e&#x2007;f"), ('visibility="hidden"', "x"),
    ('style="font:italic 18px \'DejaVu Sans\'"', "Hi"),
]])
for b in ["middle", "central", "hanging", "mathematical", "text-before-edge", "text-after-edge", "alphabetic", "ideographic"]:
    case(f"text-baseline-{b}", f'<path d="M0 32h64" stroke="red"/><text x="4" y="32" {T} dominant-baseline="{b}">Agp</text>')
many("tspan", [f'<text x="4" y="24" {T}>{t}</text>' for t in [
    'A<tspan fill="red">B</tspan>C', 'A<tspan font-size="24" font-weight="bold">B</tspan>C', 'A<tspan x="4" dy="20">line 2</tspan>', 'x<tspan baseline-shift="super" font-size="60%">2</tspan>+y<tspan baseline-shift="sub">i</tspan>',
    'A<tspan baseline-shift="30%">B</tspan>', 'one <tspan text-decoration="underline">two</tspan> 3', '<tspan x="4" y="20">a</tspan><tspan x="30" y="40">b</tspan>', 'A <tspan display="none">B</tspan> C', 'A<tspan visibility="hidden">B</tspan>C',
    '<tspan text-anchor="end" x="60">end</tspan>', 'o<tspan font-style="italic">f<tspan fill="green">f</tspan>i</tspan>ce', '<tspan dy="5">a</tspan><tspan dy="5">b</tspan><tspan dy="5">c</tspan>', 'a<title>no</title>b',
]])
many("text-path", [('<path id="p" d="M4 40 C20 0 44 0 60 40"/><rect id="q" x="10" y="14" width="40" height="36"/>', f'<use xlink:href="#p" fill="none" stroke="#ccc"/><text {T} {a}><textPath xlink:href="{h}" {b}>{t}</textPath></text>') for a, h, b, t in [
    ("", "#p", "", "On a curve"), ("", "#p", 'startOffset="50%" text-anchor="middle"', "mid"), ("", "#p", 'startOffset="10"', "much too long for it"), ("", "#q", "", "Around the box"), ('dy="-4"', "#p", "", "above"), ("", "#no", "", "gone"),
    ("", "#p", "", 'a<tspan fill="red" dy="5">b</tspan>c'),
]])
case("text-gradient", f'<text {attrs('y="40" font-size="30" fill="url(#g)"')}>Grad</text>', defs=f'<linearGradient id="g">{G}</linearGradient>')
case("text-box-units", f'<text {attrs('y="40" font-size="26" clip-path="url(#c)"')}>Clip</text>', defs='<clipPath id="c" clipPathUnits="objectBoundingBox"><rect width=".5" height="1"/></clipPath>')
case("text-shadow", f'<text {attrs('y="40" font-size="26" filter="url(#f)"')}>Glow</text>', defs=f'<filter id="f">{FE["shadow"]}</filter>')
case("text-tref", f'<text x="4" y="40" {T}><tref xlink:href="#t"/></text>', defs='<text id="t">ref</text>')

# Mixtures
rnd = random.Random(7)
for i in range(40):
    r = lambda a, b: round(rnd.uniform(a, b), 2)
    col = lambda: "#%06x" % rnd.randrange(1 << 24)
    parts = []
    for _ in range(rnd.randrange(2, 7)):
        a = f'fill="{rnd.choice([col(), "none", "url(#g)", "url(#h)"])}" stroke="{rnd.choice([col(), "none", "url(#g)"])}" stroke-width="{r(.2, 9)}" opacity="{rnd.choice([1, 1, r(.1, 1)])}" transform="{rnd.choice(["", f"rotate({r(-90, 90)} 32 32)", f"skewX({r(-30, 30)})", f"scale({r(.3, 2)} {r(.3, 2)})"])}"'
        a += rnd.choice(["", "", f' stroke-dasharray="{r(1, 9)} {r(1, 5)}"', ' stroke-linejoin="round" stroke-linecap="round"'])
        parts.append(rnd.choice([
            f'<rect x="{r(0, 40)}" y="{r(0, 40)}" width="{r(1, 40)}" height="{r(1, 40)}" rx="{r(0, 9)}" {a}/>', f'<circle cx="{r(0, 64)}" cy="{r(0, 64)}" r="{r(1, 30)}" {a}/>',
            f'<path d="M{r(0, 64)} {r(0, 64)}C{r(-20, 84)} {r(-20, 84)} {r(-20, 84)} {r(-20, 84)} {r(0, 64)} {r(0, 64)}Q{r(-20, 84)} {r(-20, 84)} {r(0, 64)} {r(0, 64)}A{r(3, 30)} {r(3, 30)} {r(0, 90)} {rnd.randrange(2)} {rnd.randrange(2)} {r(0, 64)} {r(0, 64)}{rnd.choice(["z", ""])}" {a}/>',
            f'<text x="{r(0, 20)}" y="{r(10, 60)}" font-family="{rnd.choice(["DejaVu Sans", "monospace"])}" font-size="{r(6, 30)}" {a}>{rnd.choice(["Text", "WAVE", "fit"])}</text>',
        ]))
    case(f"mix-{i + 1}", "".join(parts), defs=f'<linearGradient id="g" x1="{r(0, 1)}" y1="{r(0, 1)}">{G}</linearGradient><radialGradient id="h" fx="{r(0, 1)}">{G}</radialGradient>')

for f in sys.argv[1:]:
    raw(os.path.splitext(os.path.basename(f))[0], open(f).read().strip(), 480, 360)
sys.stdout.write("\n" + "".join(out))
