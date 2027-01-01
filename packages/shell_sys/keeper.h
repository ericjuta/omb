// The keeper of tracked trees (`keeper_shim.c`), for `seccomp_shim.c`.
#ifndef OMB_SHELL_SYS_KEEPER_H
#define OMB_SHELL_SYS_KEEPER_H

#include "shim.h"

struct seccomp_notif;

// Starts the keeper at the first call. 0, or `-errno` when there is none.
int omb_keeper_start(void);
// Whether a filter was refused, or the keeper is gone: then nothing is tracked any more.
int omb_keeper_refuses(void);
void omb_keeper_refuse(void);
// A place for the listener of one program, or -1. The child calls it before it installs the filter.
int omb_keeper_take_slot(void);
// The child gives the place back: its filter was refused.
void omb_keeper_drop_slot(int slot);
// Sends the listener to the keeper; 0 when it could not.
int omb_keeper_give(int slot, int listener);
// Whether the keeper answers the calls of this place now.
int omb_keeper_took(int slot);
// Where the call is that the spawner works on.
struct seccomp_notif *omb_keeper_call(int slot);
// The spawner has answered it.
void omb_keeper_served(int slot);
// The spawner leaves the place: from now on the keeper lets every call pass. Whether it did before.
int omb_keeper_leave(int slot);

// A copy of `fd` above the numbers that programs get their descriptors at; closes `fd`.
int omb_keeper_lift(int fd);
int omb_keeper_send_fd(int sock, int fd, int32_t slot, int flags);

#endif
