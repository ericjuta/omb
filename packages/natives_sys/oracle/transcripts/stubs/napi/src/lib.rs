//! The few names of `napi` that the scans mention. A promise is its value.
use std::{fmt, marker::PhantomData};

pub struct Env;

#[derive(Debug)]
pub struct Error(pub String);

impl Error {
	pub fn from_reason(reason: impl ToString) -> Self { Self(reason.to_string()) }
}

impl fmt::Display for Error {
	fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result { f.write_str(&self.0) }
}

pub type Result<T> = std::result::Result<T, Error>;

pub struct PromiseRaw<'env, T>(pub T, pub PhantomData<&'env ()>);

/// An abort signal, which no case has.
pub struct Unknown<'env>(pub PhantomData<&'env ()>);

pub mod bindgen_prelude {
	pub use super::{Env, Error, PromiseRaw, Result, Unknown};
}
