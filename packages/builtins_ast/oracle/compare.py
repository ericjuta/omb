#!/usr/bin/env python3
"""Runs the same `ast-grep` and `sg` commands in omp's shell and in the program of `dispatch.blood.in`, and compares them.

    systemd-run --user --scope -q -p TasksMax=200 -p RuntimeMaxSec=1800 nice -n 15 \\
        scripts/offline HOME=DIR/h XDG_CONFIG_HOME=DIR/c XDG_DATA_HOME=DIR/d XDG_STATE_HOME=DIR/s XDG_CACHE_HOME=DIR/x TMPDIR=DIR/t \\
        python3 packages/builtins_ast/oracle/compare.py DISPATCHER OMP [--cases N] [--rules N] [--seed S] [--keep REPORT]

It only starts inside a systemd scope with such a limit, so that nothing can fill the machine with processes. DISPATCHER is called by its path,
from functions of the shell, and no program of a utility's name is on PATH: whatever hands a command back to PATH finds none of it again.

Each case gets its own copy of a made-up tree. Status, standard output, standard error and what is left in the tree have to be equal, apart
from the differences that `PARITY.md` names (EXPLAINED below), which are counted by name.
To build DISPATCHER, copy the package, put `dispatch.blood.in` in it as `dispatch.blood`, name `omb_builtins_ast.dispatch.main` as its entry, and
make its `test_deps` ordinary ones.
"""
import argparse
import os
from pathlib import Path
import random
import re
import shlex
import shutil
import stat
import subprocess
import tempfile

import rules

RUST = """use std::io;

/// Adds.
pub fn add(a: i32, b: i32) -> i32 {
    let sum = foo(a, b);
    if sum > 10 { return foo(sum); }
    println!("{} é", sum);
    sum
}

pub struct Point { pub x: i32, y: i32 }

impl Point {
    pub fn new(x: i32) -> Self { Point { x, y: foo(1) } }
    fn len(&self) -> i32 { self.x * self.x + bar(self.y) }
}

pub enum Kind { A, B(i32) }
const MAX: usize = 10;
"""
TS = """import { a, b as c } from './mod';
import * as fs from 'fs';

export interface Shape { area(): number; name?: string }

export class Circle implements Shape {
  private r = 1;
  constructor(r: number) { this.r = r; }
  area() { return Math.PI * this.r * this.r; }
  static of(x) { return new Circle(foo(x)); }
}
export const make = (x: number) => foo(x, x + 1);
function inner() {
  const items = [1, 2, 3];
  items.forEach(function (i) { console.log(i, 'ü'); foo(foo(i)); });
  if (a) { foo(1) } else { foo(2,
    3) }
}
type T = string | number;
export default inner;
"""
JS = """const x = require('x');
var old = foo(1), other = foo('s');
function f(a, b) {
  // foo(9)
  return foo(a, b) + foo(a)(b);
}
class K { m() { return x.foo(1); } get p() { return 1; } }
module.exports = { f, K };
foo(1); foo(2);
"""
PY = """import os
from sys import path as p


class A(object):
    \"\"\"Doc.\"\"\"
    size = 1

    def __init__(self, x):
        self.x = foo(x)

    def _hidden(self):
        return [foo(i) for i in range(10)]


@decorated
def top(a, b=2, *args):
    print("hi", a)
    if a == b:
        print(foo(a, b))
    return a


LIMIT = 5
"""
GO = """package main

import (
\t"fmt"
\t"os"
)

type Point struct {
\tX, Y int
}

func (p Point) Len() int { return foo(p.X) }

func main() {
\tx := foo(1)
\tif err := run(x); err != nil {
\t\tfmt.Println("ä", err)
\t\tos.Exit(foo(2, 3))
\t}
}

const Max = 3
"""
JAVA = """package a.b;

import java.util.List;

public class Main extends Base {
    private int count = 0;
    public static final String NAME = "n";
    public Main() { count = foo(1); }
    public int get(int a) { return foo(a, count); }
    void quiet() { System.out.println(foo(2)); }
    interface Inner { void run(); }
    enum Color { RED, GREEN }
}
"""
C = """#include <stdio.h>
#define N 3

struct node { int v; struct node *next; };

static int foo(int a) { return a + 1; }

int main(void) {
    int x = foo(1);
    printf("%d\\n", foo(x));
    return x == 1 ? foo(2) : 0;
}
"""
CPP = """#include <vector>
namespace app {
class Box : public Base {
public:
    Box(int w) : w_(w) {}
    int area() const { return foo(w_, w_); }
private:
    int w_;
};
template <typename T> T foo(T a) { return a; }
}
int main() { auto v = app::foo(1); return foo(v); }
"""
CSS = """.a > .b { color: red; margin: 0 1px; }
@media (max-width: 10px) { #id:hover { color: blue } }
:root { --main: #fff; }
"""
JSON = """{"name": "x", "list": [1, 2, {"a": null}], "nested": {"name": "y", "ok": true}}
"""
HTML = """<!doctype html>
<div class="a"><p>text</p><p id="x">more</p></div>
"""
YAML = """name: x
list:
  - a
  - name: b
map: {k: v}
"""
BASH = """#!/bin/bash
name="x"
greet() { echo "hi $1"; foo 1; }
if [ -n "$name" ]; then greet "$name" && foo 2; fi
for i in 1 2; do echo $i; done
"""
TOML = """title = "x"
[package]
name = "y"
version = "1.0"
"""
MD = """# Title

Some `foo(1)` text.

## Part

- a
- b
"""
TSX = """import React from 'react';
export function App({ name }: { name: string }) {
  return <div className="x">{foo(name)}<Other a={1} /></div>;
}
"""

FILES = {
    'src/lib.rs': RUST, 'src/app.ts': TS, 'src/view.tsx': TSX, 'web/old.js': JS, 'web/style.css': CSS, 'web/index.html': HTML, 'py/tool.py': PY, 'go/main.go': GO,
    'java/Main.java': JAVA, 'c/main.c': C, 'c/box.cpp': CPP, 'conf/data.json': JSON, 'conf/a.yaml': YAML, 'conf/b.toml': TOML, 'run.sh': BASH, 'README.md': MD,
    'src/broken.rs': 'fn a( { foo(1);\n', 'web/broken.ts': 'function f( { return foo(1)\nlet x = ;\n', 'src/crlf.rs': 'fn a() {\r\n    foo(1);\r\n    foo(\r\n        2,\r\n    );\r\n}\r\n',
    'src/open.rs': 'fn a() { foo(1) }', 'src/empty.rs': '', 'web/long.js': ''.join(f'line({i});\n' if i % 7 else f'foo({i});\n' for i in range(1, 121)),
    '.hidden.rs': 'fn h() { foo(7) }\n', '.config/x.js': 'foo(8);\n', 'build/out.js': 'foo(9);\n', 'node_modules/m/i.js': 'foo(10);\n', 'ignored.rs': 'fn i() { foo(11) }\n',
    '.gitignore': 'build/\nignored.rs\n*.log\n', 'web/.ignore': 'long.js\n', 'notes.txt': 'foo(1)\n', 'src/a.rb': 'foo(1)\n', 'odd name.py': 'foo(1)\nfoo( 2 )\n',
    'src/nested.ts': 'foo(foo(foo(1), 2), foo(3));\nif (x) {\n  foo(\n    1,\n    2\n  );\n}\n', 'Makefile': 'all:\n\techo foo\n',
}

# Patterns and what to put in their place, and kinds, for each language.
QUERIES = {
    'rust': (['foo($A)', 'foo($$$A)', 'foo($_)', 'let $A = $B', '$A.x * $A.x', 'fn $F($$$P) -> $R { $$$B }', 'println!($$$)', 'nope($A)', 'foo($A, $B)', 'fn (', '$X', 'if $C { $$$B }', '$A + $A', 'pub struct $N { $$$ }'],
             ['call_expression', 'arguments > identifier', 'function_item call_expression', 'identifier + arguments', 'field_declaration ~ field_declaration', 'let_declaration, integer_literal', 'nope', 'a >']),
    'ts': (['foo($A)', 'foo($$$A)', 'foo($A, $$$B)', '$A.forEach($$$)', 'class $C { $$$B }', 'const $A = $B', 'import $$$ from $M', 'new $C($$$A)', 'if ($C) { $$$A } else { $$$B }', 'foo(', '$A', 'foo($A, $A)', 'function ($$$) { $$$ }', 'a; b'],
           ['call_expression', 'class_body > method_definition', 'arguments call_expression', 'ERROR', 'string, number', 'import_statement ~ import_statement', 'pair:has(x)', '']),
    'js': (['foo($A)', 'foo($$$A)', 'var $A = $B', '$F($A)', 'return $A', '$A + $B', 'foo($A)($B)', 'require($M)', 'nope()'], ['call_expression', 'program > expression_statement', 'comment', '.a']),
    'tsx': (['foo($A)', '<$T $$$A />', '<div $$$A>$$$B</div>', '$A'], ['jsx_element', 'jsx_attribute > string']),
    'python': (['foo($A)', 'print($$$A)', 'def $F($$$A): $$$B', '$A == $B', 'class $C($B): $$$X', 'self.$A = $B', 'foo($$$)', 'if $C:', '$A = $B'], ['call', 'decorated_definition > function_definition', 'block call identifier', 'import_statement']),
    'go': (['foo($A)', 'foo($$$A)', '$X := $Y', 'func $F() { $$$B }', 'if $$$A { $$$B }', 'fmt.Println($$$A)'], ['call_expression', 'parameter_list', 'if_statement call_expression']),
    'java': (['foo($A)', 'foo($$$A)', 'System.out.println($A)', 'public int $M($$$P) { $$$B }', 'return $A;'], ['method_declaration', 'class_body > field_declaration']),
    'c': (['foo($A)', 'printf($$$A)', '$A == $B', 'int $A = $B;', 'return $X;'], ['call_expression', 'preproc_include']),
    'cpp': (['foo($A)', 'foo($$$A)', 'return $A;', 'auto $V = $X;'], ['call_expression', 'class_specifier']),
    'css': (['color: $C', '.a > .b { $$$ }', '$A'], ['declaration', 'property_name']),
    'json': (['"name": $V', '[$$$A]', '{$$$}', 'null'], ['pair', 'array > number', 'string']),
    'html': (['<p>$$$A</p>', '<p id="x">$A</p>'], ['element', 'tag_name']),
    'yaml': (['name: $V', '- $A', '$K: $V'], ['block_mapping_pair', 'flow_node']),
    'bash': (['foo $A', 'echo $$$A', 'greet'], ['command', 'function_definition command', 'variable_assignment']),
    'toml': (['name = $V', 'version = "1.0"'], ['pair', 'table > pair', 'string']),
    'md': (['# $A', '## Part'], ['atx_heading', 'list_item']),
}
ALIASES = {'rust': ['rust', 'rs', 'Rust'], 'ts': ['ts', 'typescript', 'TypeScript', 'mts'], 'js': ['js', 'javascript', 'jsx'], 'tsx': ['tsx'], 'python': ['py', 'python'], 'go': ['go', 'golang'], 'java': ['java'],
           'c': ['c', 'h'], 'cpp': ['cpp', 'c++', 'cc'], 'css': ['css'], 'json': ['json'], 'html': ['html'], 'yaml': ['yaml', 'yml'], 'bash': ['bash', 'sh', 'zsh'], 'toml': ['toml'], 'md': ['md', 'markdown']}
HOME_OF = {'rust': ['src', 'src/lib.rs', 'src/crlf.rs', 'src/open.rs', 'src/broken.rs'], 'ts': ['src', 'web', 'src/app.ts', 'src/nested.ts', 'web/broken.ts'], 'js': ['web', 'web/old.js', 'web/long.js'], 'tsx': ['src/view.tsx', 'src'],
           'python': ['py', 'py/tool.py', 'odd name.py'], 'go': ['go', 'go/main.go'], 'java': ['java'], 'c': ['c', 'c/main.c'], 'cpp': ['c', 'c/box.cpp'], 'css': ['web/style.css'], 'json': ['conf', 'conf/data.json'],
           'html': ['web/index.html'], 'yaml': ['conf/a.yaml'], 'bash': ['run.sh'], 'toml': ['conf/b.toml'], 'md': ['README.md']}
STDIN = {'rust': RUST, 'ts': TS, 'js': JS, 'tsx': TSX, 'python': PY, 'go': GO, 'java': JAVA, 'c': C, 'cpp': CPP, 'css': CSS, 'json': JSON, 'html': HTML, 'yaml': YAML, 'bash': BASH, 'toml': TOML, 'md': MD}

FIXED = [
    # Usage, help, and what neither has.
    'ast-grep', 'sg', 'ast-grep --help', 'sg -h', 'ast-grep help', 'ast-grep --version', 'sg -V', 'ast-grep run --help', 'ast-grep run -h', 'sg outline --help', 'ast-grep outline -h', 'ast-grep help run', 'ast-grep help outline', 'ast-grep help nope', 'ast-grep run', 'ast-grep run -p',
    'ast-grep -U -p a', 'sg --nope', 'ast-grep run --nope -p a', 'ast-grep -p a -k b', 'ast-grep -k a --selector b', 'ast-grep -p a -l nope', 'sg run -l "" -p a', 'ast-grep -p a --json=nope', 'ast-grep -p a --json --files-with-matches',
    'ast-grep -p a -A x', 'ast-grep -p a -A 70000', 'ast-grep -p a -A 1 -C 1', 'ast-grep -p a --strictness nope', 'ast-grep -p a --debug-query', 'ast-grep -p a --heading sometimes', 'ast-grep -p a -j -1', 'ast-grep -p a --no-ignore none',
    'ast-grep lsp', 'sg completions bash', 'ast-grep -i', 'sg run -i -p a', 'ast-grep -p a --interactive', 'ast-grep outline -i', 'ast-grep -p foo lsp', 'ast-grep -p a -p b', 'ast-grep --custom-languages allow -p "foo(\\$A)" src/open.rs',
    'ast-grep --custom-languages=nope -p a', 'ast-grep outline --view nope', 'ast-grep outline --items', 'ast-grep outline --type nope src', 'ast-grep outline --match "(" src', 'ast-grep outline --match "a{2,1}" src', 'ast-grep outline --type "class, function,enum-member" src',
    'ast-grep run -- -p', 'ast-grep -p "foo(\\$A)" -- src/open.rs', 'ast-grep run src -p "foo(\\$A)" c',
    # Operands.
    'ast-grep -p "foo(\\$A)" /', 'ast-grep -p "foo(\\$A)" src/../..//../../../../../../../../../..', 'ast-grep outline /', 'ast-grep -p "foo(\\$A)" none.rs src/open.rs', 'ast-grep -p "foo(\\$A)" ./src/open.rs .//src/open.rs ././src src/ ./src//', 'ast-grep -p "foo(\\$A)" ""',
    'ast-grep -p "foo(\\$A)" notes.txt', 'ast-grep -p "foo(\\$A)" -l js notes.txt', 'ast-grep -p "foo(\\$A)" -l rust web/old.js', 'ast-grep -p "foo(\\$A)" "odd name.py"', 'cd src && ast-grep -p "foo(\\$A)" .. | sort', 'cd src && ast-grep -p "foo(\\$A)" ../web',
    'ast-grep -p "foo(\\$A)" "$PWD/src/open.rs"', 'ast-grep -p "foo(\\$A)" link.rs dirlink', 'ast-grep -p "foo(\\$A)" --follow . -l rust', 'ast-grep -p "foo(\\$A)" src/a.rb', 'ast-grep -p "foo(\\$A)" -l ruby src/a.rb', 'ast-grep -k call src/a.rb src/open.rs',
    'ast-grep -p "foo(\\$A)" noread.rs src/open.rs', 'ast-grep -p "foo(\\$A)" bytes.rs src/open.rs', 'ast-grep outline bytes.rs src/open.rs', 'ast-grep -p "foo(\\$A)" ignored.rs build/out.js', 'ast-grep -p "foo(\\$A)" .hidden.rs',
    'ast-grep -p "foo(\\$A)" noenter src', 'ast-grep -p "foo(\\$A)" src src', 'ast-grep -p "foo(\\$A)" ./.config',
    # Rewrites in place.
    'ast-grep -p "foo(\\$A)" -r "bar(\\$A)" -U', 'ast-grep -p "foo(\\$A)" -r "bar(\\$A)" -U link.rs', 'ast-grep -p "foo(\\$A)" -r "bar(\\$A)" -U readonly.rs src', 'ast-grep -k call_expression -r "bar()" -U readonly.rs src/open.rs',
    'ast-grep -p "foo(\\$A)" -r "bar(\\$A)" -U fixed/x.rs', 'ast-grep -p "foo(\\$A)" -r "foo(\\$A)" -U src', 'ast-grep -p "foo(\\$A)" -r "" -U src/open.rs', 'ast-grep -p "foo(\\$A)" -r "bar(\\$A)" -U src/open.rs src/open.rs', 'ast-grep -p "foo(\\$A)" -r x -U -l ruby src',
    'ast-grep -p "foo(\\$A)" -r x -U --no-ignore hidden --no-ignore vcs', 'ast-grep -p "foo(\\$A)" -r "bar(\\$A)" -U --follow dirlink', 'ast-grep -p "foo(\\$A)" -r "\\$\\$\\$A" -U src', 'ast-grep -p "foo(" -r "x" -U -l ts src', 'ast-grep -p "foo(" -r "x" -U src',
    'ast-grep -p "foo(\\$\\$\\$A)" -r "bar(\n  \\$\\$\\$A,\n  1)" src/nested.ts', 'ast-grep -p "foo(\\$\\$\\$A)" -r "bar(\n  \\$\\$\\$A,\n  1)" -U src/nested.ts src/crlf.rs', 'ast-grep -k arguments -r "()" -U src/nested.ts', 'ln src/open.rs hard.rs; ast-grep -p "foo(\\$A)" -r x -U src/open.rs', 'ast-grep -k arguments -r "()" --json=compact src/nested.ts',
    # Projects.
    'printf "" > sgconfig.yml; ast-grep -p "foo(\\$A)" src/open.rs', 'printf "ruleDirs: [r]\\n" > sgconfig.yml; cd src; ast-grep --inspect summary -p "foo(\\$A)" open.rs', 'printf "ruleDirs: [r]\\n" > c.yml; ast-grep -c c.yml --inspect=entity -p "foo(\\$A)" src/open.rs web',
    'ast-grep run --config none.yml -p a', 'ast-grep -cnone.yml -p a', 'ast-grep --config=none.yml outline src/open.rs', 'printf "ruleDirs:\\n- a\\n" > sgconfig.yml; ast-grep outline --view names src', 'mkdir sgconfig.yml; ast-grep -p "foo(\\$A)" src/open.rs', 'ast-grep -c src -p a',
    'printf "ruleDirs: x" > sgconfig.yml; ast-grep -p "foo(\\$A)"', 'printf "a: [" > sgconfig.yml; ast-grep -p "foo(\\$A)"', 'printf "testConfigs:\\n- snapshotDir: a\\n" > sgconfig.yml; ast-grep -p "foo(\\$A)"', 'printf "%s\\n" "- a" > sgconfig.yml; ast-grep -p a',
    'printf "just text" > sgconfig.yml; ast-grep -p a', 'printf "ruleDirs: [1, a]" > sgconfig.yml; ast-grep -p a', 'printf "utilDirs: {a: b}" > sgconfig.yml; ast-grep -p a', 'printf "~" > sgconfig.yml; ast-grep -p "foo(\\$A)" src/open.rs', 'printf "testConfigs:\\n- testDir:\\n  snapshotDir:\\n" > sgconfig.yml; ast-grep -p "foo(\\$A)" src/open.rs', 'printf "utilDirs: [~, true, 1.5, {}]" > sgconfig.yml; ast-grep -p "foo(\\$A)" src/open.rs', 'printf "utilDirs: [~, true, 1.5]" > sgconfig.yml; ast-grep -p "foo(\\$A)" src/open.rs', 'printf "5" > sgconfig.yml; ast-grep -p a', 'printf "ruleDirs: 1.5" > sgconfig.yml; ast-grep -p a', 'printf "ruleDirs: true" > sgconfig.yml; ast-grep -p a',
    'printf "testConfigs: {}" > sgconfig.yml; ast-grep -p a', 'printf "testConfigs:\\n- testDir: 1\\n" > sgconfig.yml; ast-grep -p a', 'printf "testConfigs:\\n- testDir: a\\n  snapshotDir: [b]\\n" > sgconfig.yml; ast-grep -p a', 'printf "# only\\n" > sgconfig.yml; ast-grep -p "foo(\\$A)" src/open.rs',
    # Standard input.
    'printf "" | ast-grep -p "foo(\\$A)" -l rust --stdin', 'printf "foo(1)\\n\\377" | ast-grep -p "foo(\\$A)" -l js --stdin', 'printf "foo(1)" | ast-grep -p "foo(\\$A)" --stdin', 'printf "foo(1)" | ast-grep outline --stdin', 'printf "foo(1)" | ast-grep -p "foo(\\$A)" -l js --stdin nofile',
    'printf "foo(1);;\\n" | ast-grep -p "foo(\\$A)" -r "a" -U -l js --stdin', 'printf "foo(1);;\\n" | ast-grep -k call_expression -r "a" -U -l js --stdin', 'printf "foo(" | ast-grep -p "foo(\\$A)" -r a -l js --stdin', 'printf "foo(1)" | ast-grep -p "foo(\\$A)" -l ruby --stdin',
    'printf "class A {}\\n" | ast-grep outline -l js --stdin --json', 'printf "foo(1)" | ast-grep -k nope -l js --stdin', 'printf "foo(1)" | ast-grep -k call_expression --stdin', 'printf "" | ast-grep outline -l rust --stdin --json=stream', 'printf "foo(1)" | ast-grep -k call -l ruby --stdin',
    # A reader that leaves.
    'ast-grep -p "line(\\$A)" web/long.js | head -2',
    # Broken globs and selectors.
    'ast-grep -p "foo(\\$A)" --globs "[" src', 'ast-grep -p "foo(\\$A)" --globs "![" src', 'ast-grep -p "foo(\\$A)" --globs "a{b" src', 'ast-grep -p "foo(\\$A)" --globs "" src', 'ast-grep -p "foo(\\$A)" --globs "!" src', 'ast-grep -p "foo(\\$A)" --globs "!*.ts" --globs "!nested*" src',
    'ast-grep -p "foo(\\$A)" --selector nope -l rust src', 'ast-grep -p "foo(\\$A)" --selector nope src', 'ast-grep -p "class A { foo(\\$A) {} }" --selector method_definition -l ts src', 'ast-grep -p "a: \\$V" --selector pair -l js web',
]

EXPLAINED = [
    ('sg on PATH, which is no ast-grep', lambda c, a, b: re.search(r'\bsg\b', c) and b'unexpected argument' in b[2] and (b'sg group [[-c] command]' in a[2] or b'does not exist' in a[2])),
    ('words for a wrong sgconfig.yml', lambda c, a, b: 'sgconfig.yml' in c and a[:2] == b[:2] == (8, b'') and strip_place(a[2]) == strip_place(b[2])),
    ('a hard link that keeps the old contents', lambda c, a, b: c.startswith('ln ') and a[:3] == b[:3] and {n for n in a[3] if a[3][n] != b[3].get(n)} == {'hard.rs'}),
    ('words for a wrong test or snapshot', lambda c, a, b: 'ast-grep test' in c and a[0] == b[0] == 8 and a[1] == b[1] and strip_place(a[2]) == strip_place(b[2])),
    ('the name of standard input without a finding', lambda c, a, b: '--stdin' in c and '--files-with-matches' in c and a[0] == b[0] and (a[1], b[1]) == (b'STDIN\n', b'') and a[2] == b[2]),
    ('a snapshot that omp wrote and cannot read', lambda c, a, b: 'test -U' in c and re.search(rb'Cannot parse test case [^\n]*/__snapshots__/[^\n]*\n(.*\n)*.*(while scanning a simple key|an indentation space is expected)', a[2]) and b[1].startswith(a[1]) and b[1] != a[1]),
    ('an internal error of omp', lambda c, a, b: a[1:3] == (b'', b'ast-grep: internal error\n')),
]


def strip_place(text):
    """The report without the place in the file, and without the words of the YAML reader when it is no YAML at all."""
    text = re.sub(rb' at line \d+ column \d+(, while .*)?\n', b'\n', text)
    return re.sub(rb'(Caused by\n).*(did not find|expected|unterminated|unexpected).* (node|token|flow|EOF|end|collection|sequence).*\n', rb'\1NOT YAML\n', text) if b'invalid type' not in text and b'missing' not in text else text


def make_tree(root):
    for name, text in FILES.items():
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(text.encode())
    (root / '.git').mkdir()
    (root / 'bytes.rs').write_bytes(b'fn a() { foo(1) } // \xff\n')
    (root / 'readonly.rs').write_text('fn r() { foo(1) }\n')
    (root / 'readonly.rs').chmod(0o444)
    (root / 'noread.rs').write_text('fn r() { foo(1) }\n')
    (root / 'noread.rs').chmod(0)
    (root / 'src/lib.rs').chmod(0o755)
    (root / 'fixed').mkdir()
    (root / 'fixed/x.rs').write_text('fn x() { foo(1) }\n')
    (root / 'fixed').chmod(0o555)
    (root / 'noenter').mkdir()
    (root / 'noenter/x.rs').write_text('fn x() { foo(1) }\n')
    (root / 'noenter').chmod(0)
    (root / 'link.rs').symlink_to('src/open.rs')
    (root / 'dirlink').symlink_to('src')


def open_up(root):
    for at, dirs, _ in os.walk(root):
        for name in dirs:
            path = Path(at) / name
            if not path.is_symlink():
                path.chmod(0o755)


def inventory(root):
    out = {}
    # All modes first: reading a file changes that of its other names.
    for path, info in [(path, path.lstat()) for path in sorted(root.rglob('*'))]:
        what = os.readlink(path) if path.is_symlink() else None
        if stat.S_ISREG(info.st_mode):
            path.chmod(0o600)
            what = path.read_bytes()
        out[str(path.relative_to(root))] = (oct(info.st_mode), what)
    return out


def generated(rng):
    lang = rng.choice(list(QUERIES) + ['rust', 'ts', 'js', 'python'])
    patterns, kinds = QUERIES[lang]
    words = [rng.choice(['ast-grep', 'ast-grep', 'sg'])]
    if rng.random() < 0.14:
        return outline(rng, lang, words)
    if rng.random() < 0.5:
        words.append('run')
    by_kind = rng.random() < 0.22
    words += [rng.choice(['-k', '--kind']), rng.choice(kinds)] if by_kind else [rng.choice(['-p', '--pattern']), rng.choice(patterns)]
    stdin = None
    if rng.random() < 0.15:
        stdin = STDIN[lang]
        words += ['--stdin']
    if stdin or rng.random() < 0.5:
        words += [rng.choice(['-l', '--lang']), rng.choice(ALIASES[lang])]
        if rng.random() < 0.1:
            words.append('--debug-query' + rng.choice(['', '=ast', '=cst', '=sexp', '=pattern']))
    if rng.random() < 0.35:
        words += ['-r', rng.choice(['bar($A)', 'x', '', '$A', '$$$A', '$B, $A', 'bar(\n  $A,\n    $$$B\n)', '$NONE!', 'é $A\n', '$_', '$$A', '$A$A', '$$$ARGS $'])]
        if rng.random() < 0.45:
            words.append(rng.choice(['-U', '--update-all']))
    if not by_kind:
        if rng.random() < 0.15:
            words += ['--strictness', rng.choice(['cst', 'smart', 'ast', 'relaxed', 'signature', 'template'])]
        if rng.random() < 0.04:
            words += ['--selector', rng.choice(['call_expression', 'identifier', 'pair', 'nope'])]
    form = rng.random()
    if form < 0.3:
        words.append('--json' + rng.choice(['', '=pretty', '=stream', '=compact']))
    elif form < 0.4 and not {'-U', '--update-all'} & set(words):
        words.append('--files-with-matches')
    if rng.random() < 0.3:
        words += ['--heading', rng.choice(['always', 'always', 'never', 'auto'])]
    if rng.random() < 0.35:
        words += rng.choice([['-C', str(rng.randrange(6))], ['-A', str(rng.randrange(4))], ['-B', str(rng.randrange(4))], ['-A', '1', '-B', '3']])
    common(rng, words)
    if rng.random() < 0.06:
        words += ['--inspect', rng.choice(['nothing', 'summary', 'entity'])]
    if rng.random() < 0.05:
        words += ['--color', rng.choice(['always', 'never', 'ansi'])]
    if rng.random() < 0.7:
        words += rng.sample(HOME_OF[lang], min(rng.choice([1, 1, 2]), len(HOME_OF[lang])))
    return shlex.join(words), stdin


def outline(rng, lang, words):
    words.append('outline')
    stdin = None
    if rng.random() < 0.2:
        stdin = STDIN[lang]
        words += ['--stdin']
    if stdin or rng.random() < 0.3:
        words += ['-l', rng.choice(ALIASES[lang])]
    if rng.random() < 0.4:
        words.append('--json' + rng.choice(['', '=stream', '=compact', '=pretty']))
    if rng.random() < 0.5:
        words += ['--items', rng.choice(['auto', 'structure', 'exports', 'imports', 'all'])]
    if rng.random() < 0.5:
        words += ['--view', rng.choice(['auto', 'names', 'signatures', 'digest', 'expanded'])]
    if rng.random() < 0.2:
        words += ['--type', rng.choice(['function', 'class,struct', 'method', 'Enum, interface', 'module', 'type_parameter,variable'])]
    if rng.random() < 0.2:
        words += ['--match', rng.choice(['^A', 'a', '(?i)main', 'fn .*->', r'\bT\b'])]
    if rng.random() < 0.2:
        words.append('--pub-members')
    common(rng, words)
    if rng.random() < 0.8:
        words += rng.sample(HOME_OF[lang], min(rng.choice([1, 1, 2]), len(HOME_OF[lang])))
    return shlex.join(words), stdin


def common(rng, words):
    for _ in range(rng.choice([0, 0, 0, 1, 2])):
        words += ['--globs', rng.choice(['*.rs', '!*.rs', 'src/**', '**/*.ts', '*.{js,ts}', '!web', 'web/*', '!src/nested.ts', 'lib.rs', '!/src', 'c/', '**/main.*', '!**/open.rs'])]
    for _ in range(rng.choice([0, 0, 0, 0, 1, 2])):
        words += ['--no-ignore', rng.choice(['hidden', 'dot', 'exclude', 'global', 'parent', 'vcs'])]
    if rng.random() < 0.08:
        words.append('--follow')
    if rng.random() < 0.1:
        words += ['-j', str(rng.choice([0, 1, 3, 64]))]


# The most tasks that the scope of a comparison may allow.
MOST_TASKS = 200


def is_confined():
    """Whether the kernel ends a run that starts processes without end."""
    try:
        own = Path('/proc/self/cgroup').read_text().strip().rsplit('::', 1)[1]
        most = Path('/sys/fs/cgroup', own.lstrip('/'), 'pids.max').read_text().strip()
    except (OSError, IndexError):
        return False
    return own.endswith('.scope') and most.isdigit() and int(most) <= MOST_TASKS


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('dispatcher', type=Path)
    parser.add_argument('omp', type=Path)
    parser.add_argument('--cases', type=int, default=600)
    parser.add_argument('--rules', type=int, default=600, help='random scans and tests')
    parser.add_argument('--seed', type=int, default=1)
    parser.add_argument('--keep', type=Path)
    args = parser.parse_args()
    offline = os.environ.get('OMB_OFFLINE')
    if not offline or subprocess.run([offline, '--check']).returncode:
        parser.error('run this script inside scripts/offline')
    if not is_confined():
        parser.error(f'run this script inside a systemd scope with a TasksMax of at most {MOST_TASKS}, as its description shows')
    rng = random.Random(args.seed)
    cases = [(line, None, {}) for line in FIXED] + rules.written()
    by_hand = len(cases)
    cases += [(*generated(rng), {}) for _ in range(args.cases)] + [rules.generated(rng, QUERIES, ALIASES, HOME_OF, STDIN, common) for _ in range(args.rules)]
    seen = {'omp': [], 'omb': []}
    with tempfile.TemporaryDirectory(prefix='ast-compare-') as made:
        made = Path(made)
        # Functions stay in the shell that has them. The program itself never sees one.
        functions = ['export PWD', *(f'{name}() {{ {shlex.quote(str(args.dispatcher.resolve()))} {name} "$@"; }}' for name in ['ast-grep', 'sg'])]
        for side in seen:
            # Both sides work in a directory of the same name.
            work = made / 'work'
            work.mkdir()
            script = ['export LC_ALL=C.UTF-8', *(functions if side == 'omb' else [])]
            for at, (line, stdin, files) in enumerate(cases):
                root = work / str(at)
                root.mkdir()
                make_tree(root)
                for name, text in files.items():
                    (root / name).parent.mkdir(parents=True, exist_ok=True)
                    (root / name).write_bytes(text.encode())
                source = made / f'{at}.in'
                source.write_text(stdin or '')
                script.append(f'( cd {root} && {line} ) <{source} >{made}/{at}.{side}.out 2>{made}/{at}.{side}.err; echo $? >{made}/{at}.{side}.status')
            (made / 'script').write_text('\n'.join(script) + '\n')
            if side == 'omp':
                subprocess.run([args.omp, '__omp_worker_shell_process', '--', f'. {made}/script'], cwd=made, env={**os.environ, 'PATH': '/usr/bin:/bin'})
            else:
                subprocess.run(['bash', str(made / 'script')], cwd=made, env={**os.environ, 'PATH': '/usr/bin:/bin'})
            for at in range(len(cases)):
                read = [made / f'{at}.{side}.{part}' for part in ['status', 'out', 'err']]
                status = read[0].read_text().strip() if read[0].exists() else 'none'
                open_up(work / str(at))
                seen[side].append((int(status) if status.isdigit() else status, *(p.read_bytes() if p.exists() else b'' for p in read[1:]), inventory(work / str(at))))
            open_up(work)
            shutil.rmtree(work)
    explained, wrong, report = {}, 0, []
    statuses = {}
    for (line, _, _), a, b in zip(cases, seen['omp'], seen['omb']):
        statuses[a[0]] = statuses.get(a[0], 0) + 1
        if a == b:
            continue
        name = next((n for n, fits in EXPLAINED if fits(line, a, b) and (a[3] == b[3] or 'hard link' in n)), None)
        if name:
            explained[name] = explained.get(name, 0) + 1
            continue
        wrong += 1
        report.append(f'=== {line}\n--- omp {a[0]}\n{a[1].decode(errors="replace")}--- err\n{a[2].decode(errors="replace")}--- omb {b[0]}\n{b[1].decode(errors="replace")}--- err\n{b[2].decode(errors="replace")}')
        report += [f'file {n}: {a[3].get(n)} | {b[3].get(n)}' for n in sorted({*a[3], *b[3]}) if a[3].get(n) != b[3].get(n)]
    if args.keep:
        args.keep.write_text('\n'.join(report) + '\n')
    # The first case changes nothing. Trees with files of their own are left out.
    written = sum(not files and a[3] != seen['omp'][0][3] for (_, _, files), a in zip(cases, seen['omp']))
    print(f'{len(cases)} cases ({by_hand} written by hand), statuses of omp {statuses}, {written} runs without rules that changed files: {wrong} differ, {sum(explained.values())} differ as PARITY.md says {explained}')
    return int(wrong > 0)


if __name__ == '__main__':
    raise SystemExit(main())
