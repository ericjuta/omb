#ifndef OMB_SQLITE_SHIM_H
#define OMB_SQLITE_SHIM_H
// Moves SQLite's record locks onto open-file-description locks. Call before the first open.
void omb_sqlite_use_ofd_locks(void);
#endif
