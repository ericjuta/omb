#ifndef OMB_CPP_PARSER_TABLES_H
#define OMB_CPP_PARSER_TABLES_H

#include "parser_symbols.h"

#ifndef LARGE_STATE_COUNT
#define LARGE_STATE_COUNT 2322
#endif

// The generated C++ parser tables are split into separate translation units so
// each native input stays below Blood's 16 MiB test-verdict hashing limit.
#define CPP_LARGE_STATE_COUNT 2322
#define CPP_SYMBOL_COUNT 538

extern const uint16_t ts_parse_table[CPP_LARGE_STATE_COUNT][CPP_SYMBOL_COUNT];
extern const uint16_t ts_small_parse_table[];
extern const uint32_t ts_small_parse_table_map[];
extern const TSParseActionEntry ts_parse_actions[];

#endif
