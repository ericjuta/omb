# Parity of omb_ca_journal

Port of `commit/selective/journal.ts` in `packages/coding-agent`.

## Differs

| What | omp | omb |
|---|---|---|
| When a line is written | soon after the tool | before the tool goes on |
| After a line that was written only in part (a full disk, a killed process) | the next line is appended to the rest of it, and a reader loses both; it can then join later lines to the wrong content | the next line begins with a line feed, so a reader, omp's too, only skips the broken one |
| A content that is there already | written again by each process | left alone when it is whole, so that a full disk cannot cut it |
| Bytes of a stored content | gzip of Bun | gzip of Blood; the content and its name are the same |
| Reading a stored content that is damaged | the draft of a commit fails | the writes up to it are lost, as when the content is gone |

Ahead of the pin, from 19.9.1: the replay starts at the last write that left what HEAD has, so what was stored before it may be gone.

## Who can read it

On purpose not as in omp. The journal holds whole contents, also of a file that is 0600 itself, such as `.env`. omp lets the umask decide, so with 022 everyone may read them unless a directory above is private, and with `--session-dir` none has to be. omb creates `changes.jsonl` and the contents with 0600 and `blobs/` with 0700. What is there already keeps its mode. omp reads and continues such a journal when the same user runs it.

The session file, which has the texts of calls and results, follows omp and the umask.

## Missing

- What the commands of `bash` write. omp sees it because its own shell runs them; omb still runs the system's shell. To follow that one from outside, the kernel would have to report its file calls (seccomp), and for that a process must give up new rights (`no_new_privs`), with which `sudo` no longer works. It comes with the embedded shell, which starts each program itself (`omb_shell_sys` `tracking`).
- What programs started by a cell of `eval`, and isolated agents of `task`, write. What a cell does itself is there: `omb_ca_eval`.

## Tests

`journal_tests.blood` compares the lines of 424 steps, those of upstream's test among them, with `fixtures/journal.json`. `fixtures/reading.json` has 70 small journals, most of them damaged, and what upstream puts together from them. The steps of `commit-selective-journal.test.ts` about files are in the first fixture; its two tests of 19.9.1, about HEAD and about CRLF, are a test of their own. `replies.py` of `omb_ca_ttsr` compares the lines of whole sessions. A disk that is full in the middle of a line or a content is a layer of the test.
