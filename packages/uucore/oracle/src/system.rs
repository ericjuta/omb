use std::{ffi::OsStr, os::unix::ffi::OsStrExt, path::Path, process::Command};

use uucore::{fs, i18n, mode, signals};

use crate::{Out, Rng, field};

pub fn modes(rng: &mut Rng, out: &mut Out) {
    let pieces: &[&[u8]] = &[
        b"u", b"g", b"o", b"a", b"+", b"-", b"=", b"+", b"=", b"r", b"w", b"x", b"X", b"s", b"t", b",", b" ", b"7", b"0", b"644",
        b"4755", b"00755", b"u+x", b"g=u", b"o-w", b"10000", b"9", b"+77777777777", b"z", b"\xC3\xA9",
    ];
    for i in 0..3000 {
        let text = String::from_utf8(rng.join(pieces, if i % 3 == 0 { 3 } else { 6 })).unwrap();
        let (before, umask, dir) = (rng.below(0o10000) as u32, rng.pick(&[0, 0o022, 0o077, 0o027]), rng.below(2) == 1);
        let after = match mode::parse_chmod(before, &text, dir, umask) {
            Ok(m) => m.to_string(),
            Err(e) => format!("!{e}"),
        };
        out.row(&[&field(&text), &before.to_string(), &umask.to_string(), if dir { "d" } else { "f" }, &field(after)]);
    }
}

pub fn permissions(rng: &mut Rng, out: &mut Out) {
    for _ in 0..400 {
        let mode = rng.below(0o200000) as u32;
        out.row(&[&mode.to_string(), &fs::display_permissions_unix(mode, true), &fs::display_permissions_unix(mode, false)]);
    }
}

pub fn paths(rng: &mut Rng, out: &mut Out) {
    let pieces: &[&[u8]] = &[b"/", b"/", b"//", b".", b"..", b"a", b"b.c", b"/.", b"/./", b"/..", b" ", b"\xFF"];
    for _ in 0..1500 {
        let path = rng.join(pieces, 9);
        let p = Path::new(OsStr::from_bytes(&path));
        let bytes = |p: std::path::PathBuf| field(p.as_os_str().as_bytes());
        // `dir_strip_dot_for_creation` goes through text only to look at the end.
        out.row(&[&field(&path), &bytes(fs::normalize_path(p)), &bytes(fs::dir_strip_dot_for_creation(p))]);
    }
}

pub fn signal_names(rng: &mut Rng, out: &mut Out) {
    let number = |n: Option<usize>| n.map_or("-".into(), |n| n.to_string());
    let mut row = |text: &str| {
        out.row(&[&field(text), &number(signals::signal_by_name_or_value(text)), &number(signals::signal_list_value_by_name_or_number(text))]);
    };
    for n in 0..70 {
        row(&n.to_string());
        if let Some(name) = signals::signal_list_name_by_value(n) {
            row(&name);
            row(&format!("sig{}", name.to_lowercase()));
        }
    }
    let pieces: &[&[u8]] = &[b"SIG", b"sig", b"INT", b"term", b"RTMIN", b"RTMAX", b"+", b"1", b"-1", b" ", b"exit", b"CLD", b"IO"];
    for _ in 0..200 {
        row(std::str::from_utf8(&rng.join(pieces, 3)).unwrap());
    }
}

pub fn locales(rng: &mut Rng, out: &mut Out) {
    let pieces: &[&[u8]] = &[
        b"C", b"POSIX", b"en", b"de", b"zh", b"und", b"eng", b"root", b"_US", b"-US", b"_GB", b"_419", b"_Latn", b"_valencia", b"_1994",
        b"_abcd", b"_POSIX", b".UTF-8", b".utf8", b".Utf-8", b".ISO-8859-1", b"@euro", b".", b"@", b"_", b"5", b"",
    ];
    for _ in 0..1200 {
        let name = String::from_utf8(rng.join(pieces, 4)).unwrap();
        // SAFETY: the oracle has one thread.
        unsafe {
            std::env::remove_var("LC_ALL");
            std::env::remove_var("LANG");
            std::env::set_var("LC_OMB", &name);
        }
        let (locale, encoding) = i18n::get_locale_from_env("LC_OMB");
        let und = locale == "und".parse::<icu_locale::Locale>().unwrap();
        out.row(&[&field(&name), if und { "-" } else { "+" }, if encoding == i18n::UEncoding::Utf8 { "8" } else { "A" }]);
    }
}

const MB_LOCALES: &[&str] = &[
    "", "C", "en_US.UTF-8", "zh_CN", "zh_SG@pinyin", "zh_TW", "zh_HK.UTF-8", "zh_CN.GBK", "x.gb2312@y", "ja_JP.eucJP", "ja_JP.EUC-JP",
    "ko_KR.euckr", "ko_KR", "zh_TW.Big5", "zh_HK.big5-hkscs", "zh_TW.EUC-TW", "ja_JP.SJIS",
];

/// The crate reads the locale once in a process, so each has its own.
pub fn char_lengths(_: &mut Rng, out: &mut Out) {
    for locale in MB_LOCALES {
        let exe = std::env::current_exe().unwrap();
        let got = Command::new(exe).arg("--mb").env_clear().env("LC_CTYPE", locale).output().unwrap();
        for line in String::from_utf8(got.stdout).unwrap().lines() {
            out.row(&[locale, line]);
        }
    }
}

pub fn print_char_lengths(rng: &mut Rng) {
    let edges = [0x00, 0x2F, 0x30, 0x39, 0x3A, 0x40, 0x41, 0x7E, 0x7F, 0x80, 0x81, 0x8E, 0x8F, 0xA0, 0xA1, 0xBF, 0xC1, 0xC2, 0xDF, 0xE0, 0xEF, 0xF0, 0xF4, 0xF5, 0xFE, 0xFF];
    for _ in 0..300 {
        let bytes: Vec<u8> = (0..rng.below(4) + 1).map(|_| rng.pick(&edges)).collect();
        println!("{}\t{}", field(&bytes), i18n::charmap::mb_char_len(&bytes));
    }
}
