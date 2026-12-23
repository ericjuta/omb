//! The two names of `napi` that upstream's power code uses.
#[derive(Debug)]
pub struct Error {
	pub reason: String,
}

impl Error {
	pub fn from_reason(reason: impl Into<String>) -> Self {
		Self { reason: reason.into() }
	}
}

impl std::fmt::Display for Error {
	fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
		f.write_str(&self.reason)
	}
}

pub type Result<T> = std::result::Result<T, Error>;
