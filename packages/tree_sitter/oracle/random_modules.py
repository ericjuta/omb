"""Writes random valid WebAssembly modules: random_modules.py FIRST_SEED COUNT DIRECTORY.

Each imports a memory, a table and two globals, and exports functions `f0`, `f1`, .. of
(i32, i64, i32), which `run.js` calls in node and `run.c` through `../wasm/wasm.c`.
"""
import random
import sys

I32, I64, NONE = 0x7F, 0x7E, 0x40
EDGES = {I32: [0, 1, -1, 2, 31, 32, 33, -(2**31), 2**31 - 1, 255, 128, 65535, 32768, 7, -7]}
EDGES[I64] = EDGES[I32] + [-(2**63), 2**63 - 1, 2**32, 2**32 - 1, 63, 64, 65, 2**31]
COMPARE64 = range(0x51, 0x5B)
BINARY = {I32: [*range(0x46, 0x50), *range(0x6A, 0x79)], I64: range(0x7C, 0x8B)}
# Operation and the type it takes, by the type it gives.
UNARY = {
    I32: [(0x45, I32), (0x67, I32), (0x68, I32), (0x69, I32), (0xC0, I32), (0xC1, I32), (0x50, I64), (0xA7, I64)],
    I64: [(0x79, I64), (0x7A, I64), (0x7B, I64), (0xC2, I64), (0xC3, I64), (0xC4, I64), (0xAC, I32), (0xAD, I32)],
}
# Operation and the largest alignment.
LOADS = {
    I32: [(0x28, 2), (0x2C, 0), (0x2D, 0), (0x2E, 1), (0x2F, 1)],
    I64: [(0x29, 3), (0x30, 0), (0x31, 0), (0x32, 1), (0x33, 1), (0x34, 2), (0x35, 2)],
}
STORES = {I32: [(0x36, 2), (0x3A, 0), (0x3B, 1)], I64: [(0x37, 3), (0x3C, 0), (0x3D, 1), (0x3E, 2)]}


def unsigned(n):
    out = b""
    while n > 127:
        out += bytes([n & 127 | 128])
        n >>= 7
    return out + bytes([n])


def signed(n):
    out = b""
    while not -64 <= n < 64:
        out += bytes([n & 127 | 128])
        n >>= 7
    return out + bytes([n & 127])


def vector(items):
    return unsigned(len(items)) + b"".join(items)


def section(number, content):
    return bytes([number]) + unsigned(len(content)) + content


class Function:
    """The code of one function. `labels` are the types that the blocks around a place give."""

    def __init__(self, rand, before):
        self.rand, self.before = rand, before
        self.result = rand.choice([I32, I64])
        self.locals = [I32, I64, I32] + [rand.choice([I32, I64]) for _ in range(rand.randint(1, 5))]
        self.counters = set()  # of loops, which only their loops change
        self.budget = rand.randint(20, 220)
        self.body = self.statements(5, [self.result]) + self.value(self.result, 5, [self.result]) + b"\x0b"

    def code(self):
        code = vector([b"\x01" + bytes([t]) for t in self.locals[3:]]) + self.body
        return unsigned(len(code)) + code

    def local(self, type, writes):
        found = [i for i, t in enumerate(self.locals) if t == type and not (writes and i in self.counters)]
        return unsigned(self.rand.choice(found)) if found else None

    def constant(self, type):
        n = self.rand.choice(EDGES[type]) if self.rand.random() < 0.7 else self.rand.randint(-(2**31), 2**31 - 1)
        return bytes([0x41 if type == I32 else 0x42]) + signed(n)

    def address(self, depth, labels):
        code = self.value(I32, depth, labels)
        return code if self.rand.random() < 0.1 else code + b"\x41" + signed(1023) + b"\x71"

    def value(self, type, depth, labels):
        rand = self.rand
        self.budget -= 1
        if depth <= 0 or self.budget < 0:
            local = self.local(type, False)
            return b"\x20" + local if local and rand.random() < 0.6 else self.constant(type)

        def inner(t):
            return self.value(t, depth - 1, labels)

        kind = rand.random()
        if kind < 0.34:
            if type == I32 and rand.random() < 0.3:
                return inner(I64) + inner(I64) + bytes([rand.choice(COMPARE64)])
            return inner(type) + inner(type) + bytes([rand.choice(BINARY[type])])
        if kind < 0.48:
            op, takes = rand.choice(UNARY[type])
            return inner(takes) + bytes([op])
        if kind < 0.58:
            local = self.local(type, True)
            return inner(type) + b"\x22" + local if local else self.constant(type)
        if kind < 0.66:
            return inner(type) + inner(type) + inner(I32) + b"\x1b"
        if kind < 0.76:
            op, align = rand.choice(LOADS[type])
            offset = rand.choice([0, 1, 5, 64])
            return self.address(depth - 1, labels) + bytes([op]) + unsigned(rand.randint(0, align)) + unsigned(offset)
        if kind < 0.84:
            return b"\x02" + bytes([type]) + self.block(type, depth, labels) + b"\x0b"
        if kind < 0.92:
            parts = [self.block(type, depth - 1, labels) for _ in range(2)]
            return inner(I32) + b"\x04" + bytes([type]) + parts[0] + b"\x05" + parts[1] + b"\x0b"
        if kind < 0.96 and self.before:
            which = rand.randrange(len(self.before))
            code = inner(I32) + inner(I64) + inner(I32)
            if rand.random() < 0.5:
                code += b"\x10" + unsigned(which)
            else:
                # Some entries of the table are empty or of the other type.
                at = which if rand.random() < 0.75 else rand.randrange(12)
                code += b"\x41" + signed(at) + b"\x11" + unsigned(self.before[which].result == I32) + b"\x00"
            if self.before[which].result == type:
                return code
            return code + (b"\xa7" if type == I32 else b"\xad")
        return b"\x23" + unsigned(type == I64)

    def block(self, type, depth, labels):
        labels = labels + [type]
        return self.statements(depth - 1, labels) + (b"" if type == NONE else self.value(type, depth - 1, labels))

    def statements(self, depth, labels):
        return b"".join(self.statement(depth, labels) for _ in range(self.rand.randint(0, 3) if depth > 0 else 0))

    def jump(self, depth, labels):
        """A place to jump to from inside one more block, and the code for what it takes."""
        up = self.rand.randrange(len(labels))
        takes = labels[-1 - up]
        return up, takes, b"" if takes == NONE else self.value(takes, depth, labels + [NONE])

    def statement(self, depth, labels):
        rand = self.rand
        self.budget -= 1
        kind = rand.random()
        type = rand.choice([I32, I64])
        if kind < 0.3:
            local = self.local(type, True)
            return self.value(type, depth, labels) + (b"\x21" + local if local else b"\x1a")
        if kind < 0.42:
            op, align = rand.choice(STORES[type])
            place = bytes([op]) + unsigned(rand.randint(0, align)) + unsigned(rand.choice([0, 3, 9]))
            return self.address(depth, labels) + self.value(type, depth, labels) + place
        if kind < 0.5:
            return self.value(type, depth, labels) + b"\x1a"
        if kind < 0.6:
            return b"\x02\x40" + self.block(NONE, depth, labels) + b"\x0b"
        if kind < 0.68:
            code = self.value(I32, depth, labels) + b"\x04\x40" + self.block(NONE, depth, labels)
            return code + (b"\x05" + self.block(NONE, depth, labels) if rand.random() < 0.5 else b"") + b"\x0b"
        if kind < 0.78:
            up = rand.randrange(len(labels))
            takes = labels[-1 - up]
            if takes == NONE:
                return self.value(I32, depth, labels) + b"\x0d" + unsigned(up)
            code = self.value(takes, depth - 1, labels) + self.value(I32, depth - 1, labels)
            return code + b"\x0d" + unsigned(up) + b"\x1a"
        if kind < 0.88:
            up, takes, code = self.jump(depth - 1, labels)
            way = rand.random()
            if way < 0.4:
                code += b"\x0c" + unsigned(up + 1)
            elif way < 0.5:
                code = self.value(self.result, depth - 1, labels + [NONE]) + b"\x0f"
            else:
                same = [i for i in range(len(labels)) if labels[-1 - i] == takes]
                targets = [unsigned(rand.choice(same) + 1) for _ in range(rand.randint(0, 4))]
                code += self.value(I32, depth - 1, labels + [NONE])
                code += (b"\x41\x07\x71" if rand.random() < 0.7 else b"") + b"\x0e" + vector(targets) + unsigned(up + 1)
            # What follows is never reached.
            code += self.statements(depth - 2, labels + [NONE]) if rand.random() < 0.2 else b""
            return self.value(I32, depth - 1, labels) + b"\x04\x40" + code + b"\x0b"
        if kind < 0.93:
            counter = len(self.locals)
            self.locals.append(I32)
            self.counters.add(counter)
            at = unsigned(counter)
            start = b"\x41" + signed(rand.randint(1, 5)) + b"\x21" + at
            # Jumps in the body leave for a block of its own, so that every turn counts down.
            body = b"\x02\x40" + self.statements(depth - 2, [NONE]) + b"\x0b"
            return start + b"\x03\x40" + body + b"\x20" + at + b"\x41\x01\x6b\x22" + at + b"\x0d\x00\x0b"
        if kind < 0.96:
            return self.value(type, depth, labels) + b"\x24" + unsigned(type == I64)
        if kind < 0.98:
            code = self.address(depth - 1, labels) + self.address(depth - 1, labels)
            return code + b"\x41" + signed(rand.randint(0, 40)) + rand.choice([b"\xfc\x0a\x00\x00", b"\xfc\x0b\x00"])
        return b"\x3f\x00\x1a"


def module(seed):
    rand = random.Random(seed)
    functions = []
    for _ in range(rand.randint(1, 8)):
        functions.append(Function(rand, list(functions)))
    count = range(len(functions))
    types = [b"\x60\x03\x7f\x7e\x7f\x01\x7e", b"\x60\x03\x7f\x7e\x7f\x01\x7f"]
    imports = [b"\x06memory\x02\x00\x01", b"\x05table\x01\x70\x00\x0c", b"\x02g0\x03\x7f\x01", b"\x02g1\x03\x7e\x01"]
    data = bytes(rand.randrange(256) for _ in range(1200))
    return b"".join([
        b"\0asm\1\0\0\0",
        section(1, vector(types)),
        section(2, vector([b"\x03env" + i for i in imports])),
        section(3, vector([unsigned(f.result == I32) for f in functions])),
        section(7, vector([b"\x02f%d\x00" % i + unsigned(i) for i in count])),
        section(9, vector([b"\x00\x41\x00\x0b" + vector([unsigned(i) for i in count])])),
        section(10, vector([f.code() for f in functions])),
        section(11, vector([b"\x00\x41\x00\x0b" + unsigned(len(data)) + data])),
    ])


first, amount, directory = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3]
for seed in range(first, first + amount):
    with open(f"{directory}/{seed}.wasm", "wb") as out:
        out.write(module(seed))
