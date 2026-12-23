//! The two modules of upstream's shell that the callback uses, without the shell.
#[path = "../../../upstream/crates/shell/src/cancel.rs"]
pub mod cancel;

/// Stands for the process tree, which is asked only when a program of the desktop runs out of time. The oracle's
/// stand-ins do not.
pub mod proctree {
	pub struct Process;

	impl Process {
		pub fn from_pid(_pid: i32) -> Option<Self> { None }

		pub fn kill_tree(&self, _signal: Option<i32>) -> u32 { 0 }
	}
}
