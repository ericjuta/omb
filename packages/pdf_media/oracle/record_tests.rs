//! Writes what goes in and out of some functions, one JSON line per call that no recorded call made.
use crate::structure_tree::StructTable;
use crate::tables::{Table, TableKind};
use crate::types::{ItemType, PdfLine, PdfRect, TextItem};
use std::cell::Cell;
use std::io::Write;

thread_local!(static DEPTH: Cell<u32> = const { Cell::new(0) });

/// Runs `f`; true when it is the outermost recorded call.
pub(crate) fn call<T>(f: impl FnOnce() -> T) -> (T, bool) {
    let outer = DEPTH.with(|d| { d.set(d.get() + 1); d.get() == 1 });
    let out = f();
    DEPTH.with(|d| d.set(d.get() - 1));
    (out, outer)
}

pub(crate) fn put(name: &str, fields: &[(&str, String)]) {
    let Some(path) = std::env::var_os("PDF_RECORD") else { return };
    let line = format!("{{\"f\":\"{name}\",{}}}\n", fields.iter().map(|(k, v)| format!("\"{k}\":{v}")).collect::<Vec<_>>().join(","));
    if line.contains("NaN") || line.contains("inf,") || line.contains("inf]") || line.len() > 120_000 { return; }
    std::fs::OpenOptions::new().create(true).append(true).open(path).unwrap().write_all(line.as_bytes()).unwrap();
}

pub(crate) fn text(s: &str) -> String { serde_json::to_string(s).unwrap() }

pub(crate) fn list(v: impl IntoIterator<Item = String>) -> String { format!("[{}]", v.into_iter().collect::<Vec<_>>().join(",")) }

pub(crate) fn items(items: &[TextItem]) -> String {
    list(items.iter().map(|i| {
        let kind = match i.item_type { ItemType::Text => 0, ItemType::Image => 1, ItemType::FormField => 3, _ => 2 };
        let flags = i.is_bold as u32 | (i.is_italic as u32) << 1 | (i.is_underline as u32) << 2 | (i.is_strikeout as u32) << 3 | (i.layout_strikeout as u32) << 4
            | (i.advance_known as u32) << 5 | (i.legacy_symbol_rewrite as u32) << 6;
        format!("[{},{},{},{},{},{},{},{},{},{},{},{},{}]", text(&i.text), i.x, i.y, i.width, i.height, i.rotation, text(&i.font), i.font_size, i.page, flags, kind,
            i.mcid.map_or("null".into(), |m| m.to_string()), i.baseline_shift)
    }))
}

pub(crate) fn rects(v: &[PdfRect]) -> String { list(v.iter().map(|r| format!("[{},{},{},{},{}]", r.x, r.y, r.width, r.height, r.page))) }

pub(crate) fn lines(v: &[PdfLine]) -> String { list(v.iter().map(|r| format!("[{},{},{},{},{}]", r.x1, r.y1, r.x2, r.y2, r.page))) }

pub(crate) fn table(t: &Table) -> String {
    format!("{{\"columns\":{},\"rows\":{},\"cells\":{},\"items\":{},\"contents\":{}}}", list(t.columns.iter().map(|x| x.to_string())), list(t.rows.iter().map(|x| x.to_string())),
        list(t.cells.iter().map(|r| list(r.iter().map(|c| text(c))))), list(t.item_indices.iter().map(|x| x.to_string())), t.kind == TableKind::Toc)
}

pub(crate) fn tables(v: &[Table]) -> String { list(v.iter().map(table)) }

pub(crate) fn tagged(v: &[StructTable]) -> String {
    list(v.iter().map(|t| list(t.rows.iter().map(|r| list(r.cells.iter().map(|c| format!("[{},{}]", c.is_header, list(c.mcids.iter().map(|m| format!("[{},{}]", m.0, m.1))))))))))
}
