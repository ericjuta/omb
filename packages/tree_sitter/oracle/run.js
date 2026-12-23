// What node makes of the modules of `random_modules.py`: node run.js FILE.. . `run.c` prints the same.
const fs = require("fs");
const ARGUMENTS = [[0, 0n, 0], [1, -1n, 7], [-(2 ** 31), 2n ** 63n - 1n, -1], [123456, 2n ** 32n, 31]];

for (const path of process.argv.slice(2)) {
    const memory = new WebAssembly.Memory({ initial: 1 });
    const table = new WebAssembly.Table({ initial: 12, element: "anyfunc" });
    const g0 = new WebAssembly.Global({ value: "i32", mutable: true }, 5);
    const g1 = new WebAssembly.Global({ value: "i64", mutable: true }, 9n);
    const module = new WebAssembly.Module(fs.readFileSync(path));
    const { exports } = new WebAssembly.Instance(module, { env: { memory, table, g0, g1 } });
    let line = path.split("/").pop() + ":";
    for (let i = 0; exports["f" + i]; i++) {
        for (const args of ARGUMENTS) {
            try {
                const result = exports["f" + i](...args);
                line += " " + BigInt.asUintN(64, typeof result === "bigint" ? result : BigInt(result >>> 0)).toString(16);
            } catch {
                line += " trap";
            }
        }
    }
    let hash = 2166136261;
    for (const byte of new Uint8Array(memory.buffer)) hash = Math.imul(hash ^ byte, 16777619);
    console.log(line + " memory " + (hash >>> 0).toString(16));
}
