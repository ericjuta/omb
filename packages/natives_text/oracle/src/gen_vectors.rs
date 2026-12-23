//! The seeded batches of `vectors_tests.blood`.
use napi::bindgen_prelude::{Array, Float32Array, Float64Array};

use crate::vectors::{cosine_similarity_pairs, mmr_rerank_indices, vector_index_top_k};

fn next(state: &mut u32) -> f64 {
	*state = state.wrapping_mul(1664525).wrapping_add(1013904223);
	f64::from(*state) / 4294967296.0
}

pub fn run() {
	let mut state = 0x9a175;
	let flat = (0..40 * 64).map(|_| next(&mut state) * 2.0 - 1.0).collect();
	let pairs = cosine_similarity_pairs(Float64Array::new(flat), 40, 64, 0.02).unwrap();
	println!("{}", pairs.chunks(2).map(|pair| format!("{},{} ", pair[0], pair[1])).collect::<String>());

	let mut state = 0x70b1;
	let matrix = (0..300 * 384).map(|_| (next(&mut state) * 2.0 - 1.0) as f32).collect();
	let query = (0..384).map(|_| next(&mut state) * 2.0 - 1.0).collect();
	let hits = vector_index_top_k(Float32Array::new(matrix), 384, Float64Array::new(query), 25).unwrap();
	println!("{}", hits.indices.iter().zip(hits.scores.iter()).map(|(row, score)| format!("{row}:{} ", score.to_bits())).collect::<String>());

	let words = ["alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta", "iota", "kappa"];
	let mut state = 0x33a11;
	let mut texts = Vec::new();
	let mut scores = Vec::new();
	for id in 0..60 {
		let count = 1 + (next(&mut state) * 8.0) as usize;
		let text: Vec<&str> = (0..count).map(|_| words[(next(&mut state) * 10.0) as usize]).collect();
		texts.push(text.join(" ").encode_utf16().collect::<Vec<u16>>());
		scores.push(next(&mut state) + f64::from(60 - id));
	}
	let mut out = String::new();
	for lambda in [0.0, 0.3, 0.7, 1.0] {
		for limit in [1, 10, 60, 65] {
			let picked = mmr_rerank_indices(Array(texts.clone()), Float64Array::new(scores.clone()), lambda, limit).unwrap();
			picked.iter().for_each(|index| out.push_str(&format!("{index} ")));
		}
	}
	println!("{out}");
}
