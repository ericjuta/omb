"""Cases for `scan`, `test` and `new`, which `compare.py` adds to its own."""
import json
import random
import shlex

# Rule files that are right, wrong or odd, each with the options to scan with. Rules that lead back to themselves are not here: they end omp's shell.
WRITTEN = [
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\n', ''),
    ('', ''),
    ('# x\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\n---\n', ''),
    ('---\nid: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\n---\nid: s\nlanguage: rust\nrule:\n  pattern: foo($$$A)\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\n...\n', ''),
    ('id: 123\nlanguage: rust\nrule:\n  pattern: foo($$$A)\n', ''),
    ('language: rust\nrule:\n  pattern: foo($$$A)\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\nmessage: 1.50\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\nmessage: ~\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\nseverity: ~\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\nseverity: nope\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\nseverity: Error\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: 123\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: true\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\nnope: 1\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\n  nope: 1\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\nid: x\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\n  pattern: x\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\nrule:\n  pattern: foo($A)\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\nfix: ~\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\nfix: 12\n', ''),
    ("id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\nfix: ''\n", ''),
    ('id: a\nlanguage: rust\n', ''),
    ('id: a\nlanguage: rust\nrule: {}\n', ''),
    ('id: a\nlanguage: rust\nrule: {pattern: ~}\n', ''),
    ('id: a\nrule: {pattern: a}\n', ''),
    ('id: r\nlanguage: nope\nrule:\n  pattern: foo($$$A)\n', ''),
    ('id: r\nlanguage: Rust\nrule:\n  pattern: foo($$$A)\n', ''),
    ('id: r\nlanguage: " rs "\nrule:\n  pattern: foo($$$A)\n', ''),
    ('id: r\nlanguage: 1\nrule:\n  pattern: foo($$$A)\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: !!str foo($$$A)\n', ''),
    ('id: !foo r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: !foo foo($$$A)\n', ''),
    ('x: &a {pattern: foo($$$A)}\nid: r\nlanguage: rust\nrule:\n  <<: *a\n', ''),
    ('x: &a foo($$$A)\nid: r\nlanguage: rust\nrule:\n  pattern: *a\n', ''),
    ('x: &a {kind: call_expression}\nid: r\nlanguage: rust\nrule: *a\n', ''),
    ('id: a\nlanguage: rust\nrule: {has: {pattern: foo($A)}}\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\n  has: {kind: integer_literal, nope: 1}\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\n  has: {kind: integer_literal, stopBy: end}\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\n  has: {kind: integer_literal, stopBy: x}\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\n  has: {kind: integer_literal, stopBy: {kind: x}}\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\n  has: {kind: integer_literal, stopBy: {kind: call_expression, nope: 1}}\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\n  has: {kind: arguments, field: arguments}\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\n  has: {kind: arguments, field: nope}\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\n  all: {kind: a}\n', ''),
    ('id: a\nlanguage: rust\nrule: {kind: call_expression, range: {start: {line: 2, column: 4}, end: {line: 2, column: 10}}}\n', ''),
    ('id: a\nlanguage: rust\nrule: {kind: call_expression, range: {start: {line: 2}, end: {line: 2}}}\n', ''),
    ('id: a\nlanguage: rust\nrule: {kind: call_expression, nthChild: 1}\n', ''),
    ('id: a\nlanguage: rust\nrule: {kind: integer_literal, nthChild: -1}\n', ''),
    ('id: a\nlanguage: rust\nrule: {kind: integer_literal, nthChild: 2n+1}\n', ''),
    ('id: a\nlanguage: rust\nrule: {kind: integer_literal, nthChild: 1.0}\n', ''),
    ('id: a\nlanguage: rust\nrule: {kind: integer_literal, nthChild: {position: 1, reverse: true, nope: 1}}\n', ''),
    ('id: a\nlanguage: rust\nrule: {kind: integer_literal, nthChild: {position: 1, ofRule: {kind: integer_literal, x: 1}}}\n', ''),
    ('id: a\nlanguage: rust\nrule: {pattern: {context: "fn a() { foo($$$A); }", selector: call_expression, strictness: ast}}\n', ''),
    ('id: a\nlanguage: rust\nrule: {pattern: {context: "foo($$$A)", nope: 1}}\n', ''),
    ('id: a\nlanguage: rust\nrule: {pattern: {context: "foo($$$A)", strictness: AST}}\n', ''),
    ('id: a\nlanguage: rust\nrule: {pattern: {context: "foo($$$A)", selector: ~}}\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\ntransform: {B: {rewrite: {source: $$$A, rewriters: [x]}}}\nrewriters:\n- {id: x, rule: {kind: integer_literal}, fix: y}\n- {id: x, rule: {kind: integer_literal}, fix: z}\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\nutils: {u: {kind: integer_literal}}\ntransform: {B: {rewrite: {source: $$$A, rewriters: [x]}}}\nmessage: "m $B"\nrewriters:\n- {id: x, rule: {matches: u}, fix: y}\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\ntransform: {A1: "substring($A2, startChar=1)", A2: "substring($A1, startChar=1)"}\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\nutils: {a: {matches: b}, b: {matches: a}}\n', ''),
    ('- a\n', ''),
    ('hello\n', ''),
    ('a: [\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\nlabels: {A: {style: primary, message: hi}}\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\nlabels: {Z: {style: primary}}\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\nlabels: {A: {style: Primary}}\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\nfiles: ["*.rs"]\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\nfiles: ["["]\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\nfiles: [{glob: "*.RS", caseInsensitive: true}]\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\nignores: ["a.*"]\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\nfiles: ~\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\nfiles: a\n', ''),
    ('id:\tr\nlanguage: rust\nrule:\n  pattern: foo($$$A)\n', ''),
    ('\ufeffid: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\n', ''),
    ('id: r\r\nlanguage: rust\r\nrule:\r\n  pattern: foo($$$A)\r\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\nconstraints: {A: {kind: x}}\n', ''),
    ('id: a\nlanguage: rust\nrule: {pattern: foo($A)}\nconstraints: {A: {regex: 1}}\n', ''),
    ('id: a\nlanguage: rust\nrule: {pattern: foo($A)}\nconstraints: {A: {regex: "1"}}\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\nconstraints: {Z: {regex: "1"}}\n', ''),
    ('id: r\nlanguage: ruby\nrule: {pattern: foo}\n', ''),
    ('id: r\nlanguage: ruby\nrule: {kind: call}\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($A)\nmetadata: {z: 1, a: [1, ~, "x"], m: {q: 1.5, b: true}, c: .nan, d: 0x10, e: 007, f: 1.0, g: !foo 3}\n', '--json=compact --include-metadata'),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($A)\nmetadata: {z: {1: 2}}\n', '--json=compact --include-metadata'),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($A)\nmetadata: {z: {[1]: 2}}\n', '--json=compact --include-metadata'),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($A)\nmetadata: {m: {1: 2, true: 3}}\n', '--json=compact --include-metadata'),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($A)\nmetadata: {a: 1e30, b: 123456789012345678901234567890, c: -5, d: 1e400}\n', '--json=compact --include-metadata'),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($A)\ntransform: {B: {replace: {source: $A, replace: "(", by: x}}}\nmessage: $B\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: zzz($A)\ntransform: {B: {replace: {source: $A, replace: "(", by: x}}}\nmessage: $B\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($A)\ntransform: {B: {replace: {source: $$$, replace: "a", by: x}}}\nmessage: $B\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($A)\ntransform: {B: {replace: {source: $_X, replace: "a", by: x}}}\nmessage: $B\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($A)\nutils: {a: {precedes: {matches: b}}, b: {follows: {matches: a}}}\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\ntransform: {B: {rewrite: {source: $$$A, rewriters: [x]}}}\nmessage: "m $B"\nrewriters:\n- {id: x, rule: {kind: integer_literal}, fix: {template: y, expandStart: {regex: "."}}}\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($$$A)\ntransform: {B: {rewrite: {source: $$$A, rewriters: [x], joinBy: "+"}}}\nmessage: "m $B"\nrewriters:\n- {id: x, rule: {kind: integer_literal}, fix: {template: y, expandStart: {regex: "."}}}\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($A)\nfix: bar($A)\nnote: hey\nseverity: error\nurl: http://x\n', '--json=pretty'),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($A)\nfix: bar($A)\nnote: "a\\nb"\nseverity: error\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($A)\nfix: [{template: bar($A), title: x}, {template: z, title: y}]\nnote: hey\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($A)\nfix: [{template: bar($A)}]\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($A)\nfix: []\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($A)\nfix: {template: "", expandEnd: {regex: ";"}}\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($A)\nmessage: "a\\n  $A"\nnote: |\n  l1\n  l2\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($A)\nmessage: "x $A"\nnote: |\n  l1\n  l2\n', ''),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($A)\nmessage: "x $A"\nnote: |\n  l1\n  l2\n', '--report-style medium'),
    ('id: r\nlanguage: rust\nrule:\n  pattern: foo($A)\n', ''),
    ('id: r\nlanguage: rust\nrule: {kind: "integer_literal, string_literal"}\n', ''),
    ('id: r\nlanguage: rust\nrule: {kind: "call_expression > arguments > integer_literal"}\n', '--json=compact --include-metadata'),
    ('\ufeffid: r\nlanguage: rust\nrule: {kind: integer_literal}\n', ''),
]
CODE = 'fn main() {\n    // ast-grep-ignore\n    foo(1);\n    foo(2, 3);\n    let x = "a";\n}\n'

# Files of a project, and commands in it.
FOO = 'id: no-foo\nlanguage: rust\nseverity: error\nmessage: No $A\nnote: Why\nrule: {pattern: foo($A)}\nfix: bar($A)\n'
OFF = 'id: quiet\nlanguage: rust\nseverity: off\nrule: {pattern: foo($A)}\n'
TS_RULE = 'id: ts/calls\nlanguage: ts\nseverity: warning\nmessage: "call $F"\nrule: {matches: is-call, pattern: $F($$$)}\nfiles: [src/**]\nignores: [src/nested.ts]\n'
IS_CALL = 'id: is-call\nlanguage: ts\nrule: {any: [{kind: call_expression}, {kind: new_expression}]}\n'
PROJECT = {
    'sgconfig.yml': 'ruleDirs: [rules]\ntestConfigs: [{testDir: rule-tests}]\nutilDirs: [utils]\n', 'rules/foo.yml': FOO, 'rules/more/off.yaml': OFF, 'rules/more/ts.yml': TS_RULE, 'rules/note.txt': 'x',
    'utils/call.yml': IS_CALL, 'rule-tests/foo-test.yml': 'id: no-foo\nvalid: [bar(1)]\ninvalid:\n- foo(1)\n- "fn a() {\\n  foo(2)\\n}"\n', 'rule-tests/quiet-test.yml': 'id: quiet\ninvalid: [foo(1)]\n',
}
IN_PROJECT = [
    ({}, line) for line in [
        'ast-grep scan', 'ast-grep scan --report-style short', 'ast-grep scan --report-style medium src', 'ast-grep scan --json=compact src', 'ast-grep scan --json src/open.rs', 'ast-grep scan --filter ts', 'ast-grep scan --filter nope', 'ast-grep scan --filter "("',
        'cd src && ast-grep scan --report-style=short', 'cd src && ast-grep scan --report-style=short ../src nested.ts app.ts', 'ast-grep scan -c sgconfig.yml src/app.ts --report-style short', 'cd / && ast-grep scan -c "$OLDPWD/sgconfig.yml" "$OLDPWD/src/app.ts" --report-style short',
        'ast-grep scan --inspect summary src', 'ast-grep scan --inspect entity --report-style short', 'ast-grep scan -U && cat src/open.rs', 'ast-grep scan --max-results 2 --report-style short', 'ast-grep scan --max-results 0', 'ast-grep scan --max-results 0 --json',
        'ast-grep scan --max-results 1 -U src', 'ast-grep scan --files-with-matches', 'ast-grep scan -U readonly.rs src', 'ast-grep scan -U link.rs', 'ast-grep scan bytes.rs noread.rs none.rs src/open.rs', 'ast-grep scan --stdin <src/open.rs', 'ast-grep scan --stdin --filter foo <src/open.rs',
        'ast-grep scan --stdin --filter foo -U <src/open.rs', 'ast-grep scan --stdin --filter foo --json=stream <src/open.rs', 'ast-grep scan --stdin --filter foo --inspect entity <src/open.rs', 'ast-grep scan -r rules/foo.yml', 'cd rules && ast-grep scan -r more/ts.yml ../src --report-style short',
        'ast-grep test', 'ast-grep test -U', 'ast-grep test -U && ast-grep test', 'ast-grep test -U --include-off && ast-grep test --include-off', 'ast-grep test --skip-snapshot-tests', 'ast-grep test --skip-snapshot-tests -U', 'ast-grep test -f foo', 'ast-grep test -f nope', 'ast-grep test -f "("',
        'ast-grep test -t rule-tests -U --snapshot-dir shots', 'ast-grep test -t none', 'cd rule-tests && ast-grep test -t . -U', 'ast-grep test -i', 'ast-grep test nope', 'ast-grep test --help', 'ast-grep test -h',
        'ast-grep new', 'ast-grep new -y', 'ast-grep new project', 'ast-grep new project -y', 'ast-grep new rule', 'ast-grep new rule -y', 'ast-grep new rule x', 'ast-grep new rule x -y', 'ast-grep new rule x -y -l rust', 'ast-grep new rule foo -y', 'ast-grep new rule x -l ts',
        'ast-grep new test', 'ast-grep new test -y', 'ast-grep new test x', 'ast-grep new test x -y', 'cd src && ast-grep new test x', 'ast-grep new test foo', 'ast-grep new util', 'ast-grep new util u -y -l go', 'ast-grep new util call -l go', 'ast-grep new util u', 'ast-grep new util a/b -l go',
        'ast-grep new nope', 'ast-grep new rule x y', 'ast-grep new --help', 'ast-grep new -h', 'ast-grep new rule --help', 'ast-grep new help', 'ast-grep help new', 'ast-grep new -l nope',
    ]
] + [
    (changed, line) for changed, line in [
        ({'rules/twice.yml': FOO}, 'ast-grep scan'), ({'rules/twice.yml': FOO}, 'ast-grep test'), ({'rules/bad.yml': 'id: a\n'}, 'ast-grep scan'), ({'utils/bad.yml': 'id: a\n'}, 'ast-grep scan'), ({'utils/bad.yml': 'id: a\nlanguage: ts\nrule: {matches: a}\n'}, 'ast-grep scan'),
        ({'utils/two.yml': IS_CALL}, 'ast-grep scan'), ({'sgconfig.yml': ''}, 'ast-grep scan'), ({'sgconfig.yml': 'ruleDirs: [none]\n'}, 'ast-grep scan'), ({'sgconfig.yml': 'ruleDirs: [rules, rules/more]\nutilDirs: [utils]\n'}, 'ast-grep scan'),
        ({'sgconfig.yml': 'ruleDirs: [rules, utils]\ntestConfigs: [{testDir: a}, {testDir: b}]\nutilDirs: [a, b]\n'}, 'ast-grep new rule x -y -l rust; ast-grep new test x; ast-grep new util x -l ts'),
        ({'sgconfig.yml': 'ruleDirs: [rules]\nutilDirs: [utils]\n'}, 'ast-grep test; ast-grep new test x; ast-grep new rule x -y -l ts'), ({'sgconfig.yml': 'ruleDirs: [rules]\ntestConfigs: [{testDir: rule-tests, snapshotDir: ../shots}]\nutilDirs: [utils]\n'}, 'ast-grep test -U; ast-grep test'),
        ({'rule-tests/foo-test.yml': 'id: no-foo\nvalid: [foo(1)]\ninvalid: [a]\n---\nid: ghost\n---\nid: no-foo\n'}, 'ast-grep test -U'), ({'rule-tests/foo-test.yml': 'id: no-foo\n'}, 'ast-grep test'), ({'rule-tests/foo-test.yml': 'id: ghost\n'}, 'ast-grep test'),
        ({'rule-tests/foo-test.yml': ''}, 'ast-grep test'), ({'rule-tests/foo-test.yml': 'valid: [a]\n'}, 'ast-grep test'), ({'rule-tests/foo-test.yml': 'id: no-foo\nvalid: a\n'}, 'ast-grep test'), ({'rule-tests/foo-test.yml': 'id: no-foo\nvalid: [1, ~, {}]\n'}, 'ast-grep test'),
        ({'rule-tests/foo-test.yml': 'id: no-foo\nvalid:\ninvalid: ~\n'}, 'ast-grep test'), ({'rule-tests/__snapshots__/a.yml': 'id: no-foo\n'}, 'ast-grep test'), ({'rule-tests/__snapshots__/a.yml': ''}, 'ast-grep test'), ({'rule-tests/foo-test.yml': 'id: no-foo\n---\n'}, 'ast-grep test'), ({'rule-tests/__snapshots__/a.yml': 'id: no-foo\nsnapshots: {}\n', 'rule-tests/__snapshots__/b.yml': 'id: no-foo\nsnapshots: {}\n'}, 'ast-grep test -U'),
        ({'rule-tests/__snapshots__/no-foo-snapshot.yml': 'id: no-foo\nsnapshots:\n  foo(1):\n    fixed: bar(1)\n    labels:\n    - {source: foo(1), style: primary, start: 0, end: 6, message: x}\n  gone:\n    labels: []\n'}, 'ast-grep test; ast-grep test -U; ast-grep test'),
        ({'rule-tests/foo-test.yml': 'id: no-foo\nvalid: [' + ', '.join(['a', 'foo(1)', 'b'] * 15) + ']\n'}, 'ast-grep test'), ({'rule-tests/a.yml': 'id: ts/calls\ninvalid: [a()]\n'}, 'ast-grep test -U'),
        ({'src/gen.rs': 'fn a() {\n' + '    foo(1);\n' * 60 + '}\n'}, 'ast-grep scan src/gen.rs -C 1 --report-style rich'),
    ]
]
NO_PROJECT = [
    'ast-grep scan', 'ast-grep scan --inspect summary', 'ast-grep scan src', 'ast-grep scan -r none.yml', 'ast-grep scan -r src', 'ast-grep scan -r bytes.rs', 'ast-grep scan --inline-rules ""', 'ast-grep scan -r a --inline-rules b', 'ast-grep scan --help', 'ast-grep scan -h', 'ast-grep help scan', 'ast-grep help test',
    'ast-grep scan --json --report-style rich', 'ast-grep scan --include-metadata', 'ast-grep scan --json -U', 'ast-grep scan -i', 'ast-grep scan --report-style nope', 'ast-grep scan --max-results -1', 'ast-grep scan --max-results 70000', 'ast-grep scan -c none.yml', 'ast-grep test', 'ast-grep new rule a',
    'ast-grep new', 'ast-grep new -y', 'ast-grep new -y && ast-grep new rule a -y -l rust && ast-grep scan && ast-grep test -U', 'ast-grep new project', 'ast-grep new project -y a', 'mkdir n && cd n && ast-grep new -y && ast-grep new util u -y -l ts', 'ast-grep new util', 'printf x > rules; ast-grep new -y',
]

SEVERITY = ['hint', 'info', 'warning', 'error', 'off', 'error']
NOTES = ['One line.', 'Two\nlines', '  indented\n\nend\n', 'é ü 漢']
TEXTS = [
    '', 'a', 'true', 'No', '12', '1_000', '0x1f', '1.5', '1:30', '2001-01-02', '2001-1-2 3:4:5', '~', 'null', '-', '- a', '.', '#', 'a #b', 'a#b', 'a: b', 'a:b', 'a:', '"q"', "it's", '[1, 2]', '{a: 1}', '%a', '@a', '`a`', '*a', '&a', '!a', '|', '> a', '? a', '=', '<<', '--- a', '...',
    ' a', 'a ', 'a\tb', '\ta', 'a\n', 'a\nb', 'a\nb\n', 'a\n\n\nb\n\n', '\n', '\n\na', '  a\n b', 'a\r\nb', 'a \nb', '\u00a0a\u00a0', 'a:\u00a0', '\u2028', '\ufeffa', '\x07\x1b\x7f\x85', 'é漢🦄', 'a, b', 'x' * 100, 'word ' * 30, 'two  spaces ' * 12, ('w' * 9 + ' ') * 8 + '\tt ' + 'v' * 30,
    'let a = 1;', 'foo(1);\nfoo(2)', 'é' * 81, 'x ' * 40 + 'x', 'k' * 1100, 'é' * 600, 'a\\b', 'a: ' + 'word ' * 30, 'yes ', 'inf', '-.inf', '+1', '1+1', '0b2', '0o17', '1e5', '1e', '_1', '.5', '5.',
]


def as_yaml(value):
    """JSON, which is YAML too, but for the one character that JSON writes as two escapes."""
    return json.dumps(value).replace('\\ud83e\\udd84', '🦄')


def relation(rng, kinds, patterns, deep):
    rule = some_rule(rng, kinds, patterns, deep + 1)
    if rng.random() < 0.6:
        rule['stopBy'] = rng.choice(['end', 'end', 'neighbor', {'kind': rng.choice(kinds)}])
    if rng.random() < 0.08:
        rule['field'] = rng.choice(['arguments', 'function', 'name', 'body', 'value', 'nope'])
    return rule


def some_rule(rng, kinds, patterns, deep=0):
    rule = {}
    if rng.random() < 0.75:
        rule['pattern'] = rng.choice(patterns)
        if rng.random() < 0.1:
            rule['pattern'] = {'context': rule['pattern'], 'strictness': rng.choice(['cst', 'smart', 'ast', 'relaxed', 'signature', 'template'])}
    if rng.random() < 0.2 or not rule:
        rule['kind'] = rng.choice(kinds)
    if rng.random() < 0.15:
        rule['regex'] = rng.choice(['foo', '^.{3,9}$', '[0-9]', r'\bx\b', '(?s)foo.*a', 'é'])
    if deep < 3:
        for name in ['inside', 'has', 'precedes', 'follows']:
            if rng.random() < 0.16:
                rule[name] = relation(rng, kinds, patterns, deep)
        for name in ['all', 'any']:
            if rng.random() < 0.1:
                rule[name] = [some_rule(rng, kinds, patterns, deep + 1) for _ in range(rng.choice([1, 2, 2, 3]))]
        if rng.random() < 0.12:
            rule['not'] = some_rule(rng, kinds, patterns, deep + 1)
    if rng.random() < 0.08:
        rule['nthChild'] = rng.choice([1, 2, '2n+1', '-n+2', {'position': 1, 'reverse': True}, {'position': '2n', 'ofRule': {'kind': rng.choice(kinds)}}])
    if rng.random() < 0.03:
        rule['range'] = {'start': {'line': rng.randrange(6)}, 'end': {'line': rng.randrange(3, 9)}}
    return rule


TRANSFORMS = [
    {'substring': {'source': '$A', 'startChar': 1}}, {'substring': {'source': '$A', 'endChar': -1}}, 'substring($A, startChar=-2)', {'replace': {'source': '$A', 'replace': '([a-z])([a-z])', 'by': '$2$1'}}, 'replace($A, replace=[0-9], by="<$0>")',
    {'convert': {'source': '$A', 'toCase': 'upperCase'}}, {'convert': {'source': '$A', 'toCase': 'snakeCase', 'separatedBy': ['caseChange', 'dot']}}, 'convert($A, toCase=pascalCase)', {'convert': {'source': '$A', 'toCase': 'capitalize'}},
    {'rewrite': {'source': '$A', 'rewriters': ['num']}}, {'rewrite': {'source': '$$$A', 'rewriters': ['num', 'id'], 'joinBy': ' + '}}, 'rewrite($A, rewriters=[id])',
]


def rule_of(rng, lang, alias, queries, name):
    patterns, kinds = queries[lang]
    kinds = [k for k in kinds if k not in ('nope', 'a >', '.a', '', 'pair:has(x)') or rng.random() < 0.05]
    patterns = [p for p in patterns if not p.endswith('(')]
    out = {'id': name, 'language': alias, 'rule': some_rule(rng, kinds, patterns)}
    named = [p for p in patterns if '$A' in p and '$$$A' not in p]
    if named and rng.random() < 0.8:
        # Most of what follows needs an `$A`.
        out['rule'] = {**(out['rule'] if rng.random() < 0.5 else {}), 'pattern': rng.choice(named)}
    if rng.random() < 0.8:
        out['severity'] = rng.choice(SEVERITY)
    if rng.random() < 0.8:
        out['message'] = rng.choice(['plain', 'has $A and $B', '$$$A!', '$T', 'multi\n  $A line', '$NONE'])
    if rng.random() < 0.3:
        out['note'] = rng.choice(NOTES)
    if rng.random() < 0.2:
        out['constraints'] = {'A': some_rule(rng, kinds, patterns, 2)}
    if rng.random() < 0.25:
        out['transform'] = {'T': rng.choice(TRANSFORMS)}
        out['rewriters'] = [{'id': 'num', 'rule': {'regex': '^[0-9]+$'}, 'fix': 'N'}, {'id': 'id', 'rule': {'pattern': '$X'}, 'fix': '[$X]'}]
        if rng.random() < 0.3:
            out['transform']['U'] = rng.choice(['convert($T, toCase=upperCase)', {'substring': {'source': '$T', 'startChar': 1}}])
    if rng.random() < 0.4:
        out['fix'] = rng.choice(['bar($A)', '', '$T', '$A\n$B', 'x(\n  $$$A\n)', '$U$NONE', {'template': 'y($A)', 'expandEnd': {'regex': '[,;]'}}, {'template': '', 'expandStart': {'regex': ',', 'stopBy': 'end'}}, [{'template': 'p', 'title': 'one'}, {'template': 'q', 'title': 'two'}]])
    if rng.random() < 0.08:
        out['utils'] = {'u': some_rule(rng, kinds, patterns, 2)}
        out['rule']['matches'] = 'u'
    if rng.random() < 0.06:
        # Of several labels omp gives a different order in each run.
        out['labels'] = {rng.choice('AB'): {'style': rng.choice(['primary', 'secondary']), **({'message': rng.choice(['here', '', 'é'])} if rng.random() < 0.6 else {})}}
    if rng.random() < 0.1:
        out[rng.choice(['files', 'ignores'])] = rng.choice([['src/**'], ['**/*.ts', '*.rs'], ['./web/*'], [{'glob': '**/LIB.*', 'caseInsensitive': True}], []])
    if rng.random() < 0.15:
        # As with labels, of several keys.
        out['metadata'] = rng.choice([{'b': [True, None, 'x']}, {'z': {'y': 1.5, 'a': 'é"'}}, {}, {'n': -3}])
    if rng.random() < 0.05:
        out['url'] = 'https://a.b/c'
    return out


def scanning(rng, queries, aliases, home_of, stdin_of, common):
    """A scan with one to three generated rules."""
    lang = rng.choice(list(queries) + ['rust', 'ts', 'js', 'python'])
    alias = rng.choice([a for a in aliases[lang] if a != 'zsh'])
    rules = [rule_of(rng, lang, alias, queries, rng.choice(['one', 'b-two', 'c/three', 'r4']) + str(i)) for i in range(rng.choice([1, 1, 2, 3]))]
    text = '\n---\n'.join(as_yaml(r) for r in rules)
    words, files, stdin = ['ast-grep', 'scan'], {}, None
    where = rng.random()
    if where < 0.4:
        words += ['--inline-rules', text]
    elif where < 0.8:
        files['r.yml'] = text
        words += ['-r', 'r.yml']
    else:
        files.update({'sgconfig.yml': 'ruleDirs: [r]\n', 'r/all.yml': text})
    if rng.random() < 0.1:
        stdin = stdin_of[lang]
        words.append('--stdin')
    form = rng.random()
    if form < 0.35:
        words.append('--json' + rng.choice(['', '=pretty', '=stream', '=compact']))
        if rng.random() < 0.4:
            words.append('--include-metadata')
    elif form < 0.75:
        words += rng.choice([[], ['--report-style', 'rich'], ['--report-style=medium'], ['--report-style=short']])
    elif form < 0.8:
        words.append('--files-with-matches')
    else:
        words.append('-U')
    if rng.random() < 0.3:
        words += rng.choice([['-C', str(rng.randrange(6))], ['-A', str(rng.randrange(4))], ['-B', str(rng.randrange(4))], ['-A', '1', '-B', '3']])
    if rng.random() < 0.1:
        words += ['--max-results', str(rng.randrange(5))]
    if rng.random() < 0.07:
        words += ['--filter', rng.choice(['one', '^b', '[0-9]$', 'nope'])]
    if rng.random() < 0.07:
        words += ['--inspect', rng.choice(['summary', 'entity'])]
    common(rng, words)
    if rng.random() < 0.75:
        words += rng.sample(home_of[lang], min(rng.choice([1, 1, 2]), len(home_of[lang])))
    return shlex.join(words), stdin, files


def testing(rng, queries, aliases, stdin_of):
    """Tests of generated rules, and of one that takes everything, whose snapshots have texts that are hard to write."""
    lang = rng.choice(['rust', 'ts', 'js', 'python', 'go'])
    rule = rule_of(rng, lang, aliases[lang][0], queries, 'gen')
    rule.pop('files', None), rule.pop('ignores', None)
    every = {'id': rng.choice(['all', 'yes', '1', 'a b']), 'language': 'js', 'rule': {'kind': 'program', 'pattern': '$ALL'}}
    if rng.random() < 0.6:
        every['fix'] = rng.choice(['$ALL', 'x$ALL', '$ALL\n', '\n  $ALL', ''])
    if rng.random() < 0.3:
        every['labels'] = {'ALL': {'style': 'secondary', 'message': rng.choice([t for t in TEXTS if t])}}
    lines = [line for line in stdin_of[lang].splitlines() if line.strip()]
    codes = ['\n'.join(lines[at:at + rng.choice([1, 2, 5, 40])]) for at in rng.sample(range(len(lines)), 3)]
    picked = rng.sample([t for t in TEXTS if t], rng.choice([1, 4, 12]))
    files = {
        'sgconfig.yml': 'ruleDirs: [r]\ntestConfigs: [{testDir: t}]\n', 'r/a.yml': as_yaml(rule), 'r/b.yml': as_yaml(every),
        't/a.yml': as_yaml({'id': 'gen', 'valid': codes[:1], 'invalid': codes[1:]}), 't/b.yml': as_yaml({'id': every['id'], 'invalid': picked}),
    }
    return rng.choice(['ast-grep test', 'ast-grep test -U', 'ast-grep test -U; ast-grep test', 'ast-grep test --skip-snapshot-tests', 'ast-grep test -U --include-off; ast-grep test --include-off']), None, files


def written():
    cases = [(f'ast-grep scan -r r.yml {options or "--report-style short"} code.rs', None, {'r.yml': text, 'code.rs': CODE}) for text, options in WRITTEN]
    cases += [(line, None, {**PROJECT, **changed}) for changed, line in IN_PROJECT]
    return cases + [(line, None, {}) for line in NO_PROJECT]


def generated(rng: random.Random, queries, aliases, home_of, stdin_of, common):
    if rng.random() < 0.3:
        return testing(rng, queries, aliases, stdin_of)
    return scanning(rng, queries, aliases, home_of, stdin_of, common)
