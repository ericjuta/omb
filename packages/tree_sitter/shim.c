// The tree-sitter calls `tree.blood` makes. Languages and trees cross as `int64_t`, 0 for none.
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#include "tree_sitter/api.h"

static const TSLanguage *language_of(int64_t handle) { return (const TSLanguage *)(intptr_t)handle; }
static TSTree *tree_of(int64_t handle) { return (TSTree *)(intptr_t)handle; }

// Parses `source`. With `old`, a tree that is left as it was, `edit` says what changed since: the
// start, old end and new end in bytes, and then the row and column of each. Returns the tree, or 0
// when there is none; -1 for a language of a version this library does not read.
int64_t omb_ts_parse(int64_t language, const uint8_t *source, size_t len, int64_t old, const uint32_t *edit) {
    if (len > UINT32_MAX) return 0;
    TSParser *parser = ts_parser_new();
    if (!ts_parser_set_language(parser, language_of(language))) {
        ts_parser_delete(parser);
        return -1;
    }
    TSTree *base = NULL;
    if (old) {
        TSInputEdit change = {edit[0], edit[1], edit[2], {edit[3], edit[4]}, {edit[5], edit[6]}, {edit[7], edit[8]}};
        base = ts_tree_copy(tree_of(old));
        ts_tree_edit(base, &change);
    }
    TSTree *tree = ts_parser_parse_string(parser, base, (const char *)source, (uint32_t)len);
    if (base) ts_tree_delete(base);
    ts_parser_delete(parser);
    return (intptr_t)tree;
}

void omb_ts_tree_delete(int64_t tree) { ts_tree_delete(tree_of(tree)); }

uint32_t omb_ts_tree_len(int64_t tree) { return ts_node_descendant_count(ts_tree_root_node(tree_of(tree))); }

enum { NAMED = 1, MISSING = 2, ERROR = 4, HAS_ERROR = 8, EXTRA = 16, HAS_NAMED_CHILD = 32 };

// `Node` in `tree.blood`.
typedef struct {
    uint64_t id;
    uint32_t parent, previous, end, children;
    uint32_t start_byte, end_byte, start_row, start_column, end_row, end_column;
    uint16_t kind, flags, field, unused;
} Node;

static void put_node(const TSTreeCursor *cursor, Node *to) {
    TSNode node = ts_tree_cursor_current_node(cursor);
    TSPoint start = ts_node_start_point(node), end = ts_node_end_point(node);
    to->id = (uintptr_t)node.id;
    to->start_byte = ts_node_start_byte(node);
    to->end_byte = ts_node_end_byte(node);
    to->start_row = start.row;
    to->start_column = start.column;
    to->end_row = end.row;
    to->end_column = end.column;
    to->kind = ts_node_symbol(node);
    to->flags = (ts_node_is_named(node) ? NAMED : 0) | (ts_node_is_missing(node) ? MISSING : 0) |
                (ts_node_is_error(node) ? ERROR : 0) | (ts_node_has_error(node) ? HAS_ERROR : 0) |
                (ts_node_is_extra(node) ? EXTRA : 0) | (ts_node_named_child_count(node) ? HAS_NAMED_CHILD : 0);
    to->field = ts_tree_cursor_current_field_id(cursor);
    to->unused = 0;
}

// Writes the visible nodes, each before its children. Returns how many there are; when that is more
// than `room`, only `room` were written and they are not complete.
size_t omb_ts_tree_nodes(int64_t tree, Node *to, size_t room) {
    TSTreeCursor cursor = ts_tree_cursor_new(ts_tree_root_node(tree_of(tree)));
    size_t used = 0;
    uint32_t parent = 0, previous = 0;
    for (;;) {
        uint32_t at = (uint32_t)used++;
        if (at >= room) break;
        put_node(&cursor, &to[at]);
        to[at].parent = parent;
        to[at].previous = previous;
        to[at].children = 0;
        if (at) to[parent].children++;
        if (ts_tree_cursor_goto_first_child(&cursor)) {
            parent = at;
            previous = 0;
            continue;
        }
        uint32_t last = at;
        to[last].end = (uint32_t)used;
        while (!ts_tree_cursor_goto_next_sibling(&cursor)) {
            if (!ts_tree_cursor_goto_parent(&cursor)) goto done;
            last = parent;
            to[last].end = (uint32_t)used;
            parent = to[last].parent;
        }
        previous = last;
    }
done:
    ts_tree_cursor_delete(&cursor);
    return used;
}

// The smallest named node that holds both points. `out` gets its id, start and end; false for none.
int32_t omb_ts_named_at(int64_t tree, uint32_t row, uint32_t column, uint32_t end_row, uint32_t end_column,
                        uint64_t *out) {
    TSPoint start = {row, column}, end = {end_row, end_column};
    TSNode node = ts_node_named_descendant_for_point_range(ts_tree_root_node(tree_of(tree)), start, end);
    if (ts_node_is_null(node)) return 0;
    out[0] = (uintptr_t)node.id;
    out[1] = ts_node_start_byte(node);
    out[2] = ts_node_end_byte(node);
    return 1;
}

// The id of the child of node `index` with this field, or 0.
uint64_t omb_ts_child_by_field(int64_t tree, uint32_t index, const uint8_t *name, size_t len) {
    TSTreeCursor cursor = ts_tree_cursor_new(ts_tree_root_node(tree_of(tree)));
    ts_tree_cursor_goto_descendant(&cursor, index);
    TSNode node = ts_tree_cursor_current_node(&cursor);
    TSNode child = ts_node_child_by_field_name(node, (const char *)name, (uint32_t)len);
    ts_tree_cursor_delete(&cursor);
    return ts_node_is_null(child) ? 0 : (uintptr_t)child.id;
}

// tree-sitter prints by recursion, so the caller limits the depth. Returns the length, more than
// `room` when the text did not fit.
size_t omb_ts_tree_sexp(int64_t tree, uint8_t *to, size_t room) {
    char *text = ts_node_string(ts_tree_root_node(tree_of(tree)));
    size_t len = strlen(text);
    if (len <= room) memcpy(to, text, len);
    free(text);
    return len;
}

uint32_t omb_ts_kind_count(int64_t language) { return ts_language_symbol_count(language_of(language)); }

uint32_t omb_ts_kind_id(int64_t language, const uint8_t *name, size_t len, uint32_t named) {
    return ts_language_symbol_for_name(language_of(language), (const char *)name, (uint32_t)len, named != 0);
}

static size_t put_name(const char *name, uint8_t *to, size_t room) {
    if (!name) return 0;
    size_t len = strlen(name);
    memcpy(to, name, len < room ? len : room);
    return len;
}

// Both return the length of the name, and write as much of it as fits.
size_t omb_ts_kind_name(int64_t language, uint32_t kind, uint8_t *to, size_t room) {
    return put_name(ts_language_symbol_name(language_of(language), (TSSymbol)kind), to, room);
}

size_t omb_ts_field_name(int64_t language, uint32_t field, uint8_t *to, size_t room) {
    return put_name(ts_language_field_name_for_id(language_of(language), (TSFieldId)field), to, room);
}
