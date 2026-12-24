"""Makes a PDF with images in JPEG 2000, one page for each, with OpenJPEG 2.5 through its C interface.

usage: python3 jpx_cases.py OUT_FILE [LIBRARY]
"""
import ctypes as C
import math
import os
import struct
import sys
import tempfile

from jbig2_cases import write_pdf

I, U, F = C.c_int32, C.c_uint32, C.c_float


class Poc(C.Structure):
    _fields_ = [(n, U) for n in "resno0 compno0 layno1 resno1 compno1 layno0 precno0 precno1".split()] + [("prg1", I), ("prg", I), ("progorder", C.c_char * 5)] + [
        (n, U) for n in ("tile tx0 tx1 ty0 ty1 layS resS compS prcS layE resE compE prcE txS txE tyS tyE dx dy lay_t res_t comp_t prc_t tx0_t ty0_t").split()]


class Parameters(C.Structure):
    _fields_ = [(n, I) for n in "tile_size_on cp_tx0 cp_ty0 cp_tdx cp_tdy cp_disto_alloc cp_fixed_alloc cp_fixed_quality".split()] + [
        ("cp_matrice", C.c_void_p), ("cp_comment", C.c_char_p), ("csty", I), ("prog_order", I), ("POC", Poc * 32), ("numpocs", U), ("tcp_numlayers", I),
        ("tcp_rates", F * 100), ("tcp_distoratio", F * 100), ("numresolution", I), ("cblockw_init", I), ("cblockh_init", I), ("mode", I),
        ("irreversible", I), ("roi_compno", I), ("roi_shift", I), ("res_spec", I), ("prcw_init", I * 33), ("prch_init", I * 33),
        ("infile", C.c_char * 4096), ("outfile", C.c_char * 4096), ("index_on", I), ("index", C.c_char * 4096), ("image_offset_x0", I), ("image_offset_y0", I),
        ("subsampling_dx", I), ("subsampling_dy", I), ("decod_format", I), ("cod_format", I),
        ("jpwl", I * (2 + 16 * 5 + 4 + 16 * 2)), ("cp_cinema", I), ("max_comp_size", I), ("cp_rsiz", I), ("tp_on", C.c_char), ("tp_flag", C.c_char),
        ("tcp_mct", C.c_char), ("jpip_on", I), ("mct_data", C.c_void_p), ("max_cs_size", I), ("rsiz", C.c_uint16), ("slack", C.c_char * 4096)]


class PartParameters(C.Structure):
    _fields_ = [(n, U) for n in "dx dy w h x0 y0 prec bpp sgnd".split()]


class Component(C.Structure):
    _fields_ = [(n, U) for n in "dx dy w h x0 y0 prec bpp sgnd resno_decoded factor".split()] + [("data", C.POINTER(I)), ("alpha", C.c_uint16)]


class Image(C.Structure):
    _fields_ = [(n, U) for n in "x0 y0 x1 y1 numcomps".split()] + [("color_space", I), ("comps", C.POINTER(Component)), ("icc", C.c_void_p), ("icc_len", U)]


def library(path):
    lib = C.CDLL(path)
    for name, result, given in [
            ("opj_image_create", C.POINTER(Image), [U, C.POINTER(PartParameters), I]), ("opj_create_compress", C.c_void_p, [I]),
            ("opj_set_default_encoder_parameters", None, [C.c_void_p]), ("opj_setup_encoder", I, [C.c_void_p, C.c_void_p, C.POINTER(Image)]),
            ("opj_stream_create_default_file_stream", C.c_void_p, [C.c_char_p, I]), ("opj_start_compress", I, [C.c_void_p, C.POINTER(Image), C.c_void_p]),
            ("opj_encode", I, [C.c_void_p, C.c_void_p]), ("opj_end_compress", I, [C.c_void_p, C.c_void_p]), ("opj_stream_destroy", None, [C.c_void_p]),
            ("opj_destroy_codec", None, [C.c_void_p]), ("opj_image_destroy", None, [C.POINTER(Image)]),
            ("opj_encoder_set_extra_options", I, [C.c_void_p, C.POINTER(C.c_char_p)])]:
        f = getattr(lib, name)
        f.restype, f.argtypes = result, given
    return lib


LIB = None


def sample(x, y, c, w, h):
    """A picture with slopes, a hard edge, a disc and some grain, 0 to 1."""
    v = [x / w, y / h, (x + y) / (w + h), 0.3 + 0.7 * (x / w)][c % 4]
    if (x - w * 0.55) ** 2 + (y - h * 0.45) ** 2 < (min(w, h) * 0.3) ** 2:
        v = [0.9, 0.2, 0.35, 0.8][c % 4]
    if x > w * 0.75 and y > h * 0.7:
        v = 1 - v
    if x < w * 0.4 and y < h * 0.4:
        v += 0.06 * math.sin(x * 1.7 + c) * math.sin(y * 2.3)
    return min(1, max(0, v))


def encode(w, h, channels=3, bits=8, jp2=False, signed=False, alpha=False, dx=(), origin=(0, 0), space=0, extra=(), indices=0, **set_):
    parts = (PartParameters * channels)()
    dx = list(dx) + [1] * (channels - len(dx))
    x1, y1 = origin[0] + w, origin[1] + h
    for c, p in enumerate(parts):
        p.dx = p.dy = dx[c]
        p.x0, p.y0 = origin
        p.w, p.h = -(-x1 // dx[c]) - -(-origin[0] // dx[c]), -(-y1 // dx[c]) - -(-origin[1] // dx[c])
        p.prec = p.bpp = bits[c] if isinstance(bits, tuple) else bits
        p.sgnd = int(signed)
    im = LIB.opj_image_create(channels, parts, space or (1 if channels >= 3 else 2))
    i = im.contents
    i.x0, i.y0, i.x1, i.y1 = origin[0], origin[1], x1, y1
    for c, p in enumerate(parts):
        top = (1 << p.prec) - 1
        for y in range(p.h):
            for x in range(p.w):
                v = (x // 5 + y // 7) % indices if indices else round(sample(x, y, c, p.w, p.h) * top)
                i.comps[c].data[y * p.w + x] = v - (top + 1) // 2 if signed else v
    if alpha:
        i.comps[channels - 1].alpha = alpha
    q = Parameters()
    LIB.opj_set_default_encoder_parameters(C.byref(q))
    assert (q.numresolution, q.cblockw_init, q.cblockh_init, q.roi_compno, q.subsampling_dx, q.subsampling_dy) == (6, 64, 64, -1, 1, 1), "another layout of the parameters"
    q.numresolution = 4
    q.tcp_mct = bytes([1 if channels >= 3 and len(set(dx[:3])) == 1 else 0])
    rates = set_.pop("rates", (0,))
    q.tcp_numlayers, q.cp_disto_alloc = len(rates), 1
    for k, r in enumerate(rates):
        q.tcp_rates[k] = r
    q.cp_tx0, q.cp_ty0 = 0, 0
    q.image_offset_x0, q.image_offset_y0 = origin
    if "tile" in set_:
        q.tile_size_on = 1
        q.cp_tdx, q.cp_tdy = set_.pop("tile")
        q.cp_tx0, q.cp_ty0 = set_.pop("tile_origin", (0, 0))
    for k, (a, b) in enumerate(set_.pop("precincts", ())):
        q.prcw_init[k], q.prch_init[k] = a, b
        q.res_spec, q.csty = k + 1, q.csty | 1
    for k, given in enumerate(set_.pop("orders", ())):
        o = q.POC[k]
        o.tile, o.resno0, o.compno0, o.layno1, o.resno1, o.compno1, o.prg1 = given
        q.numpocs = k + 1
    q.csty |= set_.pop("markers", 0)
    for k, v in set_.items():
        setattr(q, k, v)
    codec = LIB.opj_create_compress(2 if jp2 else 0)
    assert LIB.opj_setup_encoder(codec, C.byref(q), im)
    if extra:
        assert LIB.opj_encoder_set_extra_options(codec, (C.c_char_p * (len(extra) + 1))(*[e.encode() for e in extra], None))
    place, name = tempfile.mkstemp()
    os.close(place)
    try:
        stream = LIB.opj_stream_create_default_file_stream(name.encode(), 0)
        assert LIB.opj_start_compress(codec, im, stream) and LIB.opj_encode(codec, stream) and LIB.opj_end_compress(codec, stream)
        LIB.opj_stream_destroy(stream)
        with open(name, "rb") as f:
            data = f.read()
    finally:
        os.unlink(name)
    LIB.opj_destroy_codec(codec)
    LIB.opj_image_destroy(im)
    return data


def box(name, data):
    return struct.pack(">I", len(data) + 8) + name + data


def jp2(w, h, code, count, space=16, bits=8, more=b""):
    head = box(b"ihdr", struct.pack(">IIHBBBB", h, w, count, bits - 1, 7, 0, 0)) + box(b"colr", struct.pack(">BBBI", 1, 0, 0, space)) + more
    return box(b"jP  ", b"\r\n\x87\n") + box(b"ftyp", b"jp2 \0\0\0\0jp2 ") + box(b"jp2h", head) + box(b"jp2c", code)


def palette(colors, size=8):
    return box(b"pclr", struct.pack(">HB", len(colors), 3) + bytes([size - 1] * 3) + bytes(v for c in colors for v in c)) + box(b"cmap", b"".join(struct.pack(">HBB", 0, 1, k) for k in range(3)))


COLORS = [(250, 240, 230), (20, 90, 160), (200, 40, 30), (30, 140, 60), (240, 200, 20), (90, 30, 120), (10, 10, 10)]
RGB, GRAY, CMYK = "/ColorSpace /DeviceRGB", "/ColorSpace /DeviceGray", "/ColorSpace /DeviceCMYK"


def cases():
    out = []

    def add(name, w, h, data, entries="", shown=None):
        out.append((name, w, h, data, entries, shown or (w, h)))

    add("reversible", 67, 45, encode(67, 45), RGB)
    add("irreversible", 67, 45, encode(67, 45, irreversible=1), RGB)
    add("gray", 50, 61, encode(50, 61, 1), GRAY)
    add("small rate in layers", 70, 60, encode(70, 60, irreversible=1, rates=(40, 20, 8)), RGB)
    for k, name in enumerate(["layers first", "levels first", "levels, places", "places first", "components first"]):
        add("order: " + name, 71, 53, encode(71, 53, prog_order=k, rates=(20, 6, 0), precincts=[(32, 32), (16, 16), (16, 32)]), RGB)
    for bit, name in [(1, "raw bits"), (2, "contexts start anew"), (4, "every pass ends"), (8, "causal"), (16, "predictable end"), (32, "segment marks"), (63, "all of them"), (5, "raw bits, every pass ends")]:
        add("blocks: " + name, 64, 48, encode(64, 48, 1, mode=bit, rates=(8, 3, 0)), GRAY)
    add("blocks of 4 by 64", 66, 80, encode(66, 80, 1, cblockw_init=4, cblockh_init=64), GRAY)
    add("blocks of 64 by 4", 66, 80, encode(66, 80, 1, cblockw_init=64, cblockh_init=4), GRAY)
    add("tiles", 90, 70, encode(90, 70, tile=(37, 29)), RGB)
    add("tiles off the origin", 80, 66, encode(80, 66, tile=(33, 31), tile_origin=(3, 5), origin=(11, 7), irreversible=1), RGB)
    add("tiles in parts", 80, 66, encode(80, 66, tile=(48, 48), tp_on=b"\1", tp_flag=b"R"), RGB)
    add("markers of packets", 60, 60, encode(60, 60, markers=6), RGB)
    add("order changes", 64, 64, encode(64, 64, rates=(10, 0), orders=[(1, 0, 0, 1, 4, 3, 0), (1, 0, 0, 2, 4, 3, 1)], tile=(64, 64)), RGB)
    add("a lifted channel", 48, 48, encode(48, 48, roi_compno=0, roi_shift=5), RGB)
    add("coarser colours", 64, 50, encode(64, 50, dx=(1, 2, 2)), RGB)
    add("no levels", 40, 30, encode(40, 30, numresolution=1), RGB)
    add("many levels", 40, 30, encode(40, 30, tile=(1024, 1024), numresolution=9), RGB)
    add("one pixel", 1, 1, encode(1, 1, tile=(64, 64)), RGB)
    add("one row", 60, 1, encode(60, 1, 1, tile=(64, 64)), GRAY)
    add("one column", 1, 60, encode(1, 60, 1, tile=(64, 64), irreversible=1), GRAY)
    add("sixteen bits", 40, 40, encode(40, 40, 1, bits=16), GRAY)
    add("four bits", 40, 40, encode(40, 40, 1, bits=4), GRAY)
    add("one bit", 40, 40, encode(40, 40, 1, bits=1), GRAY)
    add("signed", 40, 40, encode(40, 40, 1, signed=True), GRAY)
    add("four colours", 40, 40, encode(40, 40, 4), CMYK)
    add("its own space", 40, 40, encode(40, 40, jp2=True))
    add("its own gray", 40, 40, encode(40, 40, 1, jp2=True))
    add("a bare codestream", 40, 40, encode(40, 40))
    add("its own alpha", 40, 40, encode(40, 40, 4, jp2=True, alpha=1), "/SMaskInData 1")
    add("its own alpha, multiplied", 40, 40, encode(40, 40, 4, jp2=True, alpha=2), "/SMaskInData 2")
    add("alpha not asked for", 40, 40, encode(40, 40, 4, jp2=True, alpha=1), RGB)
    index = encode(56, 42, 1, indices=7, bits=8)
    add("a palette", 56, 42, jp2(56, 42, index, 1, more=palette(COLORS)))
    table = "".join("%02x%02x%02x" % c for c in COLORS)
    add("indices", 56, 42, index, f"/ColorSpace [/Indexed /DeviceRGB 6 <{table}>]")
    add("indices of four bits", 56, 42, encode(56, 42, 1, indices=7, bits=4), f"/ColorSpace [/Indexed /DeviceRGB 6 <{table}>]")
    add("luminance", 40, 40, jp2(40, 40, encode(40, 40, tcp_mct=b"\0"), 3, 18))
    add("a turned range", 40, 40, encode(40, 40, 1), GRAY + " /Decode [1 0]")
    add("shown small", 160, 120, encode(160, 120, irreversible=1, rates=(20,)), RGB, (37, 28))
    long = encode(90, 80, rates=(30, 10, 3))
    add("cut off", 90, 80, long[:len(long) * 2 // 3], RGB)
    return out


def pages(everything):
    for name, w, h, data, entries, shown in everything:
        yield shown, [(f"<< /Type /XObject /Subtype /Image /Width {w} /Height {h} {entries} /Filter /JPXDecode", data)]


if __name__ == "__main__":
    LIB = library(sys.argv[2] if len(sys.argv) > 2 else "libopenjp2.so.7")
    everything = cases()
    with open(sys.argv[1], "wb") as f:
        f.write(write_pdf(pages(everything)))
    print("\n".join(f"{i + 1} {c[0]}" for i, c in enumerate(everything)))
