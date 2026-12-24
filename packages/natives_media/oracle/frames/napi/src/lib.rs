//! What snapcompact.rs takes from the crate napi, without Node.
pub mod bindgen_prelude {
	#[derive(Debug)]
	pub struct Error {
		pub reason: String,
	}
	impl Error {
		pub fn from_reason(reason: impl Into<String>) -> Self {
			Self { reason: reason.into() }
		}
	}
	pub type Result<T> = std::result::Result<T, Error>;
	#[derive(Debug)]
	pub struct Latin1String(String);
	impl From<String> for Latin1String {
		fn from(s: String) -> Self {
			Self(s)
		}
	}
	impl std::ops::Deref for Latin1String {
		type Target = str;
		fn deref(&self) -> &str {
			&self.0
		}
	}
}
