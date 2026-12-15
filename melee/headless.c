/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Super Melee 64 fighter bridge for a synchronous Wasm host. Adapted from
 * melee_embedded.c and melee_items.inc. No desktop rendering context,
 * separate executable, files on the server or shared memory are needed. */
#include <stdarg.h>
#include <pc/world/m3d.h>
#include <pc/m3d_lab.h>
#include <pc/m3d_room.h>
#include <melee/ft/types.h>
#include <melee/ft/ftlib.h>
#include <melee/ft/ftcommon.h>
#include <melee/ft/kinds/ftCommon/ftCo_Fall.h>
#include <melee/gm/types.h>
#include <melee/gr/ground.h>
#include <melee/gr/types.h>
#include <melee/if/ifstatus.h>
#include <melee/pl/player.h>
#include <melee/mp/mpcoll.h>
#include <sysdolphin/baselib/gobj.h>
#include <sysdolphin/baselib/controller.h>
#include <sysdolphin/baselib/jobj.h>
#include <dolphin/vi.h>
#include <dolphin/pad.h>
#include <aurora/dvd.h>
#include <setjmp.h>
#include <math.h>
#include <stdlib.h>
#include <stdio.h>
#include <unistd.h>
#include "smb/bridge_protocol.h"
extern int smb_native_remote_controlled(Fighter *);
#include <string.h>

extern void web_os_tick(void);
extern void web_battle_run(void (*)(void));
extern int melee_main(void);
static jmp_buf entry;
static void (*on_frame)(void);
static int who, outfit, ticks;
static float buffer[256];
static HSD_PadStatus pad;
static float cam;
static int last;

GXRenderModeObj GXNtsc480IntDf = {
    0,
    640,
    480,
    480,
    40,
    0,
    640,
    480,
    1,
    0,
    0,
    {6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6},
    {8, 8, 10, 12, 10, 8, 8}};
static VIRetraceCallback pre, post;
static GXDrawDoneCallback done;
static unsigned retraces;
static void *fb;
void VISetNextFrameBuffer(void *p) { fb = p; }
void *VIGetCurrentFrameBuffer(void) { return fb; }
void *VIGetNextFrameBuffer(void) { return fb; }
VIRetraceCallback VISetPreRetraceCallback(VIRetraceCallback cb) {
    VIRetraceCallback old = pre;
    pre = cb;
    return old;
}
VIRetraceCallback VISetPostRetraceCallback(VIRetraceCallback cb) {
    VIRetraceCallback old = post;
    post = cb;
    return old;
}
GXFifoObj *GXInit(void *base, u32 size) {
    static GXFifoObj fifo;
    return &fifo;
}
GXDrawDoneCallback GXSetDrawDoneCallback(GXDrawDoneCallback cb) {
    GXDrawDoneCallback old = done;
    done = cb;
    return old;
}
void GXSetDrawDone(void) {
    if (done)
        done();
}
void GXDrawDone(void) { GXSetDrawDone(); }
u32 VIGetRetraceCount(void) { return retraces; }
void VIWaitForRetrace(void) {
    ++retraces;
    if (pre)
        pre(retraces);
    web_os_tick();
    if (post)
        post(retraces);
}
u16 VIPadFrameBufferWidth(u16 w) { return (w + 15) & ~15; }
BOOL PADInit(void) { return 1; }
u32 PADRead(PADStatus *p) {
    memset(p, 0, sizeof(*p) * 4);
    return 0;
}
void pc_audio_pump(void) {}
void pc_log_line(const char *fmt, ...) {
    va_list v;
    va_start(v, fmt);
    vfprintf(stderr, fmt, v);
    va_end(v);
    fputc(10, stderr);
}
static int world_count, world_ready, campaign_mode;
static Vec3 campaign_origin, campaign_offset;
static float campaign_net_percent[32];
static void worldRemove(int slot);
static int campaignReserved(int slot);
static int campaignArticle(Item *it, unsigned index, unsigned serial);
static void campaignBefore(Vec3 start, int warp);
static void campaignAfter(void);
static float world_data[32][32];
#include "world-pads.inc.c"
int m3d_lab_count(void) { return world_count ? world_count : 1; }
// Spawn on the castle entrance plane for the pre-roll. Initialize the
// native spawn lanes before placing the team so the companion's delayed
// movement history is recorded in the same direction as the leader.
float browser_floor_y = 26;
int m3d_lab_spawn(int slot, void *p) {
    m3d_SpawnPoint(slot, p);
    *(Vec3 *)p = (Vec3){-132.8f, browser_floor_y + 10, 511.4f};
    if (world_count && !campaign_mode)
        *(Vec3 *)p = (Vec3){(slot % 8 - 3.5f) * 60, 10, (slot / 8 - 1.5f) * 60};
    return 1;
}
float m3d_RoomInputYaw(int slot, float fallback) {
    return world_count && !(campaign_mode && !slot) ? worldPadYaw(slot) : cam;
}
void m3d_lab_setup(StartMeleeData *s) {
    for (int i = 0; i < GM_MAX_PLAYERS; i++)
        s->players[i].slot_type = Gm_PKind_NA;
    if (world_count && !campaign_mode) {
        for (int i = 0; i < world_count; ++i) {
            PlayerInitData *p = &s->players[i];
            // No CPU actions or articles before placement on the map.
            // worldPreparePads installs CPU ownership on the first live tick.
            p->slot_type = Gm_PKind_Human;
            p->slot = 0;
            p->ckind = (int)world_data[i][1];
            p->cpu_level = 9;
            p->cpu_kind = 4;
            p->color = p->sub_color = p->rumble_enabled = 0;
        }
        s->rules.x2_6 = 0;
        return;
    }
    s->players[0].slot_type = Gm_PKind_Human;
    s->players[0].slot = 0;
    s->players[0].ckind = who;
    s->players[0].color = outfit;
    // Damage digit shake shares the fighter RNG. Keep the native status
    // callbacks running even though the browser draws the percentages.
    s->rules.x2_6 = !campaign_mode;
    fprintf(stderr, "Battle setup %d costume %d stage %d\n", who, outfit, s->rules.stkind);
}
void m3d_lab_tick(void) { ticks++; }
void m3d_lab_pad(void) {
    if (world_count) worldApplyPads();
    if (!world_count || campaign_mode) HSD_PadGameStatus[0] = pad;
}
// The original match loop keeps a global scene and an on-frame callback.
// Keep both and unwind the one-time startup stack. Each host tick invokes
// the same scene function and the complete GObj scheduler.
void web_battle_enter(void (*f)(void)) {
    on_frame = f;
    longjmp(entry, 1);
}
static void advance(void) {
    VIWaitForRetrace();
    web_battle_run(on_frame);
}
int battleInit(int character, int costume) {
    if (on_frame || character < 0 || (character > 25 && (character < 34 || character > 40)) ||
        costume < 0 || costume > 5)
        return 0;
    who = character;
    outfit = costume;
    if (who >= 34 || access("/aka/MxDt.dat", F_OK) == 0) {
        setenv("MELEE3D_NATIVE_AKANEIA", "1", 1);
        setenv("MELEE3D_AKANEIA_FILES", "/aka", 1);
    }
    setenv("MELEE_BOOT_SCENE", "vs", 1);
    setenv("MELEE_SEED", "1", 1);
    setenv("MELEE3D_NATIVE_3D", "1", 1);
    setenv("MELEE3D_NATIVE_CAMERA", "combat", 1);
    setenv("MELEE3D_NATIVE_INPUTS", "spatial", 1);
    setenv("MELEE3D_NATIVE_MOVE_SPEED", "1.25", 1);
    extern void pc_platform_init(void);
    OSInit();
    pc_platform_init();
    if (!aurora_dvd_open("disc"))
        return 0;
    fprintf(stderr, "Booting fighter %d\n", who);
    if (!setjmp(entry)) {
        melee_main();
        return 0;
    }
    fprintf(stderr, "Scene initialized\n");
    // The desktop hand-off occurs after the 180th tick.
    const int warmup = 180;
    for (int i = 0; i < 360 && ticks < warmup; i++)
        advance();
    browser_floor_y = 0;
    // Keep mobile articles alive beyond the recentering window. The 1024
    // units cover two consecutive offsets plus the imported stage margin.
    stage_info.blast_zone.left = -1024 - 400;
    stage_info.blast_zone.right = 1024 + 400;
    return ticks >= warmup && Player_GetEntity(0) && m3d_StageIs3D();
}
float *battleBuffer(void) { return buffer; }
#include <melee/it/types.h>
#include <melee/it/item.h>

extern Item *browser_item(unsigned, unsigned *, float *, float *);
static int source[2], previousMotion[2], previousMask[2];
static unsigned next;

// The network checks the defender's hurt volumes before the catcher gets a
// reply. Preserve the final common grab frame through the first four course
// ticks of idle, so a slightly late confirmation can still enter CatchPull.
typedef struct {
    unsigned spawn, serial, motion;
    int at;
    float frame;
    HSD_GObjEvent grab;
    void (*grabbed)(HSD_GObj *, HSD_GObj *);
} RecentCatch;
static RecentCatch recentCatch[2];

static void recordCatch(Fighter *f, int n) {
    RecentCatch *c = &recentCatch[n];
    if (f->motion_id == ftCo_MS_Wait && f->ground_or_air == GA_Ground)
        return;
    if ((f->motion_id != ftCo_MS_Catch && f->motion_id != ftCo_MS_CatchDash) ||
        !f->x221E_b6 || !f->grab_cb || !f->grabbed_cb ||
        f->kind == Ft_Kind_Link || f->kind == Ft_Kind_CLink || f->kind == Ft_Kind_Samus) {
        // Never resume another move or a tether after its item has gone.
        c->serial = 0;
        return;
    }
    for (int i = 0; i < 4; ++i)
        if (f->x914[i].state && f->x914[i].element == HitElement_Catch)
            *c = (RecentCatch){f->x8_spawnNum, source[n], f->motion_id, ticks,
                               f->cur_anim_frame, f->grab_cb, f->grabbed_cb};
    if (c->serial && c->serial == source[n]) {
        c->at = ticks;
        c->frame = f->cur_anim_frame;
    }
}

static void hit(float *a, Vec3 p, HitCapsule *h, unsigned serial, int flags, float scale, int slot,
                int owner) {
    if (!h->state || a[29] >= 8)
        return;
    float *t = a + 32 + 20 * (int)a[29]++;
    t[0] = serial;
    t[1] = flags | (h->element == HitElement_Catch ? 16 : 0);
    t[2] = h->x58.x - p.x;
    t[3] = h->x58.y - p.y;
    t[4] = h->x58.z - p.z;
    t[5] = h->x4C.x - p.x;
    t[6] = h->x4C.y - p.y;
    t[7] = h->x4C.z - p.z;
    t[8] = h->scale * (h->x43_b1 ? 1 : scale);
    t[9] = h->damage;
    t[10] = h->kb_angle;
    t[11] = h->x24;
    t[12] = h->x28;
    t[13] = h->x2C;
    t[14] = h->element;
    t[15] = h->x40_b3;
    t[16] = h->x40_b2;
    t[17] = slot;
    t[18] = owner;
    t[19] = h->x40_b4;
}
static void combat(float *a, Vec3 p, Fighter *fp) {
    a[15] = fp->reflecting | (fp->x2218_b6 << 1) | (fp->x221B.x221B_b0 << 2);
    a[27] = fp->x1988 != 0 || fp->x198C != 0 || fp->x221D_b6;
    for (int n = 0; n < 2; n++) {
        HSD_GObj *obj = n ? Player_GetEntityAtIndex(0, 1) : fp->gobj;
        if (!obj || (n && obj == fp->gobj))
            continue;
        Fighter *f = obj->user_data;
        if (f->is_sleeping)
            continue;
        unsigned mask = 0;
        for (int i = 0; i < 4; i++)
            if (f->x914[i].state)
                mask |= 1 << i;
        if (mask && (mask != previousMask[n] || f->motion_id != previousMotion[n]))
            source[n] = 1 + (next++ % 32767);
        previousMotion[n] = f->motion_id;
        previousMask[n] = mask;
        recordCatch(f, n);
        int m = f->motion_id,
            down = m == ftCo_MS_AttackLw3 || m == ftCo_MS_AttackLw4 || m == ftCo_MS_AttackAirLw;
        int flags = (down ? 2 : 0) | ((m >= ftCo_MS_AttackS4Hi && m <= ftCo_MS_AttackLw4) ? 32 : 0);
        for (int i = 0; i < 4; i++)
            hit(a, p, &f->x914[i], source[n], flags, f->x34_scale.y, i, n);
    }
    // A lingering flame can fill a visual slot after its attack expires.
    // Keep scanning for live attacks, independently of the sprite budget.
    for (int n = 0; n < 256 && (a[30] < 8 || a[29] < 8); n++) {
        unsigned id;
        float lx, lz;
        Item *item = browser_item(n, &id, &lx, &lz);
        if (!item || (campaign_mode && campaignArticle(item, n, id)))
            continue;
        float *t = NULL;
        if (a[30] < 8) {
            t = a + 192 + 8 * (int)a[30]++;
            t[0] = item->kind;
            t[1] = item->pos.x - p.x;
            t[2] = item->pos.y - p.y;
            t[3] = item->pos.z - p.z;
            t[4] = lx * item->x40_vel.x;
            t[5] = item->x40_vel.y;
            t[6] = lz * item->x40_vel.x;
        }
        for (int i = 0; i < 4; i++) {
            HitCapsule *h = &item->x5D4_hitboxes[i].hit;
            if (h->state && t)
                t[7] = fmaxf(t[7], h->scale * (h->x43_b1 ? 1 : item->scl));
            hit(a, p, h, id, 1, item->scl, i, t ? 1 + (int)a[30] : -1);
        }
    }
}
static void translateHit(HitCapsule *h, Vec3 d) {
    if (!h->state)
        return;
    h->x4C.x += d.x;
    h->x4C.y += d.y;
    h->x4C.z += d.z;
    h->x58.x += d.x;
    h->x58.y += d.y;
    h->x58.z += d.z;
}
static void shift(HSD_GObj *obj, Vec3 d) {
    if (!obj)
        return;
    Fighter *fp = obj->user_data;
    for (int i = 0; i < 4; i++)
        translateHit(&fp->x914[i], d);
    fp->cur_pos.x += d.x;
    fp->cur_pos.y += d.y;
    fp->cur_pos.z += d.z;
    fp->prev_pos = fp->coll_data.cur_pos = fp->coll_data.prev_pos = fp->coll_data.last_pos =
        fp->cur_pos;
    HSD_JObjSetTranslate(obj->hsd_obj, &fp->cur_pos);
}
#include "environment.inc.c"
#include "proxies.inc.c"
#include "netplay.inc.c"
#include "items.inc.c"
#include "companion.inc.c"

// Recenter the supporting plane in Melee coordinates. Move contacts and
// items by exactly the same delta so this never creates a long attack sweep.
// The actual SM64 floor and walls resolve after the two simulation ticks.
static void alignCourse(float *a, HSD_GObj *obj) {
    Fighter *fp = obj->user_data;
    Vec3 pos = fp->cur_pos;
    // Keep the same frame of reference for attached articles and their
    // cached bone transforms until approaching the edge of the plane.
    int recenter = fabsf(pos.x) > 512 || fabsf(pos.z) > 512;
    float y = a[9] && fp->ground_or_air == 0 ? pos.y : fminf(250, a[8]);
    float rise = !a[13] && fabsf(y - pos.y) > .015f ? y - pos.y : 0;
    if (pos.y < 0 && pos.y > -15 && y == 0)
        rise = 0;
    if (!recenter && !rise)
        return;
    Vec3 d = {recenter ? -pos.x : 0, rise, recenter ? -pos.z : 0};
    shift(obj, d);
    for (unsigned i=4; i<19; i++) if(remote_active[i])
        for(unsigned j=0; j<2; j++) {
            HSD_GObj *other = Player_GetEntityAtIndex(i,j);
            if (other && !((Fighter*)other->user_data)->is_sleeping) shift(other,d);
        }
    HSD_GObj *partner = Player_GetEntityAtIndex(0, 1);
    if (partner != obj)
        shift(partner, d);
    if (fp->ground_or_air == 0 && !a[9] && y > .015f) {
        ftCommon_8007D5D4(fp);
        ftCo_Fall_Enter(obj);
        fp->self_vel.y = fminf(a[11], 0);
    } else if (fp->ground_or_air != 0 && a[9] && rise)
        fp->self_vel.y = -.1f;
    for (int i = 0; i < 256; i++) {
        unsigned id;
        float lx, lz;
        Item *it = browser_item(i, &id, &lx, &lz);
        if (!it || (campaign_mode && campaignArticle(it, i, id)))
            continue;
        for (int j = 0; j < 4; j++)
            translateHit(&it->x5D4_hitboxes[j].hit, d);
        it->pos.x += d.x;
        it->pos.y += d.y;
        it->pos.z += d.z;
        HSD_JObjSetTranslate(it->entity->hsd_obj, &it->pos);
    }
}

void battleStep(float *a) {
    memset(a + 16, 0, 240 * sizeof(float));
    HSD_GObj *obj = Player_GetEntity(0);
    if (!obj)
        return;
    Fighter *fp = obj->user_data;
    cam = a[14];
    m3d_CameraSetYaw(cam);
    unsigned b = environmentInput(a, (unsigned)a[3]);
    memset(&pad, 0, sizeof(pad));
    pad.button = b;
    pad.last_button = last;
    pad.trigger = b & ~last;
    pad.release = last & ~b;
    pad.repeat = pad.trigger;
    last = b;
    pad.nml_stickX = a[4];
    pad.nml_stickY = a[5];
    pad.stickX = a[4] * 80;
    pad.stickY = a[5] * 80;
    if (a[0]) {
        smb_embed_grab_cancel_all();
        memset(recentCatch, 0, sizeof recentCatch);
        m3d_ExitLocal(fp);
        fp->input_disabled = false;
        fp->is_sleeping = false;
        fp->xD4_unk_vel = (Vec3){0};
        HSD_GObj *other = Player_GetEntityAtIndex(0, 1);
        if (other && other != obj && !((Fighter *)other->user_data)->is_sleeping) {
            Fighter *sub = other->user_data;
            shift(other, (Vec3){-fp->cur_pos.x, a[8] - fp->cur_pos.y, -fp->cur_pos.z});
            sub->self_vel = sub->x8c_kb_vel = (Vec3){0};
            sub->gr_vel = sub->xF0_ground_kb_vel = 0;
            // A warp replaces the support under both players.
            sub->coll_data.floor.index = -1;
            sub->coll_data.env_flags = 0;
        }
        fp->cur_pos = (Vec3){0, a[8], 0};
        fp->prev_pos = fp->coll_data.cur_pos = fp->coll_data.prev_pos = fp->coll_data.last_pos =
            fp->cur_pos;
        fp->self_vel = (Vec3){0};
        fp->gr_vel = 0;
        HSD_JObjSetTranslate(obj->hsd_obj, &fp->cur_pos);
        fp->facing_dir = 1;
        fp->x2064_ledgeCooldown = 0;
        fp->x213C = -1;
        fp->x8c_kb_vel = (Vec3){0};
        fp->xF0_ground_kb_vel = 0;
        mpColl_80043680(&fp->coll_data, &fp->cur_pos);
        fp->coll_data.floor.index = -1;
        fp->coll_data.env_flags = 0;
        ftCommon_8007D5D4(fp);
        ftCo_Fall_Enter(obj);
        fp->self_vel.y = a[9] ? -.1f : a[11];
        m3d_SetLane(fp, a[6], a[7]);
    }
    if (!a[0] && !smb_native_grab_remote_controlled(fp))
        alignCourse(a, obj);
    Vec3 start = fp->cur_pos;
    if (campaign_mode) {
        campaignBefore(start, a[0] != 0);
        // Refresh the brief arrival window only while the host requests it.
        // Respect longer native invulnerability from a move or pickup.
        if (world_data[0][13] && fp->x1990 < 2) ftColl_8007B760(obj, 2);
    }
    fp->dmg.x1830_percent = a[12];
    environmentBefore(a, fp);
    smb_native_grab_before_tick();
    advance();
    smb_native_grab_after_tick();
    obj = Player_GetEntity(0);
    if (!obj)
        return;
    fp = obj->user_data;
    if (!smb_native_remote_controlled(fp)) smb_native_constrain(fp, &start);
    float lx = 1, lz = 0;
    m3d_GetLane(fp, &lx, &lz);
    a[16] = 1;
    a[17] = fp->kind;
    a[18] = fp->motion_id;
    a[19] = fp->anim_id;
    a[20] = fp->cur_anim_frame;
    a[21] = fp->cur_pos.x - start.x;
    a[22] = fp->cur_pos.y - start.y;
    a[23] = fp->cur_pos.z - start.z;
    a[24] = lx * fp->facing_dir;
    a[25] = fp->ground_or_air == 0;
    a[26] = ftLib_IsShielding(obj) || fp->motion_id == ftCo_MS_GuardReflect;
    a[28] = fp->dmg.x1830_percent;
    a[31] = lz * fp->facing_dir;
    combat(a, start, fp);
    environmentAfter();
    if (campaign_mode) campaignAfter();
    if (smb_native_grab_remote_controlled(fp)) a[15] += 8;
    if (fp->victim_gobj) a[15] += 16;
}

GXRenderModeObj GXNtsc480Int;
unsigned aurora_draw_tag;
uint64_t pc_monotonic_ns(void) { return (uint64_t)retraces * 16666667; }

#include "world.inc.c"
