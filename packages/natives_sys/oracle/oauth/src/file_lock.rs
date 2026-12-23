//! The lock of `file_lock/mod.rs`, whose JavaScript interface is left out.
use std::{io, path::Path};

#[path = "../upstream/crates/natives/src/file_lock/legacy_abstract.rs"]
mod legacy_abstract;
#[path = "../upstream/crates/natives/src/file_lock/unix.rs"]
mod unix;

fn memory_lock_name(path: &str) -> String {
	let high = xxhash_rust::xxh64::xxh64(path.as_bytes(), 0x4f4d_502d_4c4f_434b);
	let low = xxhash_rust::xxh64::xxh64(path.as_bytes(), 0x5049_2d46_494c_454c);
	format!("omp-file-lock-{high:016x}{low:016x}")
}

pub struct FileLock(Option<unix::PlatformFileLock>);

impl FileLock {
	pub fn try_acquire_path(path: &Path) -> io::Result<Self> {
		let path = path.to_str().unwrap();
		let inner = unix::try_acquire(path)?;
		Ok(Self(if inner.is_some() && legacy_abstract::is_bound(path)? { None } else { inner }))
	}

	pub const fn is_acquired(&self) -> bool { self.0.is_some() }

	pub fn release_native(&mut self) -> io::Result<()> { self.0.take().map_or(Ok(()), |mut lock| lock.release()) }
}

impl Drop for FileLock {
	fn drop(&mut self) { let _ = self.release_native(); }
}
