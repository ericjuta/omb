/** A short video, recordings and profiles for the scenarios. ffmpeg makes the first ones. */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { Entry } from "./scenarios";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-"));
function made(name: string, ...args: string[]): Entry {
	const file = path.join(dir, name);
	const ran = Bun.spawnSync(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", ...args, "-fflags", "+bitexact", "-flags", "+bitexact", "-map_metadata", "-1", "-threads", "1", file]);
	if (ran.exitCode !== 0) throw new Error(ran.stderr.toString());
	return { base64: fs.readFileSync(file).toString("base64") };
}
const clip = made("clip.mp4", "-f", "lavfi", "-i", "testsrc=duration=2:size=64x48:rate=5", "-pix_fmt", "yuv420p", "-c:v", "mpeg4");
const tone = made("tone.wav", "-f", "lavfi", "-i", "sine=frequency=440:duration=1:sample_rate=8000");
const talk = made("talk.webm", "-f", "lavfi", "-i", "sine=frequency=440:duration=2:sample_rate=48000", "-c:a", "libopus", "-b:a", "16k");
fs.rmSync(dir, { recursive: true });
export const MEDIA: Record<string, Entry> = { "clip.mp4": clip, "sub/deep.mp4": clip, "tone.wav": tone, "sub/deep.wav": tone, "talk.webm": talk };

const frame = (functionName: string, lineNumber: number, url = "file:///app/main.js") => ({ functionName, scriptId: "1", url, lineNumber, columnNumber: 2 });
const profile = {
	nodes: [
		{ id: 1, callFrame: frame("(root)", -1, ""), hitCount: 0, children: [2, 5] }, { id: 2, callFrame: frame("main", 3), hitCount: 1, children: [3, 4] },
		{ id: 3, callFrame: frame("parse", 10), hitCount: 6 }, { id: 4, callFrame: frame("", 20), hitCount: 2 }, { id: 5, callFrame: frame("(idle)", -1, ""), hitCount: 1 },
	],
	startTime: 0, endTime: 10000, samples: [2, 3, 3, 3, 3, 3, 3, 4, 4, 5], timeDeltas: [1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000],
};
const sample = `Analysis of sampling app (pid 42) every 1 millisecond
Process:         app [42]

Call graph:
    100 Thread_1   DispatchQueue_1: com.apple.main-thread  (serial)
      100 start  (in dyld) + 100  [0x1]
        100 main  (in app) + 20  [0x2]
          70 work  (in app) + 30  [0x3]
          + 70 _ZN3foo3barEv  (in app) + 8  [0x4]
          30 wait  (in libsystem) + 4  [0x5]

Total number in stack (recursive counted multiple, when >=5):

Sort by top of stack, same collapsed (when >= 5):
        _ZN3foo3barEv  (in app)        70
        wait  (in libsystem)        30

Binary Images:
`;
export const PROFILES: Record<string, Entry> = {
	"run.cpuprofile": `${JSON.stringify(profile)}\n`, "RUN.CPUPROFILE": `\ufeff${JSON.stringify(profile)}`, "bad.cpuprofile": "not a profile\n", "none.cpuprofile": "{\"nodes\":[]}\n", "app.sample.txt": sample, "bad.sample.txt": "one\ntwo\n",
};
