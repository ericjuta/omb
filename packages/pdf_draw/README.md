# omb_pdf_draw

A page of a PDF as a picture: omp's native `renderPdfPage` (the crate hayro 0.10) and what the read tool does with it. Pure Blood.

```blood
provide { omb_pdf_draw.PageRenderer.Native } {
    let p = omb_pdf_draw.PageRenderer.render(path, 2, 874, signal)?   // fails with RenderError { code, message }
    p.png          // on white paper, the longer side with 874 pixels
    p.width, p.height, p.page_count
    p.missing      // what the page has and the picture lacks; empty for a complete picture
}
```

| What | For |
| --- | --- |
| `split_pdf_image_path("doc.pdf:page2.png")` | The path and the page that a read asks for |
| `PageRenderer` | Draws a page inside this program. Layers: `Native`, and `None`, which refuses every page |
| `PageShots` with the layer `Native` | A picture in a file of the temporary directory for the read tool: `PageRenderer` first, then `pdftoppm` or `mutool` |
| `no_backend_message` | Upstream's error when neither those programs nor a browser are there |

`RenderError.code.name()` is upstream's `code`: `ERR_PDF_PAGE_RANGE`, `ERR_PDF_LOAD` or `ERR_PDF_RENDER`.

`PageShots.shoot` fails with `NeedsBrowser` when only a browser may still draw the page; that step is the caller's. The caller removes the
file of a `PageShot`. Tell the model what `missing` says.

A renderer that takes too long is stopped by its signal: the content is left between two operators, and long work inside one operator is
bounded. `PageShots` gives each way 30 seconds.

## Files

| File | What it does |
| --- | --- |
| `page_name`, `renderer`, `shot`, `rasterizer` | The caller's side |
| `canvas/` | Geometry, curves, strokes, coverage, blending, layers and masks |
| `page/page`, `mend`, `interpret`, `state`, `drawer`, `lexer`, `access` | A page: damaged objects, its frame, its operators, annotations |
| `page/fonts`, `type1`, `codes`, `name_tables`, `foxit_fonts` | Text, with stand-ins for the 14 standard fonts |
| `page/autohint`, `autohint_tables`, `stemhint` | Hinting |
| `page/color`, `icc`, `cmyk_profile`, `function`, `shading` | Colours |
| `page/image`, `jpeg`, `jpx`, `jbig2`, `fax` | Images |

`oracle/README.md` tells how the fixtures are made.
