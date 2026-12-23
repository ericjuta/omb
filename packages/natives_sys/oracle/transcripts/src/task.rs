//! Upstream's `task`, without the profiler and the panic boundary: a future is run to its end at once.
use std::{future::Future, marker::PhantomData, sync::LazyLock};

use napi::{Env, Error, PromiseRaw, Result, Unknown};

static RUNTIME: LazyLock<tokio::runtime::Runtime> = LazyLock::new(|| tokio::runtime::Runtime::new().unwrap());

#[derive(Clone, Default)]
pub struct CancelToken;

impl CancelToken {
	pub fn new(_timeout_ms: Option<u32>, _signal: Option<Unknown>) -> Self { Self }

	pub fn heartbeat(&self) -> Result<()> { Ok(()) }
}

pub fn future<'env, T>(
	_env: &'env Env,
	_tag: &'static str,
	work: impl Future<Output = Result<T>>,
) -> Result<PromiseRaw<'env, T>> {
	RUNTIME.block_on(work).map(|value| PromiseRaw(value, PhantomData))
}

pub struct Promise<T>(pub Result<T>);

pub fn blocking<T>(_tag: &'static str, ct: CancelToken, work: impl FnOnce(CancelToken) -> Result<T>) -> Promise<T> {
	Promise(work(ct))
}

pub fn spawn_blocking<T: Send + 'static>(
	tag: &'static str,
	work: impl FnOnce() -> T + Send + 'static,
) -> impl Future<Output = Result<T>> + Send + 'static {
	let handle = tokio::task::spawn_blocking(work);
	async move { handle.await.map_err(|error| Error::from_reason(format!("native task `{tag}` panicked: {error}"))) }
}
