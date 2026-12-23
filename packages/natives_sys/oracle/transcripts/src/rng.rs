pub struct Rng(u64);

impl Rng {
	pub fn new(seed: u64) -> Self { Self(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1) }

	pub fn below(&mut self, n: usize) -> usize {
		self.0 ^= self.0 << 13;
		self.0 ^= self.0 >> 7;
		self.0 ^= self.0 << 17;
		((self.0 >> 8) % n as u64) as usize
	}

	/// True once in `n` times.
	pub fn once_in(&mut self, n: usize) -> bool { self.below(n) == 0 }

	pub fn pick<T: Copy>(&mut self, from: &[T]) -> T { from[self.below(from.len())] }
}
