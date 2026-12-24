//! Runs upstream's real code for `omb_natives_sys`: `arboard` and `x11rb-protocol` as released, and the
//! Linux half of `crates/natives/src/power.rs` as it stands.
//!
//!     OMP_NATIVES_SRC=<upstream>/crates/natives/src cargo build --offline
//!     scripts/offline ORACLE_SCRATCH=<scratch> HOME=<scratch> <binary> record ../../fixtures
//!
//! writes the fixtures of the tests. Called with the arguments the tests give `xclip`, it answers with
//! `arboard` instead: name the binary in `OMB_ARBOARD_CLIP` when running the tests.
use std::{
	fmt::Write as _,
	fs,
	io::{Read, Write},
	os::unix::net::UnixListener,
	path::Path,
	thread,
	time::Duration,
};

mod dbus_rt {
	include!(concat!(env!("OUT_DIR"), "/dbus_rt_body.rs"));
}
mod power {
	include!(concat!(env!("OUT_DIR"), "/power.rs"));
}

/// Ends the program when it could reach the user's own files.
fn guard() {
	let Some(home) = std::env::var_os("HOME") else { return };
	let scratch = std::env::var_os("ORACLE_SCRATCH").expect("HOME is set and ORACLE_SCRATCH is not");
	let inside = fs::canonicalize(home).unwrap().starts_with(fs::canonicalize(scratch).unwrap());
	assert!(inside, "HOME is not inside ORACLE_SCRATCH");
}

fn main() {
	assert!(std::process::Command::new(std::env::var_os("OMB_OFFLINE").expect("start this with scripts/offline")).arg("--check").status().is_ok_and(|s| s.success()));
	guard();
	let args: Vec<String> = std::env::args().skip(1).collect();
	match args.first().map(String::as_str) {
		Some("record") => record(Path::new(&args[1])),
		Some("power") => println!("{}", assertion()),
		_ => clip(&args),
	}
}

/// `-o -t TARGET` or `-quiet -i -t TARGET`.
fn clip(args: &[String]) {
	let target = args.iter().skip_while(|a| *a != "-t").nth(1).expect("-t");
	assert_eq!(target, "UTF8_STRING");
	let mut clipboard = arboard::Clipboard::new().unwrap();
	if args.iter().any(|a| a == "-o") {
		print!("{}", clipboard.get_text().unwrap());
		return;
	}
	let mut text = Vec::new();
	std::io::stdin().read_to_end(&mut text).unwrap();
	clipboard.set_text(String::from_utf8(text).unwrap()).unwrap();
	loop {
		thread::park();
	}
}

/// Takes an assertion as `PowerAssertion::start` does; the environment names the buses.
fn assertion() -> String {
	match power::platform::AssertionInner::start(Some("sleep"), false, "omb agent session") {
		Ok(_) => "held".to_string(),
		Err(error) => error.reason,
	}
}

fn record(out: &Path) {
	fs::create_dir_all(out).unwrap();
	fs::write(out.join("desktop_displays.tsv"), displays()).unwrap();
	fs::write(out.join("desktop_addresses.tsv"), addresses()).unwrap();
	fs::write(out.join("desktop_power.tsv"), powers()).unwrap();
}

/// A small generator, so that the fixtures are the same every time.
struct Dice(u64);

impl Dice {
	fn roll(&mut self, n: usize) -> usize {
		self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
		((self.0 >> 33) % n as u64) as usize
	}

	fn word(&mut self, parts: &[&str], most: usize) -> String {
		(0..self.roll(most) + 1).map(|_| parts[self.roll(parts.len())]).collect()
	}
}

fn displays() -> String {
	let mut dice = Dice(1);
	let mut out = String::new();
	let parts = [":", ".", "/", "0", "1", "65535", "65536", "+7", "-1", "unix", "unix:", "localhost", "tcp", "[::1]", "a", " "];
	for i in 0..1500 {
		let name = if i % 5 == 0 {
			dice.word(&parts, 7)
		} else {
			let protocol = ["", "", "", "unix/", "tcp/", "a:b/c/"][dice.roll(6)];
			let host = ["", "", "unix", "localhost", "10.0.0.7", "::1", "[::1]", "x.org", "a:b"][dice.roll(9)];
			let display = ["0", "1", "10", "+7", "007", "59535", "-1", "a", ""][dice.roll(9)];
			let screen = ["", "", ".0", ".2", ".65535", ".65536", ".", ".1.2"][dice.roll(8)];
			format!("{protocol}{host}:{display}{screen}")
		};
		if name.starts_with('/') || name.starts_with("unix:/") {
			continue;
		}
		let parsed = x11rb_protocol::parse_display::parse_display_with_file_exists_callback(&name, |_| false);
		let shown = match parsed {
			// The port of such a display overflows, which stops a debug build.
			Ok(d) if d.display > 59535 => continue,
			Ok(d) => {
				let places: Vec<String> = d
					.connect_instruction()
					.map(|a| match a {
						x11rb_protocol::parse_display::ConnectAddress::Hostname(host, port) => format!("{host}/{port}"),
						x11rb_protocol::parse_display::ConnectAddress::Socket(path) => path,
						_ => unreachable!(),
					})
					.collect();
				format!("{}|{}|{}|{}|{}", d.protocol.as_deref().unwrap_or("-"), d.host, d.display, d.screen, places.join(" "))
			},
			Err(_) => "bad".to_string(),
		};
		writeln!(out, "{name}\t{shown}").unwrap();
	}
	out
}

fn addresses() -> String {
	let mut dice = Dice(2);
	let mut out = String::new();
	let parts = [
		"unix:", "tcp:", "foo:", "path=", "/run/bus", "abstract=", "dir=", "tmpdir=", ",", ",", "host=localhost", "port=12", "port=70000", "family=ipv4",
		"family=x", "guid=0123456789abcdef0123456789abcdef", "guid=12", "a b", "%20", "=", ";", "é", "~",
	];
	let pairs = [
		"path=/run/bus", "path=/a b%20c/é", "abstract=/tmp/x~", "dir=/d", "tmpdir=/t", "host=localhost", "host=h", "port=12", "port=70000", "port=x",
		"port=+3", "family=ipv4", "family=ipv6", "family=x", "guid=0123456789abcdef0123456789abcdef", "guid=0123456789ABCDEF0123456789ABCDEF",
		"guid=12", "extra=1", "path=/run/bus;unix:path=/b",
	];
	for i in 0..1500 {
		let text = if i % 5 == 0 {
			dice.word(&parts, 6)
		} else {
			let kind = ["unix:", "unix:", "tcp:", "tcp:host=localhost,port=1,", "foo:"][dice.roll(5)];
			let some: Vec<&str> = (0..dice.roll(4)).map(|_| pairs[dice.roll(pairs.len())]).collect();
			format!("{kind}{}", some.join(","))
		};
		let shown = match text.parse::<zbus::Address>() {
			Ok(a) => a.to_string(),
			Err(e) => format!("! {e}"),
		};
		writeln!(out, "{text}\t{shown}").unwrap();
	}
	out
}

/// What upstream says when a bus misbehaves in the ways of the tests' fake bus.
fn powers() -> String {
	let dir = std::env::temp_dir().join(format!("omb-desktop-oracle-{}", std::process::id()));
	fs::create_dir(&dir).unwrap();
	let mut out = String::new();
	for how in ["missing", "refused", "hung", "rejecting", "empty", "wordless", "confused", "dropping"] {
		let path = dir.join(how);
		let server = (how != "missing").then(|| UnixListener::bind(&path).unwrap());
		if how == "refused" {
			drop(server);
		} else if let Some(server) = server {
			thread::spawn(move || serve(&server, how));
		}
		let said = std::process::Command::new(std::env::current_exe().unwrap())
			.arg("power")
			.env_clear()
			.env("DBUS_SYSTEM_BUS_ADDRESS", format!("unix:path={}", path.display()))
			.output()
			.unwrap();
		let text = String::from_utf8(said.stdout).unwrap().replace(&dir.display().to_string(), "@DIR@");
		writeln!(out, "{how}\t{}", text.trim_end()).unwrap();
	}
	fs::remove_dir_all(&dir).unwrap();
	out
}

/// The fake bus, over plain bytes so that it depends on nobody's D-Bus code.
fn serve(server: &UnixListener, how: &str) {
	let (mut client, _) = server.accept().unwrap();
	client.set_read_timeout(Some(Duration::from_secs(20))).unwrap();
	let mut got = Vec::new();
	let line = |client: &mut std::os::unix::net::UnixStream, got: &mut Vec<u8>| -> Option<String> {
		loop {
			if let Some(end) = got.iter().position(|b| *b == b'\n') {
				let line: Vec<u8> = got.drain(..=end).collect();
				return Some(String::from_utf8_lossy(&line).trim().to_string());
			}
			let mut some = [0; 4096];
			let n = client.read(&mut some).ok().filter(|n| *n > 0)?;
			got.extend_from_slice(&some[..n]);
		}
	};
	line(&mut client, &mut got);
	if how == "rejecting" {
		client.write_all(b"REJECTED KERBEROS_V4 ANONYMOUS\r\n").unwrap();
		line(&mut client, &mut got);
		return;
	}
	client.write_all(b"OK 0123456789abcdef0123456789abcdef\r\n").unwrap();
	line(&mut client, &mut got);
	client.write_all(b"AGREE_UNIX_FD\r\n").unwrap();
	line(&mut client, &mut got);
	for call in 0.. {
		let total = loop {
			if got.len() >= 16 {
				let field = |at: usize| u32::from_le_bytes(got[at..at + 4].try_into().unwrap()) as usize;
				let total = 16 + field(12).next_multiple_of(8) + field(4);
				if got.len() >= total {
					break total;
				}
			}
			let mut some = [0; 4096];
			match client.read(&mut some) {
				Ok(n) if n > 0 => got.extend_from_slice(&some[..n]),
				_ => return,
			}
		};
		let message: Vec<u8> = got.drain(..total).collect();
		let serial = u32::from_le_bytes(message[8..12].try_into().unwrap());
		if call == 0 {
			client.write_all(&reply(2, serial, "", "s", &text(":1.1"))).unwrap();
			continue;
		}
		match how {
			"dropping" => return,
			"empty" => client
				.write_all(&reply(3, serial, "org.freedesktop.DBus.Error.ServiceUnknown", "s", &text("nobody has that name")))
				.unwrap(),
			"wordless" => client.write_all(&reply(3, serial, "a.b.C", "", &[])).unwrap(),
			"confused" => client.write_all(&reply(2, serial, "", "u", &77u32.to_le_bytes())).unwrap(),
			_ => {},
		}
	}
}

fn text(s: &str) -> Vec<u8> {
	let mut out = (s.len() as u32).to_le_bytes().to_vec();
	out.extend_from_slice(s.as_bytes());
	out.push(0);
	out
}

fn reply(kind: u8, serial: u32, error: &str, signature: &str, body: &[u8]) -> Vec<u8> {
	let mut out = vec![b'l', kind, 0, 1];
	out.extend_from_slice(&(body.len() as u32).to_le_bytes());
	out.extend_from_slice(&(serial + 1000).to_le_bytes());
	out.extend_from_slice(&[0; 4]);
	let mut field = |code: u8, kind: &[u8], value: &[u8]| {
		while out.len() % 8 != 0 {
			out.push(0);
		}
		out.push(code);
		out.push(kind.len() as u8);
		out.extend_from_slice(kind);
		out.push(0);
		out.extend_from_slice(value);
	};
	field(5, b"u", &serial.to_le_bytes());
	if !error.is_empty() {
		field(4, b"s", &text(error));
	}
	if !signature.is_empty() {
		let mut value = vec![signature.len() as u8];
		value.extend_from_slice(signature.as_bytes());
		value.push(0);
		field(8, b"g", &value);
	}
	let fields = out.len() - 16;
	out[12..16].copy_from_slice(&(fields as u32).to_le_bytes());
	while out.len() % 8 != 0 {
		out.push(0);
	}
	out.extend_from_slice(body);
	out
}
