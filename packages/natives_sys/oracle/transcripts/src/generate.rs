//! Transcripts as omp writes them, and ones that no omp writes: odd types, repeated keys, lists for objects, escapes,
//! broken characters and lines that end too early.
use crate::rng::Rng;

const WORDS: &[&str] = &[
	"sed", "grep", "build", "the", "Error", "error:", "README.md", "src/main.rs", "ok", "x", "foo(bar", "a+b", "é", "漢字", "🦀", "naïve", "42", "TODO",
	"fail)", "{x}", "\\d", "\"quoted\"", "tab\there", "nul\u{1}", "\u{85}", "\u{3000}", "\u{a0}", "\u{2028}", "same same", "/usr/bin/sed",
];
const SEPARATORS: &[&str] = &[" ", " ", " ", "\n", "\r\n", "\n\n", "  ", "\t", "\u{3000}"];
const TOOLS: &[&str] = &["bash", "read", "grep", "edit", "漢"];
const MODELS: &[&str] = &["model-a", "model-b", ""];
const ROLES: &[&str] = &["user", "assistant", "assistant", "assistant", "toolResult", "toolResult"];
/// Around the change to daylight saving time and to the next day in New York.
const TIMES: &[&str] = &[
	"2024-03-10T04:59:59.999Z", "2024-03-10T05:00:00.000Z", "2024-03-10T06:59:59Z", "2024-03-10T07:00:00Z", "2024-06-01T10:00:00.000Z",
	"2024-06-01T10:01:00.500Z", "2024-06-01T10:02:00.000Z", "2024-06-01T10:03:00.000Z", "2024-06-02T03:59:59.999Z", "2024-06-02T04:00:00.000Z",
];
const ODD_TIMES: &[&str] = &[
	"2024-06-01T10:00:00+02:00", "2024-06-01t10:00:00z", "2024-06-01 10:00:00Z", "2024-06-01T10:00Z", "2024-06-01T10:00:00", "2024-06-01", "",
	"yesterday", "2024-06-01T10:00:60Z", "2024-13-01T10:00:00Z", "1969-12-31T23:59:59.999Z", "1970-01-01T00:00:00Z", "+002024-06-01T10:00:00Z",
	"2024-06-01T10:00:00.123456789Z", "2024-06-01T10:00:00-05:00[America/New_York]", " 2024-06-01T10:00:00Z", "9999-12-31T23:59:59Z", "20240601T100000Z",
	"1969-12-31T23:59:59.9995Z", "2024-06-01T24:00:00Z",
];
/// Values where a string belongs.
const ODD_VALUES: &[&str] = &[
	"null", "5", "-0.5e3", "true", "false", "[]", "{}", "[1,\"a\",[{}]]", "{\"a\":1,\"a\":2}", "1e400", "-", "01", "\"\\ud800\"", "\"\\q\"", "[\"\\ud800\"]",
	"{\"\\ud800\":1}", "{\"a\":\"\\udc00x\"}", "[1e999]", "[1,]", "{\"a\":1,}", "\"\\u00e9\\n\\/\\ud83e\\udd80\"", "nul", "[}", "", "1.", "\"\u{1}\"", "0e999999999999",
	"123456789012345678901234567890", "[tru]", "{1:2}", "{\"a\" 1}", "\"\\u12\"", "[1 2]",
];
const ARGUMENTS: &[&str] = &[
	"{}", "null", "[]", "5", "\"sed\"", "{\"n\":1.0,\"m\":1e16,\"k\":-0,\"j\":0.1,\"i\":1E-7,\"h\":100000000000000000000}", "{\"b\":2,\"a\":1,\"b\":\"sed again\"}",
	"{\"deep\":[[[{\"x\":\"grep me\"}]]]}", "{\"bad\":1e999}", "{\"bad\":\"\\udead\"}", "{ \"spaced\" : [ 1 , 2 ] }", "{\"u\":\"\\u0007\\u001f\\u007f\\u2028\"}",
	"{\"f\":[0.000001,1e-5,123456789.125,1e21,5e-324,1.7976931348623157e308,18446744073709551615,-9223372036854775808,-9223372036854775809]}",
];

pub struct File {
	pub newest: f64,
	pub bytes:  Vec<u8>,
}

pub fn text(rng: &mut Rng) -> String {
	let words = match rng.below(120) {
		0..10 => 0,
		10 => 120 + rng.below(400),
		11..15 => 20 + rng.below(60),
		_ => 1 + rng.below(6),
	};
	let mut out = String::new();
	if rng.once_in(6) {
		out.push_str(rng.pick(SEPARATORS));
	}
	for i in 0..words {
		if i > 0 {
			out.push_str(rng.pick(SEPARATORS));
		}
		out.push_str(rng.pick(WORDS));
	}
	if rng.once_in(6) {
		out.push_str(rng.pick(SEPARATORS));
	}
	if rng.once_in(150) {
		// Just around the lengths at which texts are cut.
		let unit = rng.pick(&["x", "é", "🦀"]);
		out = unit.repeat(rng.pick(&[1000, 1002, 1003, 1004, 3999, 4000, 4001, 4003, 4004]));
	}
	out
}

/// A JSON string, now and then with characters written as escapes that need none.
fn quoted(rng: &mut Rng, text: &str) -> String {
	if text.len() < 200 && rng.once_in(10) {
		let mut out = String::from("\"");
		for unit in text.encode_utf16() {
			out.push_str(&if rng.once_in(2) { format!("\\u{unit:04x}") } else { format!("\\u{unit:04X}") });
		}
		out.push('"');
		return out;
	}
	serde_json::to_string(text).unwrap()
}

fn field(rng: &mut Rng, text: &str) -> String {
	if rng.once_in(90) { rng.pick(ODD_VALUES).to_owned() } else { quoted(rng, text) }
}

fn object(rng: &mut Rng, mut fields: Vec<(&str, String)>) -> String {
	if rng.once_in(40) {
		let extra = rng.pick(ODD_VALUES).to_owned();
		let at = rng.below(fields.len() + 1);
		fields.insert(at, ("extra", extra));
	}
	if rng.once_in(150) && !fields.is_empty() {
		let again = rng.below(fields.len());
		let copy = (fields[again].0, fields[again].1.clone());
		fields.push(copy);
	}
	if rng.once_in(12) && fields.len() > 1 {
		let last = fields.pop().unwrap();
		let at = rng.below(fields.len());
		fields.insert(at, last);
	}
	if rng.once_in(200) {
		return format!("[{}]", fields.into_iter().map(|(_, value)| value).collect::<Vec<_>>().join(","));
	}
	let (colon, comma) = if rng.once_in(25) { (" : ", " ,\t") } else { (":", ",") };
	let mut out = String::from("{");
	for (i, (key, value)) in fields.iter().enumerate() {
		if i > 0 {
			out.push_str(comma);
		}
		if rng.once_in(150) {
			out.push_str(&format!("\"\\u{:04x}{}\"", key.as_bytes()[0], &key[1..]));
		} else {
			out.push_str(&format!("\"{key}\""));
		}
		out.push_str(colon);
		out.push_str(value);
	}
	out.push('}');
	out
}

fn arguments(rng: &mut Rng) -> String {
	if rng.once_in(5) {
		return rng.pick(ARGUMENTS).to_owned();
	}
	if rng.once_in(80) {
		let depth = rng.pick(&[60, 126, 127, 128, 300]);
		return format!("{}\"sed\"{}", "[".repeat(depth), "]".repeat(depth));
	}
	if rng.once_in(60) {
		return rng.pick(ODD_VALUES).to_owned();
	}
	let command = text(rng);
	let command = quoted(rng, &command);
	let mut fields = vec![("command", command)];
	if rng.once_in(3) {
		fields.push(("timeout", rng.below(100).to_string()));
	}
	object(rng, fields)
}

fn block(rng: &mut Rng, id: &str) -> String {
	match rng.below(9) {
		0 | 1 => {
			let text = text(rng);
			let fields = vec![("type", field(rng, "text")), ("text", field(rng, &text))];
			object(rng, fields)
		},
		2 | 3 => {
			let text = text(rng);
			let fields = vec![("type", field(rng, "thinking")), ("thinking", field(rng, &text)), ("signature", "\"s\"".to_owned())];
			object(rng, fields)
		},
		4 if rng.once_in(12) => rng.pick(ODD_VALUES).to_owned(),
		5 if rng.once_in(3) => "{\"type\":\"image\",\"data\":\"eA==\"}".to_owned(),
		_ => {
			let tool = rng.pick(TOOLS);
			let mut fields = vec![("type", field(rng, "toolCall")), ("id", field(rng, id)), ("name", field(rng, tool))];
			if !rng.once_in(15) {
				fields.push(("arguments", arguments(rng)));
			}
			object(rng, fields)
		},
	}
}

fn content(rng: &mut Rng, ids: &mut usize) -> String {
	if rng.once_in(5) {
		let text = text(rng);
		return field(rng, &text);
	}
	if rng.once_in(60) {
		return rng.pick(ODD_VALUES).to_owned();
	}
	let mut blocks = Vec::new();
	for _ in 0..rng.below(4) + usize::from(!rng.once_in(10)) {
		// Now and then an id comes again.
		if !rng.once_in(8) {
			*ids += 1;
		}
		blocks.push(block(rng, &format!("c{ids}")));
	}
	format!("[{}]", blocks.join(","))
}

fn message(rng: &mut Rng, ids: &mut usize, entry: usize) -> String {
	let role = if rng.once_in(25) { rng.pick(&["system", "bashExecution", ""]) } else { rng.pick(ROLES) };
	let mut fields = vec![("role", field(rng, role))];
	if !rng.once_in(40) {
		fields.push(("content", content(rng, ids)));
	}
	if role == "assistant" && !rng.once_in(5) {
		let model = rng.pick(MODELS);
		fields.push(("model", field(rng, model)));
	}
	if role == "toolResult" {
		let call = format!("c{}", (*ids + 1).saturating_sub(rng.below(3)));
		fields.push(("toolCallId", field(rng, &call)));
		if !rng.once_in(8) {
			let tool = rng.pick(TOOLS);
			fields.push(("toolName", field(rng, tool)));
		}
		if !rng.once_in(6) {
			fields.push(("isError", if rng.once_in(40) { rng.pick(ODD_VALUES) } else { rng.pick(&["true", "false", "false", "null"]) }.to_owned()));
		}
	}
	let inner = object(rng, fields);
	let time = if rng.once_in(12) { rng.pick(ODD_TIMES) } else { rng.pick(TIMES) };
	let mut fields = vec![("type", "\"message\"".to_owned())];
	if !rng.once_in(15) {
		// Two messages may have the same entry.
		let id = format!("e{}", if rng.once_in(6) { entry / 2 } else { entry });
		fields.push(("id", field(rng, &id)));
	}
	if rng.once_in(30) {
		// The role is not in the first kilobyte then.
		fields.push(("pad", format!("\"{}\"", "p".repeat(900 + rng.below(200)))));
	}
	fields.push(("timestamp", field(rng, time)));
	if !rng.once_in(4) {
		let version = rng.pick(&["19.1.1", "19.8.11"]);
		let runtime = if rng.once_in(40) { rng.pick(ODD_VALUES).to_owned() } else { format!("{{\"version\":{}}}", field(rng, version)) };
		fields.push(("runtime", runtime));
	}
	fields.push(("message", if rng.once_in(60) { rng.pick(ODD_VALUES).to_owned() } else { inner }));
	object(rng, fields)
}

fn header(rng: &mut Rng, number: usize) -> String {
	let mut fields = vec![("type", "\"session\"".to_owned()), ("version", "3".to_owned()), ("id", field(rng, &format!("s{number}")))];
	if !rng.once_in(15) {
		fields.push(("cwd", field(rng, "/work/é")));
	}
	object(rng, fields)
}

pub fn file(rng: &mut Rng, number: usize) -> File {
	let mut bytes = Vec::new();
	let mut ids = 0;
	if !rng.once_in(12) {
		bytes.extend(header(rng, number).into_bytes());
		bytes.push(b'\n');
	}
	let lines = rng.below(9);
	for entry in 0..lines {
		let mut line = match rng.below(40) {
			0 => header(rng, number + 100),
			1 => "{\"type\":\"custom\",\"message\":{\"role\":\"user\",\"content\":\"sed\"}}".to_owned(),
			2 => String::new(),
			3 => "{\"id\":\"e\",\"type\":\"message\",\"message\":{\"role\":\"user\",\"content\":\"sed\"}}".to_owned(),
			4 => "{ \"type\" : \"message\", \"message\" : { \"role\" : \"user\", \"content\" : \"spaced sed\" } }".to_owned(),
			_ => message(rng, &mut ids, entry),
		}
		.into_bytes();
		if rng.once_in(40) && !line.is_empty() {
			// Half written.
			line.truncate(rng.below(line.len()));
		}
		if rng.once_in(40) && !line.is_empty() {
			let at = rng.below(line.len());
			line[at] = rng.pick(&[0xff, 0xc3, 0x80, b'"', b'}', b' ', b'\\', 0x0c, 0]);
		}
		if rng.once_in(30) {
			line.extend_from_slice(rng.pick(&[&b"\r"[..], b" ", b"x", b"{}"]));
		}
		bytes.extend(line);
		if entry + 1 < lines || !rng.once_in(5) {
			bytes.push(b'\n');
		}
	}
	File { newest: rng.pick(&[1717236000000.0, 1717236060500.0, 1717300799999.0, 0.0, 1710046799999.5, 2e12]), bytes }
}
