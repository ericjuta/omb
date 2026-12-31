# Parity of omb_builtins_tools

omp has none of these utilities; its shell runs the programs on `PATH`. The reference is what the installed programs did on 2026-12-31: `free` of procps-ng 4.0.4, `shuf` and `split` of GNU coreutils 9.4, `xxd` 2023-10-25. Their source was not read.

## Left to the programs on `PATH`

- `split --filter`, which starts a command for each piece.
- `shuf --random-source`, whose result depends on how GNU reads the bytes, and a list of more than 50 million numbers (`shuf -i 1-60000000`), whose memory should not be the shell's.
- Every option that is not in the help here, one cut short that fits several, and for `xxd` any words it answers with its usage.
- `free` on a system without `/proc/meminfo`.

## Differences

- **`xxd` refuses to write to the file it reads**, also through a link, with status 3. The program empties the file first, and its text is gone.
- **`xxd -R always` shows no colors.** The option and its values are read.
- `xxd -h` shows its help on standard output with status 0. The program writes to standard error, with status 1.
- **`split --hex-suffixes=FROM` counts on in order.** After a start with a letter, GNU 9.4 goes from `x3a` to `x3e` and `x40`, or to names like `x5:`.
- Quotes in messages are `'`, whatever the locale says.

## Tests

The tests join the pieces of `split` in every mode and compare them with the input, turn dumps back, patch a file, count how often each line gets to each place in `shuf`, and give `free` a fixed `/proc/meminfo` whose table the program made. The refusals to overwrite an input go through links too.

By hand, the installed programs and a dispatcher of these utilities ran the same command lines: 540 written ones, and random ones with random input, 2300 for `xxd`, 4000 for `xxd -r`, 4000 for `split` and 2400 for `free` with made-up memory. Status, both outputs and the files left behind were compared. The differences found are the ones above.
