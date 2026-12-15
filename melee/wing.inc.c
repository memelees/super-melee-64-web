/* SPDX-License-Identifier: GPL-3.0-or-later
 * Renewable native aerial jumps and a steering assist while the local
 * fighter wears the SM64 Wing Cap. Nana has her own jump clock. */
#include <melee/ft/kinds/ftCommon/ftCo_Attack100.h>
#include <melee/ft/kinds/ftCommon/ftCo_JumpAerial.h>

static struct {
    Fighter *fighter;
    int flap_tick, steering_tick;
    float horizontal;
} wing[2];

static int wingActive(Fighter *fp) {
    if (!courseActive || !courseSample[14] || fp->player_idx ||
        (world_ready && !campaign_mode) ||
        (host_environment.flags & (32 | 128 | SMB_ENV_WATER | SMB_ENV_HOSTED)) ||
        cannonGrace || cannon_flights[!!fp->is_sub_fighter].active ||
        smb_native_wall_flight(fp) || smb_native_remote_controlled(fp) ||
        fp->is_sleeping || fp->input_disabled || fp->stamina_dead ||
        fp->x221C_b6 || fp->dmg.x195c_hitlag_frames > 0 ||
        fp->victim_gobj || fp->x1A5C)
        return 0;
    return 1;
}

static int wingAirborne(Fighter *fp) {
    if (!wingActive(fp) || fp->ground_or_air != GA_Air) return 0;
    // Never cancel a special, helpless fall, dodge, aerial or damage state.
    return (fp->motion_id >= ftCo_MS_JumpF && fp->motion_id <= ftCo_MS_FallAerialB) ||
           (fp->can_multijump && fp->x2D0 && ftCo_800D72A0(fp));
}

static int wingDive(void) {
    return (host_environment.buttons & (SMB_SWIM_DOWN | HSD_PAD_L)) != 0;
}

static int wingInput(Fighter *fp) {
    if (fp->kind == Ft_Kind_Nana && wingActive(fp)) {
        // Her ordinary AI may be too far behind to copy the first jump.
        // Launch through KneeBend, then let each climber own their arc.
        HSD_GObj *g = Player_GetEntity(0);
        Fighter *leader = g ? g->user_data : NULL;
        int held = !wingDive() && (host_environment.buttons & HSD_PAD_XY);
        if (leader && wingAirborne(leader)) {
            if (fp->ground_or_air == GA_Ground && held &&
                fp->motion_id >= ftCo_MS_Wait && fp->motion_id <= ftCo_MS_RunBrake) {
                fp->input.pressed_buttons |= HSD_PAD_X;
                fp->input.held_buttons[0] |= HSD_PAD_X;
                return ftCo_Jump_CheckInput(fp->gobj);
            }
            if (held && fp->motion_id == ftCo_MS_KneeBend)
                fp->input.held_buttons[0] |= HSD_PAD_X;
            if (wingAirborne(fp)) {
                m3d_CopyLane(fp, leader);
                fp->input.lstick[0].x = leader->input.lstick[0].x;
            }
        }
    }
    if (!wingAirborne(fp)) return 0;
    int sub = !!fp->is_sub_fighter;
    if (wing[sub].fighter != fp) {
        wing[sub].fighter = fp;
        wing[sub].flap_tick = ticks - 16;
    }
    unsigned held = fp->input.held_buttons[0];
    unsigned pressed = fp->input.pressed_buttons;
    if (wingDive()) {
        // Multi-jump fighters also read held jump in their IASA callback.
        fp->input.held_buttons[0] &= ~HSD_PAD_XY;
        fp->input.pressed_buttons &= ~HSD_PAD_XY;
        return 0;
    }
    if (pressed & (HSD_PAD_AB | HSD_PAD_LR | HSD_PAD_Z)) return 0;
    int tap = (pressed & HSD_PAD_XY) != 0;
    int repeat = (host_environment.buttons & HSD_PAD_XY) &&
                 ticks - wing[sub].flap_tick >= 16 &&
                 fp->pos_delta.y <= .18f && fp->self_vel.y <= .18f;
    if (!tap && !repeat) return 0;
    // Supply the missing jump only at the instant it is used. Losing
    // the cap cannot leave an extra jump stored for later.
    unsigned used = fp->x1968_jumpsUsed;
    if (used >= fp->co_attrs.max_jumps || !used ||
        (tap && fp->can_multijump && ftCo_800D72A0(fp) && !fp->cmd_vars[0]))
        fp->x1968_jumpsUsed = 1;
    fp->input.held_buttons[0] |= HSD_PAD_X;
    fp->input.pressed_buttons |= HSD_PAD_X;
    int jumped = ftCo_800CB870(fp->gobj);
    fp->input.pressed_buttons = pressed;
    fp->input.held_buttons[0] = held;
    if (jumped) wing[sub].flap_tick = ticks;
    else fp->x1968_jumpsUsed = used;
    return jumped;
}

void smb_native_water_physics(Fighter *fp) {
    courseSwimPhysics(fp);
    if (!wingAirborne(fp)) return;
    // Two fighter frames per course tick and ten course units per fighter
    // unit. Keep native lift and input projection in the fighter's own lane.
    float target = 2.78f * fp->input.lstick[0].x;
    unsigned sub = !!fp->is_sub_fighter;
    // Animation-driven jumps (Ness and Lucas) rewrite self_vel.x every
    // frame. Only retain steering across uninterrupted flight ticks.
    float speed = fp->self_vel.x;
    if (wing[sub].steering_tick + 1 == ticks)
        speed = wing[sub].horizontal;
    fp->self_vel.x = speed + fmaxf(-.22f, fminf(.22f, target - speed));
    wing[sub].horizontal = fp->self_vel.x;
    wing[sub].steering_tick = ticks;
    fp->x74_self_accel.x = 0;
    if (wingDive()) {
        fp->self_vel.y = fminf(fp->self_vel.y, -2.5f);
        fp->fall_fast = true;
    } else {
        fp->fall_fast = false;
        if (fp->self_vel.y < -.5f) fp->self_vel.y = -.5f;
    }
}
