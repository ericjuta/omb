// The grammars, numbered in the order of `Grammar` in `grammars.blood`.
#include <stddef.h>
#include <stdint.h>

typedef struct TSLanguage TSLanguage;

const TSLanguage *tree_sitter_bash(void);
const TSLanguage *tree_sitter_c(void);
const TSLanguage *tree_sitter_cpp(void);
const TSLanguage *tree_sitter_css(void);
const TSLanguage *tree_sitter_diff(void);
const TSLanguage *tree_sitter_go(void);
const TSLanguage *tree_sitter_html(void);
const TSLanguage *tree_sitter_java(void);
const TSLanguage *tree_sitter_javascript(void);
const TSLanguage *tree_sitter_json(void);
const TSLanguage *tree_sitter_markdown(void);
const TSLanguage *tree_sitter_python(void);
const TSLanguage *tree_sitter_regex(void);
const TSLanguage *tree_sitter_rust(void);
const TSLanguage *tree_sitter_toml(void);
const TSLanguage *tree_sitter_tsx(void);
const TSLanguage *tree_sitter_typescript(void);
const TSLanguage *tree_sitter_yaml(void);

int64_t omb_ts_grammar(uint32_t grammar) {
    static const TSLanguage *(*const all[])(void) = {
        tree_sitter_bash, tree_sitter_c, tree_sitter_cpp, tree_sitter_css, tree_sitter_diff, tree_sitter_go,
        tree_sitter_html, tree_sitter_java, tree_sitter_javascript, tree_sitter_json, tree_sitter_markdown,
        tree_sitter_python, tree_sitter_regex, tree_sitter_rust, tree_sitter_toml, tree_sitter_tsx,
        tree_sitter_typescript, tree_sitter_yaml,
    };
    return grammar < sizeof all / sizeof *all ? (intptr_t)all[grammar]() : 0;
}
