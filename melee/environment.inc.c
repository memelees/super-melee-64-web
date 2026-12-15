/* SPDX-License-Identifier: GPL-3.0-or-later
 * SM64 supplies a surface sample for each native tick. Positions and
 * velocities use Melee units. No game data or native pointers cross JS.
 *
 * 0 environment flags, 1 water surface above feet, 2 swim buttons,
 * 3 lava contact (1 floor, 2 wall), 4..5 outward normal XZ, 6 headroom,
 * 7 launch (1 tumble, 2 cannon), 8..10 launch or slide velocity,
 * 11 lava damage, 12 wall contact, 13 gap, 14 Wing Cap worn,
 * 15 applied damage this tick (output, for underwater air loss).
 */
#include "smb/bridge_protocol.h"
#include <melee/ft/ftwalljump.h>
#include <melee/ft/kinds/ftCommon/ftCo_Guard.h>

static float courseSample[16];
static SmbInput courseInput;
static unsigned cannonGrace, cannonHeld;
static float courseWallX, courseWallZ, courseApproach;
static unsigned courseWallAge;
static int courseWall;
float *battleEnvironment(void) { return courseSample; }

static void smb_net_damage(Fighter *, const SmbHit *, Fighter *);
extern void smb_native_grab_interrupt(Fighter *);
extern float smb_embed_actor_damage(unsigned, unsigned);
float smb_native_weight(Fighter *fp) { return fp->co_attrs.weight; }

/* Scope the desktop host's world flags to this adapter. The warm-up
 * match runs ordinary fighter callbacks before the first course sample. */
static int courseActive;
int courseEnvironmentActive(void) { return courseActive; }
#define host_world courseActive
#define smb_embed_active courseEnvironmentActive
#define smb_native_water_physics courseSwimPhysics
#include "smb/environment_parts.inc"
#undef smb_native_water_physics
#undef smb_embed_active
#undef host_world
#include "wing.inc.c"

void smb_native_wall_reset(Fighter *fp) {
    if (!fp->player_idx)
        smb_wall_flight[!!fp->is_sub_fighter].active = 0;
}

/* The normal Melee wall jump requires an eligible character, a sufficient
 * approach, and a timely stick flick away. Record a wall side, not a fake
 * collision-line index: the real wall belongs to the SM64 course. */
int smb_native_wall_before_input(Fighter *fp) {
    if (wingInput(fp)) return 1;
    if (!courseActive || !courseWall || courseWallAge >= 254 || !fp->can_walljump ||
        fp->player_idx || fp->is_sub_fighter || fp->ground_or_air != GA_Air ||
        fp->motion_id < ftCo_MS_JumpF || fp->motion_id > ftCo_MS_FallSpecialB ||
        (host_environment.flags & (SMB_ENV_WATER | SMB_ENV_HOSTED)) ||
        smb_native_remote_controlled(fp))
        return 0;
    float lx, lz;
    if (!m3d_GetLane(fp, &lx, &lz))
        return 0;
    float normal = lx * courseWallX + lz * courseWallZ;
    if (fabsf(normal) < .15f || courseApproach <= fp->co_attrs.wall_jump_min_approach_speed)
        return 0;
    /* ftWallJump_8008169C will use this active contact instead of querying
     * a moving stage joint. Its timing, input thresholds and action stay native. */
    unsigned previous = fp->coll_data.env_flags;
    fp->coll_data.env_flags = (previous & ~Collide_WallMask) |
        (normal > 0 ? Collide_RightWallHug : Collide_LeftWallHug);
    fp->x2110_walljumpWallSide = normal > 0 ? -1.f : 1.f;
    fp->wall_jump_input_timer = courseWallAge;
    int jumped = ftWallJump_8008169C(fp->gobj);
    fp->coll_data.env_flags = previous;
    if (jumped)
        courseApproach = 0;
    return jumped;
}

static unsigned environmentInput(float *a, unsigned b) {
    for (int i = 0; i < 16; ++i)
        if (!isfinite(courseSample[i]) || fabsf(courseSample[i]) > 1000000.f)
            courseSample[i] = 0;
    if (a[0] || !courseSample[14]) memset(wing, 0, sizeof wing);
    SmbInput *cmd = &courseInput;
    *cmd = (SmbInput){0};
    cmd->flags = (unsigned)(int)courseSample[0] &
        (32u | SMB_ENV_WATER | SMB_ENV_METAL | SMB_ENV_CAP_MANAGED | SMB_ENV_HOSTED);
    if (a[0]) {
        cmd->flags |= 1 | 4;
        cannonHeld = cannonGrace = 0;
        courseWall = 0;
        courseApproach = 0;
        memset(cannon_flights, 0, sizeof cannon_flights);
        memset(swim_state[0], 0, sizeof swim_state[0]);
    }
    if (courseSample[7] == 1 || courseSample[7] == 2) {
        cmd->flags = (cmd->flags & ~32u) | 128;
        if (courseSample[7] == 2) {
            cmd->flags |= 256;
            cannonGrace = 18;
            cannonHeld = b & 0x700;
        }
    }
    for (int i = 0; i < 3; ++i)
        cmd->slope_velocity[i] = courseSample[8 + i];
    if (cmd->flags & 32) {
        a[4] = a[5] = 0;
        b &= 0x400;
        if (!b)
            b = 0x40;
    }
    cannonHeld &= b;
    b &= ~cannonHeld;
    if (cannonGrace) {
        --cannonGrace;
        b = 0;
        a[4] = a[5] = 0;
    }
    cmd->buttons = (b & SMB_PAD_BUTTONS) |
        ((unsigned)(int)courseSample[2] & (SMB_SWIM_UP | SMB_SWIM_DOWN));
    cmd->stick_x = a[4];
    cmd->stick_y = a[5];
    cmd->camera_yaw = a[14];
    return cmd->buttons & SMB_PAD_BUTTONS;
}

static void courseLava(Fighter *fp) {
    if (fp->is_metal || fp->x2226_b4 || fp->x1988 || fp->x198C ||
        fp->x221A_b5 || fp->stamina_dead || fp->is_sleeping || smb_native_remote_controlled(fp))
        return;
    /* Same fire contact as the supplied NPC environment. The host owns
     * surface identity and the timeout between burns. */
    SmbHit fire = {0};
    fire.source = 0x70000001;
    fire.damage = courseSample[11] > 0 ? fminf(999.f, courseSample[11]) : 24;
    fire.element = 1;
    fire.kb_angle = 80;
    fire.growth = 100;
    fire.base = 70;
    fire.radius = fire.severity = fire.sound = 1;
    fire.start[0] = fp->cur_pos.x;
    fire.start[1] = fp->cur_pos.y;
    fire.start[2] = fp->cur_pos.z;
    if (courseSample[3] == 2) {
        fire.start[0] -= courseWallX;
        fire.start[2] -= courseWallZ;
    }
    memcpy(fire.end, fire.start, sizeof fire.start);
    if (ftLib_IsShielding(fp->gobj)) {
        ftCommon_8007D5D4(fp);
        ftCo_Fall_Enter(fp->gobj);
    }
    smb_native_grab_interrupt(fp);
    smb_net_damage(fp, &fire, NULL);
    fp->x8c_kb_vel.y = fmaxf(3.5f, fp->x8c_kb_vel.y);
    fp->fall_fast = false;
}

static void environmentBefore(float *a, Fighter *fp) {
    SmbInput *cmd = &courseInput;
    courseActive = 1;
    float len = hypotf(courseSample[4], courseSample[5]);
    float lastX = courseWallX, lastZ = courseWallZ;
    courseWallX = len > .001f ? courseSample[4] / len : 0;
    courseWallZ = len > .001f ? courseSample[5] / len : 0;
    int contact = courseSample[12] && len > .001f;
    if (!contact) {
        courseApproach = 0;
    } else if (!courseWall || lastX * courseWallX + lastZ * courseWallZ < .8f) {
        courseWallAge = 0;
        courseApproach = -(fp->pos_delta.x * courseWallX + fp->pos_delta.z * courseWallZ);
    } else if (courseWallAge < 254) {
        ++courseWallAge;
    }
    courseWall = contact;
    cmd->water_level = fp->cur_pos.y + courseSample[1];
    unsigned caps = (cmd->flags & SMB_ENV_METAL ? 1u : 0u) |
        (((int)courseSample[0] & 16384) ? 2u : 0u);
    smb_embed_powerups(caps);
    smb_native_powerups();
    if (cmd->flags & 128) {
        smb_native_begin_launch(fp->gobj, cmd->slope_velocity, !!(cmd->flags & 256));
        HSD_GObj *partner = Player_GetEntityAtIndex(0, 1);
        if (partner && partner != fp->gobj && !((Fighter *)partner->user_data)->is_sleeping)
            smb_native_begin_launch(partner, cmd->slope_velocity, !!(cmd->flags & 256));
    }
    smb_native_environment(cmd, fp);
    if (courseSample[3] == 1 || courseSample[3] == 2)
        courseLava(fp);
}

/* A heal on the same frame, or a hit at 999%, hides damage from a
 * percentage delta. Consume the native event queue once per tick. */
static void environmentAfter(void) {
    courseSample[15] = smb_embed_actor_damage(0, 0);
}

/* Clip this tick against the body's sampled support planes. The course
 * engine performs the full triangle sweep and step resolution at 30 Hz. */
int smb_native_constrain(Fighter *fp, const Vec3 *from) {
    if (!courseActive || !from || fp->player_idx || fp->is_sub_fighter ||
        m3d_MapIsActive(fp) || (host_environment.flags & SMB_ENV_HOSTED) ||
        (fp->motion_id >= 252 && fp->motion_id <= 260) || fp->motion_id == 262)
        return 0;
    Vec3 d = {0};
    if (courseWall) {
        float approach = (from->x - fp->cur_pos.x) * courseWallX +
                         (from->z - fp->cur_pos.z) * courseWallZ;
        float blocked = approach - fmaxf(0, courseSample[13]);
        if (blocked > 0) {
            courseApproach = fmaxf(courseApproach, approach);
            d.x = blocked * courseWallX;
            d.z = blocked * courseWallZ;
        }
    }
    if (courseSample[6] > 0 && fp->cur_pos.y > from->y) {
        float height = fmaxf(8, fminf(30, fp->coll_data.ecb.top.y));
        float maxY = from->y + fmaxf(0, courseSample[6] - height);
        if (fp->cur_pos.y > maxY) {
            d.y = maxY - fp->cur_pos.y;
            fp->self_vel.y = fminf(0, fp->self_vel.y);
            fp->x8c_kb_vel.y = fminf(0, fp->x8c_kb_vel.y);
            cannon_flights[0].active = 0;
        }
    }
    if (!d.x && !d.y && !d.z)
        return 0;
    shift(fp->gobj, d);
    return 1;
}
