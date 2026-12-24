// Records what upstream makes of the report in `report_tests.blood`:
//   ../../scripts/offline bun oracle/sample_profile.ts <upstream checkout> > fixtures/sample_profile.txt
import * as path from "node:path";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const { renderSampleProfile } = await import(path.resolve(process.argv[2]!, "packages/coding-agent/src/utils/sample-profile.ts"));
const box = "_RNvNtCsfMEenOU8j5j_11slab_kernel6layout11box_measure";
const report = [
	"Analysis of sampling demo (pid 42) every 1 millisecond",
	"Process:         demo [42]",
	"Path:            /tmp/demo",
	"Physical footprint:         10M",
	"Physical footprint (peak):  12M",
	"----",
	"",
	"Call graph:",
	"    100 Thread_1: main",
	"    + 100 start  (in dyld) + 8  [0x100]",
	"    +   100 run  (in demo) + 24  [0x200]",
	`    +     70 ${box}  (in demo) + 8  [0x300]`,
	`    +     ! 30 ${box}  (in demo) + 12,16,...  [0x301,0x302,...]`,
	"    +     !   10 memcpy  (in libsystem_platform.dylib) + 4  [0x400]",
	"    +     12 alloc  (in demo) + 8  [0x500]",
	"    +     8 alloc  (in demo) + 40  [0x510]",
	"    +     10 semaphore_wait_trap  (in libsystem_kernel.dylib) + 8  [0x600]",
	"    50 Thread_2: idler",
	"    + 50 thread_start  (in libsystem_pthread.dylib) + 8  [0x700]",
	"    +   50 mach_msg2_trap  (in libsystem_kernel.dylib) + 8  [0x800]",
	"",
	"Total number in stack (recursive counted multiple, when >=5):",
	"        70       something  (in demo) + 0  [0x300]",
	"",
	"Binary Images:",
	"       0x100 -        0x200 +demo (0) <UUID> /tmp/demo",
	"",
].join("\n");
process.stdout.write(renderSampleProfile(report) ?? "");
