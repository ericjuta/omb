//! Upstream's `task` over the shell's own cancel tokens. A promise is settled at once.
use std::{future::Future, marker::PhantomData};

use napi::{Env, Error, PromiseRaw, Result, Unknown};
use omp_shell::cancel;
pub use omp_shell::cancel::{AbortReason, AbortToken};

#[derive(Clone, Default)]
pub struct CancelToken(cancel::CancelToken);

impl From<()> for CancelToken {
	fn from((): ()) -> Self { Self::default() }
}

impl CancelToken {
	pub fn new(timeout_ms: Option<u32>, _signal: Option<Unknown>) -> Self { Self(cancel::CancelToken::new(timeout_ms)) }

	pub fn heartbeat(&self) -> Result<()> { self.0.heartbeat().map_err(|error| Error::from_reason(error.to_string())) }

	pub async fn wait(&self) -> AbortReason { self.0.wait().await }

	pub fn emplace_abort_token(&mut self) -> AbortToken { self.0.emplace_abort_token() }
}

pub struct Promise<T>(pub Result<T>);

pub fn blocking<T>(_tag: &'static str, ct: impl Into<CancelToken>, work: impl FnOnce(CancelToken) -> Result<T>) -> Promise<T> {
	Promise(work(ct.into()))
}

pub fn future<'env, T>(_env: &'env Env, _tag: &'static str, work: impl Future<Output = Result<T>>) -> Result<PromiseRaw<'env, T>> {
	tokio::runtime::Runtime::new().unwrap().block_on(work).map(|value| PromiseRaw(value, PhantomData))
}
