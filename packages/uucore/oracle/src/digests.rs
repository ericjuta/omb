use crate::{Out, Rng, field};
use std::collections::VecDeque;
use uucore::{
    checksum::{AlgoKind, BlakeLength, SUPPORTED_ALGORITHMS, SizedAlgoKind, escape_filename, parse_blake_length, unescape_filename},
    encoding::{
        BASE2LSBF, BASE2MSBF, Base32Wrapper, Base58Wrapper, Base64SimdWrapper, EncodingWrapper, SupportsFastDecodeAndEncode,
        Z85Wrapper,
        for_base_common::{BASE32, BASE32HEX, BASE64URL, HEXUPPER_PERMISSIVE},
    },
};

/// The input of length `len` that the tests make the same way.
fn input(len: usize) -> Vec<u8> {
    (0..len).map(|i| (i * 167 + (i >> 8) * 13 + len) as u8).collect()
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn raw(kind: SizedAlgoKind, data: &[u8]) -> Vec<u8> {
    let mut digest = kind.create_digest();
    digest.hash_update(data);
    let mut out = Vec::new();
    digest.result().write_raw(&mut out).unwrap();
    out
}

pub fn sums(_: &mut Rng, out: &mut Out) {
    let sized = |name: &str, len| SizedAlgoKind::from_unsized(AlgoKind::from_cksum(name).unwrap(), len).unwrap();
    let mut kinds: Vec<(&str, Option<usize>)> = SUPPORTED_ALGORITHMS.iter().filter(|a| !["sha2", "sha3"].contains(a)).map(|&a| (a, None)).collect();
    kinds.extend([224, 256, 384, 512].map(|n| ("sha3", Some(n))));
    kinds.extend([1, 8, 20, 32, 63, 64].map(|n| ("blake2b", Some(n))));
    kinds.extend([1, 31, 64, 65, 200].map(|n| ("blake3", Some(n))));
    kinds.extend([0, 1, 7, 8, 9, 255, 2000].map(|n| ("shake128", Some(n))));
    kinds.extend([0, 3, 512, 1089, 3000].map(|n| ("shake256", Some(n))));
    for (name, len) in kinds {
        let kind = sized(name, len);
        let tag = if kind.is_legacy() { String::new() } else { kind.to_tag() };
        let long: &[usize] = &[0, 1, 2, 3, 4, 5, 7, 8, 9, 31, 55, 56, 57, 63, 64, 65, 111, 112, 113, 119, 120, 127, 128, 129, 135, 136, 137, 167, 168, 169, 255, 256, 257, 1000, 1023, 1024, 1025, 4096, 4097, 5000, 70_001];
        let lengths = if len.is_none() || name == "sha3" { long } else { &[0, 3, 136, 5000] };
        for &n in lengths {
            let len = len.map(|l| l.to_string()).unwrap_or_default();
            out.row(&[name, &len, &tag, &kind.bitlen().to_string(), &n.to_string(), &hex(&raw(kind, &input(n)))]);
        }
    }
}

fn codecs() -> Vec<(&'static str, Box<dyn SupportsFastDecodeAndEncode>)> {
    let plain = |encoding, multiple, unpadded| Box::new(EncodingWrapper::new(encoding, multiple, unpadded, b"x"));
    vec![
        ("base64", Box::new(Base64SimdWrapper::new(true, 4, 3, b"x"))),
        ("base64nopad", Box::new(Base64SimdWrapper::new(false, 4, 3, b"x"))),
        ("base64url", plain(BASE64URL, 4, 3)),
        ("base32", Box::new(Base32Wrapper::new(BASE32, 8, 5, b"x"))),
        ("base32hex", Box::new(Base32Wrapper::new(BASE32HEX, 8, 5, b"x"))),
        ("base16", plain(HEXUPPER_PERMISSIVE, 2, 1)),
        ("base2lsbf", plain(BASE2LSBF, 8, 1)),
        ("base2msbf", plain(BASE2MSBF, 8, 1)),
        ("z85", Box::new(Z85Wrapper {})),
        ("base58", Box::new(Base58Wrapper {})),
    ]
}

/// Encoded inputs, then texts to decode: whole, joined, cut and changed ones.
pub fn encodings(rng: &mut Rng, out: &mut Out) {
    for (name, codec) in codecs() {
        let encode = |data: &[u8]| {
            let mut text = VecDeque::new();
            codec.encode_to_vec_deque(data, &mut text).map(|()| Vec::from(text)).map_err(|e| e.to_string())
        };
        let mut texts: Vec<Vec<u8>> = vec![vec![], b"=".to_vec(), b"====".to_vec(), b"========".to_vec(), b"#####".to_vec(), b"####0".to_vec(), b"00000####0".to_vec(), b"00000###00".to_vec(), b"00000###3a".to_vec(), b"%nSc0".to_vec(), b"%nSc1".to_vec(), b"1".to_vec(), b"111".to_vec()];
        for i in 0..120 {
            let len = if i < 40 { i / 2 } else { rng.below(30) };
            let mut data: Vec<u8> = (0..len).map(|_| rng.next() as u8).collect();
            if i % 7 == 0 {
                data.iter_mut().take(3).for_each(|b| *b = 0);
            }
            let text = match encode(&data) {
                Ok(text) => {
                    out.row(&[name, "encode", &hex(&data), &format!("={}", field(&text))]);
                    text
                }
                Err(e) => {
                    out.row(&[name, "encode", &hex(&data), &format!("!{e}")]);
                    continue;
                }
            };
            texts.push(text.clone());
            let mut cut = text.clone();
            cut.truncate(rng.below(text.len() + 1));
            texts.push(cut);
            let mut joined = text.clone();
            joined.extend(rng.pick(&texts.iter().map(Vec::as_slice).filter(|t| t.len() < 40).collect::<Vec<_>>()));
            texts.push(joined);
            if !text.is_empty() {
                let mut changed = text.clone();
                let at = if rng.below(2) == 0 { text.len() - 1 - rng.below(text.len().min(8)) } else { rng.below(text.len()) };
                changed[at] = rng.pick(b"A1z=#0\xff \nb");
                texts.push(changed);
            }
        }
        for text in texts {
            let mut data = Vec::new();
            let result = match codec.decode_into_vec(&text, &mut data) {
                Ok(()) => format!("={}", hex(&data)),
                Err(e) => format!("!{e}"),
            };
            out.row(&[name, "decode", &field(&text), &result]);
            if let Some(pad) = codec.pad_remainder(&text[..text.len().min(7)]) {
                out.row(&[name, "pad", &field(&text[..text.len().min(7)]), &format!("{}{}", u8::from(pad.had_invalid_tail), field(pad.chunk))]);
            }
        }
    }
}

pub fn algorithms(rng: &mut Rng, out: &mut Out) {
    for name in SUPPORTED_ALGORITHMS {
        let kind = AlgoKind::from_cksum(name).unwrap();
        let bits = kind.expected_digest_bit_len().map(|n| n.to_string()).unwrap_or_default();
        out.row(&["name", name, kind.to_uppercase(), kind.to_lowercase(), &u8::from(kind.is_legacy()).to_string(), &bits]);
        for len in [None, Some(0), Some(32), Some(224), Some(256), Some(384), Some(512), Some(513)] {
            let shown = len.map(|n: usize| n.to_string()).unwrap_or_default();
            let result = match SizedAlgoKind::from_unsized(kind, len) {
                Ok(k) => format!("={}", if k.is_legacy() { String::new() } else { k.to_tag() }),
                Err(e) => format!("!{e}"),
            };
            out.row(&["sized", name, &shown, &field(result)]);
        }
    }
    for kind in ["blake2b", "blake3"] {
        for text in ["0", "8", "12", "256", "512", "513", "520", "1024", "18446744073709551616", "+8", "-8", "", "x", "8 ", "99999999999999999999x", "x99999999999999999999", "it's"] {
            let result = match parse_blake_length(AlgoKind::from_cksum(kind).unwrap(), BlakeLength::String(text)) {
                Ok(n) => format!("={n}"),
                Err(e) => format!("!{e}"),
            };
            out.row(&["blake", kind, text, &field(result)]);
        }
    }
    for name in ["", "md5sum", "Md5", "sha-1", "crc32c"] {
        out.row(&["unknown", name, &field(AlgoKind::from_cksum(name).err().unwrap().to_string())]);
    }
    let parts: &[&[u8]] = &[b"a", b"\\", b"n", b"r", b"\n", b"\r", b" ", b"\xc3\xa9", b"\xff", b"\\n", b"\\\\"];
    for _ in 0..400 {
        let name = rng.join(parts, 6);
        let (plain, mark) = unescape_filename(&name);
        let (escaped, mark2) = escape_filename(&uucore::os_str_from_bytes(&name).unwrap());
        out.row(&["file", &field(&name), &field(plain), &field(mark), &field(escaped), &field(mark2)]);
    }
}
