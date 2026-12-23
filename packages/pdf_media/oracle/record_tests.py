"""Record what the tests of pdf-inspector give to its searches for tables, charts and drawn marks, and what comes out.

    python record_tests.py CRATE          # a copy of pdf-inspector 1.27.1; its sources are changed
    PDF_RECORD=OUT cargo test --lib       # in that copy, with one test thread
    python record_tests.py --pick OUT ../fixtures/recorded.jsonl

For an offline build, the copy's manifest loses the optional dependencies, `env_logger` and `tempfile`, gets `serde_json`, and
takes the lock file of this oracle. 17 of the crate's 1,636 tests need files that are not published with it.
"""
import json,os,re,shutil,sys
if sys.argv[1]=='--pick':
    seen=set()
    with open(sys.argv[3],'w') as out:
        for l in open(sys.argv[2]):
            d=json.loads(l)
            if l not in seen and not (d['f']=='marks' and not d['rects'] and not d['strokes']): out.write(l)
            seen.add(l)
    sys.exit()
shutil.copy(os.path.join(os.path.dirname(os.path.abspath(__file__)),'record_tests.rs'),sys.argv[1]+'/src/record.rs')
R=sys.argv[1]+'/src/'
def wrap(f,name,wrapper):
    s=open(R+f).read(); m=re.search(r'(pub(?:\(crate\))? )?fn '+name+r'\(',s); assert m,name
    s=s[:m.start()]+wrapper+'\n'+s[m.start():].replace('fn '+name+'(','fn '+name+'_plain(',1)
    open(R+f,'w').write(s)
T='&[crate::types::TextItem]';P='&[crate::types::PdfRect]';L='&[crate::types::PdfLine]';V='Vec<crate::tables::Table>'
wrap('tables/detect_lines.rs','detect_tables_from_lines',f'''pub fn detect_tables_from_lines(items: {T}, lines: {L}, page: u32) -> {V} {{
    let (out, outer) = crate::record::call(|| detect_tables_from_lines_plain(items, lines, page));
    if outer {{ crate::record::put("lines", &[("items", crate::record::items(items)), ("lines", crate::record::lines(lines)), ("page", page.to_string()), ("out", crate::record::tables(&out))]); }}
    out
}}''')
wrap('tables/detect_rects.rs','detect_tables_from_rects',f'''pub fn detect_tables_from_rects(items: {T}, rects: {P}, page: u32) -> ({V}, Vec<RectHintRegion>) {{
    let (out, outer) = crate::record::call(|| detect_tables_from_rects_plain(items, rects, page));
    if outer {{ crate::record::put("rects", &[("items", crate::record::items(items)), ("rects", crate::record::rects(rects)), ("page", page.to_string()), ("out", crate::record::tables(&out.0)),
        ("hints", crate::record::list(out.1.iter().map(|h| format!("[{{}},{{}},{{}},{{}},{{}}]", h.y_top, h.y_bottom, h.x_left, h.x_right, h.cluster_rects.len()))))]); }}
    out
}}''')
wrap('tables/detect_struct.rs','detect_tables_from_struct_tree',f'''pub fn detect_tables_from_struct_tree(items: {T}, struct_tables: &[StructTable], page: u32) -> {V} {{
    let (out, outer) = crate::record::call(|| detect_tables_from_struct_tree_plain(items, struct_tables, page));
    if outer {{ crate::record::put("tags", &[("items", crate::record::items(items)), ("tagged", crate::record::tagged(struct_tables)), ("page", page.to_string()), ("out", crate::record::tables(&out))]); }}
    out
}}''')
wrap('tables/detect_heuristic.rs','detect_tables_with_page_width',f'''pub(crate) fn detect_tables_with_page_width(items: {T}, base_font_size: f32, skip_body_font: bool, page_width: f32) -> {V} {{
    let (out, outer) = crate::record::call(|| detect_tables_with_page_width_plain(items, base_font_size, skip_body_font, page_width));
    if outer {{ crate::record::put("text", &[("items", crate::record::items(items)), ("base", base_font_size.to_string()), ("small", skip_body_font.to_string()), ("width", page_width.to_string()), ("out", crate::record::tables(&out))]); }}
    out
}}''')
wrap('extractor/underline.rs','mark_underlined_items',f'''pub(crate) fn mark_underlined_items(items: &mut [TextItem], rects: {P}, lines: &[UnderlineLine], page: u32) {{
    let before = crate::record::items(items);
    let ((), outer) = crate::record::call(|| mark_underlined_items_plain(items, rects, lines, page));
    if outer {{ crate::record::put("marks", &[("items", before), ("rects", crate::record::rects(rects)), ("page", page.to_string()),
        ("strokes", crate::record::list(lines.iter().map(|r| format!("[{{}},{{}},{{}},{{}},{{}},{{}}]", r.x1, r.y1, r.x2, r.y2, r.page, r.stroke_width)))), ("out", crate::record::items(items))]); }}
}}''')
wrap('markdown/mod.rs','chart_regions_by_page',f'''pub(crate) fn chart_regions_by_page(items: {T}, rects: {P}, lines: {L}) -> PageChartRegions {{
    let (out, outer) = crate::record::call(|| chart_regions_by_page_plain(items, rects, lines));
    if outer {{
        let mut all: Vec<String> = Vec::new();
        for (page, v) in &out {{ for r in v {{ all.push(format!("[{{}},{{}},{{}},{{}},{{}}]", page, r.0, r.1, r.2, r.3)); }} }}
        all.sort();
        crate::record::put("charts", &[("items", crate::record::items(items)), ("rects", crate::record::rects(rects)), ("lines", crate::record::lines(lines)), ("out", crate::record::list(all))]);
    }}
    out
}}''')
wrap('tables/format.rs','table_to_markdown','''pub fn table_to_markdown(table: &Table) -> String {
    let (out, outer) = crate::record::call(|| table_to_markdown_plain(table));
    if outer { crate::record::put("format", &[("table", crate::record::table(table)), ("out", crate::record::text(&out))]); }
    out
}''')
s=open(R+'lib.rs').read(); s=s.replace('pub mod structure_tree;','pub mod structure_tree;\npub(crate) mod record;',1) if 'pub mod structure_tree;' in s else s.replace('mod structure_tree;','mod structure_tree;\npub(crate) mod record;',1)
open(R+'lib.rs','w').write(s)
