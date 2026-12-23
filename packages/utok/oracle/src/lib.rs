//! Upstream's own tokenizers and message counter as an addon for Bun, and the token ids that upstream's
//! addon keeps to itself. `generate.ts` asks it.
#![allow(dead_code, clippy::all)]

#[path = "../upstream/crates/natives/src"]
mod upstream {
	pub mod js;
	pub mod tokens;
	pub mod utils;
	pub mod utok;
}
// Where these files expect each other.
use upstream::{js, utils, utok};

use napi::JsString;
use napi_derive::napi;

const ALL: [utok::Encoding; 17] = {
	use utok::Encoding::*;
	[
		O200kBase, Cl100kBase, ClaudeV3, ClaudeV47, ClaudeV5, ClaudeV5Sonnet, Qwen3, DeepSeekV3, KimiK2, Glm5, Qwen2, MiniMax,
		Llama4, Gemma3, Gemma4, Gemini4, Jev,
	]
};

/// The count of `text` in encoding number `encoding`, as `Encoding` lists them.
#[napi]
pub fn count(text: JsString<'_>, encoding: u32) -> napi::Result<u32> {
	Ok(ALL[encoding as usize].count(&*js::utf16(text)?))
}

/// The ids, or nothing for an encoding that has only counts.
#[napi]
pub fn encode(text: JsString<'_>, encoding: u32) -> napi::Result<Option<Vec<u32>>> {
	Ok(ALL[encoding as usize].encode(&*js::utf16(text)?))
}
