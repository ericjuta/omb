/**
 * Stands in for `node:worker_threads` in upstream's thread/rpc.ts. There a blocking call waits for
 * shared memory and then takes the reply off a message port; here taking the reply blocks on the
 * answer pipe, so the wait before it never happens.
 */
export interface ReplyPort {
	/** The next reply as rpc.ts's frame; blocks. */
	take(): unknown;
}

export function receiveMessageOnPort(port: ReplyPort): { message: unknown } {
	return { message: port.take() };
}
