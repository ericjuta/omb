//! Just enough of napi-rs for the text half of `crates/natives` to compile without Node.
use std::fmt;

#[derive(Clone, Copy, Debug)]
pub struct JsString<'a>(pub &'a [u16]);

#[derive(Clone, Copy, Debug)]
pub enum Status {
	InvalidArg,
	GenericFailure,
}

#[derive(Clone, Debug)]
pub struct Error {
	pub reason: String,
}

impl Error {
	pub fn new(_status: Status, reason: impl Into<String>) -> Self {
		Self { reason: reason.into() }
	}

	pub fn from_reason(reason: impl Into<String>) -> Self {
		Self { reason: reason.into() }
	}
}

impl fmt::Display for Error {
	fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
		f.write_str(&self.reason)
	}
}

pub type Result<T> = std::result::Result<T, Error>;

pub enum Either<A, B> {
	A(A),
	B(B),
}

impl<A, B> Either<A, B> {
	pub fn is_a(&self) -> bool {
		matches!(self, Self::A(_))
	}
}

pub mod bindgen_prelude {
	pub use super::{Either, Error, Result, Status};

	#[derive(Clone, Debug, PartialEq, Eq)]
	pub struct Utf16String(pub Vec<u16>);
	impl From<Vec<u16>> for Utf16String {
		fn from(units: Vec<u16>) -> Self {
			Self(units)
		}
	}
	impl std::ops::Deref for Utf16String {
		type Target = [u16];

		fn deref(&self) -> &[u16] {
			&self.0
		}
	}

	pub struct Unknown;

	macro_rules! typed_array {
		($($name:ident $unit:ty),*) => {$(
			#[derive(Clone, Debug)]
			pub struct $name(pub Vec<$unit>);
			impl $name {
				pub fn new(values: Vec<$unit>) -> Self {
					Self(values)
				}
			}
			impl From<Vec<$unit>> for $name {
				fn from(values: Vec<$unit>) -> Self {
					Self(values)
				}
			}
			impl std::ops::Deref for $name {
				type Target = [$unit];
				fn deref(&self) -> &[$unit] {
					&self.0
				}
			}
			impl AsRef<[$unit]> for $name {
				fn as_ref(&self) -> &[$unit] {
					&self.0
				}
			}
		)*};
	}
	typed_array!(Uint8Array u8, Uint32Array u32, Int32Array i32, Float32Array f32, Float64Array f64);

	pub struct Array(pub Vec<Vec<u16>>);
	impl Array {
		pub fn len(&self) -> u32 {
			self.0.len() as u32
		}

		pub fn get<'a, T: From<&'a [u16]>>(&'a self, index: u32) -> Result<Option<T>> {
			Ok(self.0.get(index as usize).map(|units| T::from(units.as_slice())))
		}
	}
	impl<'a> From<&'a [u16]> for super::JsString<'a> {
		fn from(units: &'a [u16]) -> Self {
			Self(units)
		}
	}
}
