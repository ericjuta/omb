use crate::esc;
use omp_xfs::{Detail, FileType, Fs, walk::{self, Action, Event, Follow, Options, Order, Tree, TreeOptions}};
use std::{fmt::Write, path::Path, time::Instant};

/// `FLAGS`: h(idden) g(itignore) G(no .git) n(o node_modules) l(follow) d(etail) c(ache), and 0-9 for the depth.
fn options(flags: &str) -> Options {
    let mut o = Options::default();
    for c in flags.chars() {
        match c {
            'h' => o.hidden = true, 'g' => o.gitignore = true, 'G' => o.skip_git = true, 'n' => o.skip_node_modules = true, 'l' => o.follow_links = true,
            'd' => o.detail = Detail::Full, 'c' => o.cache = true, '0'..='9' => o.max_depth = Some(c as usize - 48), _ => {}
        }
    }
    o
}

/// Every entry in order, and the median time of `runs` walks on standard error.
pub fn write(root: &str, flags: &str, runs: usize, out: &str) {
    let rt = tokio::runtime::Runtime::new().unwrap();
    let opts = options(flags);
    let mut times = Vec::new();
    let mut text = String::new();
    for _ in 0..runs {
        let at = Instant::now();
        let got = rt.block_on(walk::collect(&Fs::native(), Path::new(root), &opts, true, |_, _| Action::Continue)).unwrap();
        times.push(at.elapsed());
        text.clear();
        for e in got.iter() {
            let t = match e.file_type { FileType::File => 'f', FileType::Dir => 'd', FileType::Symlink => 'l' };
            writeln!(text, "{}\t{t}\t{}\t{}\t{}", esc(e.path), e.depth, e.size.map_or("-".into(), |n| n.to_string()), e.mtime.map_or("-".into(), |n| n.to_string())).unwrap();
        }
    }
    times.sort();
    eprintln!("rust {flags} {} entries, median {} us, best {} us", text.lines().count(), times[runs / 2].as_micros(), times[0].as_micros());
    std::fs::write(out, text).unwrap();
}

/// The same for `Tree`. `FLAGS`: g G n d as above, H(idden left out) L(inks followed) p(aths' order) r(oot) c(ontents first) x (one filesystem) 1 (no reading ahead).
pub fn write_tree(root: &str, flags: &str, runs: usize, out: &str) {
    let rt = tokio::runtime::Runtime::new().unwrap();
    let mut o = TreeOptions::default();
    for c in flags.chars() {
        match c {
            'H' => o.hidden = false, 'g' => o.gitignore = true, 'G' => o.skip_git = true, 'n' => o.skip_node_modules = true, 'L' => o.follow = Follow::Always,
            'd' => o.detail = Detail::Full, 'p' => o.order = Order::Paths, 'r' => { o.emit_root = true; o.min_depth = 0 } 'c' => o.contents_first = true,
            'x' => o.same_file_system = true, '1' => o.workers = Some(1), _ => {}
        }
    }
    let mut times = Vec::new();
    let mut text = String::new();
    for _ in 0..runs {
        text.clear();
        let mut sum = 0;
        let at = Instant::now();
        rt.block_on(async {
            let mut tree = Tree::new(&Fs::native(), Path::new(root), &o).await.unwrap();
            while let Some(event) = tree.next().await { if let Event::Entry(e) = event { sum += e.path.len(); } }
        });
        times.push(at.elapsed());
        std::hint::black_box(sum);
    }
    rt.block_on(async {
        let mut tree = Tree::new(&Fs::native(), Path::new(root), &o).await.unwrap();
        while let Some(event) = tree.next().await {
            match event {
                Event::Entry(e) => {
                    let t = match e.file_type { FileType::File => 'f', FileType::Dir => 'd', FileType::Symlink => 'l' };
                    writeln!(text, "{}\t{}\t{t}\t{}\t{}\t{}", esc(e.path), esc(e.abs.as_os_str().as_encoded_bytes()), e.depth, e.size.map_or("-".into(), |n| n.to_string()), e.mtime.map_or("-".into(), |n| n.to_string())).unwrap();
                }
                Event::Error(e) => writeln!(text, "!{}\t{}", esc(e.path.as_os_str().as_encoded_bytes()), e.error).unwrap(),
            }
        }
    });
    times.sort();
    eprintln!("rust  tree {flags} {} events, median {} us, best {} us", text.lines().count(), times[runs / 2].as_micros(), times[0].as_micros());
    std::fs::write(out, text).unwrap();
}
