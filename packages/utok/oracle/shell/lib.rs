//! The one function that upstream's `tokens.rs` takes from its shell crate.
pub fn rayon_global_pool_available() -> bool {
	true
}
