/** Stops a script that could reach another machine. Import it before anything of upstream's, and copy it along. */
if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);
export {};
