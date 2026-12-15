// SPDX-License-Identifier: GPL-3.0-or-later
// Single-threaded platform for the bundled disc archive and HSD simulation.
#include <dolphin/os.h>
#include <dolphin/arq.h>
#include "pc/pc.h"
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#include <string.h>

uintptr_t OSBaseAddress;
void *MEM1Start, *MEM1End;
static u8 *aram;
extern void AuroraInitArena(void);
extern void browser_disc_deliver(void);
extern void pc_os_run_alarms(void);
extern void pc_audio_pump(void) __attribute__((weak));

void OSInit(void) {
    if (MEM1Start)
        return;
    // PC_IS_ARAM_ADDR reserves all 32-bit addresses below 0x08000000 for
    // offsets. Allocate both buffers together, with ARAM before MEM1.
    size_t bytes = (size_t)PC_MEM1_SIZE + PC_ARAM_SIZE;
    u8 *block = aligned_alloc(65536, bytes);
    if (!block) {
        fprintf(stderr, "OSInit: cannot reserve %zu bytes\n", bytes);
        abort();
    }
    memset(block, 0, bytes);
    aram = block;
    MEM1Start = block + PC_ARAM_SIZE;
    MEM1End = block + bytes;
    OSBaseAddress = (uintptr_t)MEM1Start;
    ((OSBootInfo *)MEM1Start)->memorySize = PC_MEM1_SIZE;
    __OSBusClock = OS_BUS_CLOCK;
    __OSCoreClock = OS_CORE_CLOCK;
    AuroraInitArena();
}

u32 OSGetPhysicalMemSize(void) { return PC_MEM1_SIZE; }
void OSFatal(GXColor fg, GXColor bg, const char *msg) {
    fprintf(stderr, "OSFatal: %s\n", msg);
    abort();
}

// Deterministic virtual clock. One game frame has exactly 675000 timer ticks.
// During boot, advance only the duration needed by the pad-alarm wait loop.
static OSTime now;
OSTime OSGetTime(void) { return now; }
OSTick OSGetTick(void) { return (OSTick)now; }
OSTime OSGetSystemTime(void) { return now; }
OSTime OSGetNativeTime(void) { return now; }
OSTime __OSGetSystemTime(void) { return now; }
void web_os_tick(void) {
    now += OS_TIMER_CLOCK / 60;
    pc_os_run_alarms();
}
void web_os_wait(OSTime ticks) {
    if (ticks > 0)
        now += ticks > OSMillisecondsToTicks(1) ? OSMillisecondsToTicks(1) : ticks;
    pc_os_run_alarms();
    if (pc_audio_pump)
        pc_audio_pump();
}
void OSTicksToCalendarTime(OSTime ticks, OSCalendarTime *td) {
    time_t seconds = ticks / OS_TIMER_CLOCK + 946684800;
    int us = OSTicksToMicroseconds(ticks % OS_TIMER_CLOCK);
    struct tm c;
    gmtime_r(&seconds, &c);
    *td = (OSCalendarTime){c.tm_sec,         c.tm_min,  c.tm_hour, c.tm_mday, c.tm_mon,
                           c.tm_year + 1900, c.tm_wday, c.tm_yday, us / 1000, us % 1000};
}
OSTime OSCalendarTimeToTicks(OSCalendarTime *td) {
    struct tm c = {.tm_sec = td->sec,
                   .tm_min = td->min,
                   .tm_hour = td->hour,
                   .tm_mday = td->mday,
                   .tm_mon = td->mon,
                   .tm_year = td->year - 1900};
    return ((OSTime)timegm(&c) - 946684800) * OS_TIMER_CLOCK + OSMillisecondsToTicks(td->msec) +
           OSMicrosecondsToTicks(td->usec);
}

enum { AR_BASE = 0x4000 };
static u32 *lengths, capacity, index_used, next_offset;
static BOOL initialized;
u8 *aurora_aram_base(void) { return aram; }
void *ARGetStorageAddress(void) { return aram; }
BOOL ARCheckInit(void) { return initialized; }
u32 ARGetBaseAddress(void) { return AR_BASE; }
u32 ARGetSize(void) { return PC_ARAM_SIZE; }
u32 ARGetInternalSize(void) { return PC_ARAM_SIZE; }
u32 ARInit(u32 *stack, u32 count) {
    OSInit();
    if (!initialized) {
        lengths = stack;
        capacity = count;
        index_used = 0;
        next_offset = AR_BASE;
        initialized = 1;
    }
    return AR_BASE;
}
u32 ARAlloc(u32 size) {
    if (size > PC_ARAM_SIZE - next_offset || index_used >= capacity) {
        fprintf(stderr, "ARAlloc overflow: %u + %u, entries %u/%u\n", next_offset, size, index_used,
                capacity);
        abort();
    }
    lengths[index_used++] = size;
    u32 offset = next_offset;
    next_offset += size;
    return offset;
}
u32 ARFree(u32 *length) {
    if (!index_used)
        return 0;
    u32 size = lengths[--index_used];
    next_offset -= size;
    if (length)
        *length = size;
    return next_offset;
}
void ARReset(void) { initialized = 0; }
void ARStartDMA(u32 type, u32 main_addr, u32 ar_addr, u32 len) {
    if (len == 0)
        return;
    if (!aram || !main_addr || ar_addr >= PC_ARAM_SIZE || len > PC_ARAM_SIZE - ar_addr ||
        main_addr > __builtin_wasm_memory_size(0) * 65536u ||
        len > __builtin_wasm_memory_size(0) * 65536u - main_addr) {
        fprintf(stderr, "Invalid AR transfer: type=%u main=%x aram=%x length=%x\n", type, main_addr,
                ar_addr, len);
        abort();
    }
    if (type == ARAM_DIR_MRAM_TO_ARAM)
        memcpy(aram + ar_addr, (void *)main_addr, len);
    else
        memcpy((void *)main_addr, aram + ar_addr, len);
}
u32 ARGetDMAStatus(void) { return 0; }

// Match Aurora's deferred-copy semantics. Jobs submitted by callbacks must
// wait for the next drain. Preserve all parameters even if a caller reuses
// a request object before a callback is delivered.
typedef struct Job {
    ARQRequest *request;
    ARQRequest params;
    struct Job *next;
} Job;
static Job *first, *last;
static int pending, delivering;
int aurora_arq_inflight(void) { return pending; }
void ARQInit(void) {}
BOOL ARQCheckInit(void) { return initialized; }
void ARQPostRequest(ARQRequest *req, uintptr_t owner, u32 type, u32 priority, uintptr_t source,
                    uintptr_t dest, u32 size, ARQCallback callback) {
    *req = (ARQRequest){NULL, owner, type, priority, source, dest, size, callback};
    Job *j = malloc(sizeof *j);
    if (!j)
        abort();
    *j = (Job){req, *req, NULL};
    if (last)
        last->next = j;
    else
        first = j;
    last = j;
    pending++;
}
void browser_arq_deliver(void) {
    if (delivering)
        return;
    delivering = 1;
    int count = pending;
    while (first && count--) {
        Job *j = first;
        first = j->next;
        if (!first)
            last = NULL;
        pending--;
        ARQRequest p = j->params;
        ARQRequest *req = j->request;
        free(j);
        if (p.type == ARAM_DIR_MRAM_TO_ARAM)
            ARStartDMA(p.type, p.source, p.dest, p.length);
        else
            ARStartDMA(p.type, p.dest, p.source, p.length);
        if (p.callback)
            p.callback(req);
    }
    delivering = 0;
}
void ARQReset(void) {
    while (first) {
        Job *j = first;
        first = j->next;
        free(j);
    }
    pending = 0;
    last = NULL;
}
