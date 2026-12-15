// Shared world input is sampled once per simulation tick. The native camera
// and each fighter can call m3d_lab_pad() again during that tick.
#include <melee/ft/kinds/ftCommon/ftCo_Turn.h>

static HSD_PadStatus world_pads[32];
static float world_yaw[32];

int m3d_room_enabled(void) { return world_count != 0; }

// Fighter creation uses this as the upper bound for assigning pad ports.
// Any slot can become human, including a CPU at the end of a sparse roster.
// Player_GetPlayerSlotType still decides who uses the native CPU planner.
int m3d_room_humans(void) { return world_count; }

static float worldPadYaw(int slot) {
    return (unsigned)slot < (unsigned)world_count ? world_yaw[slot] : 0;
}

static void worldPreparePads(void) {
    for (int slot = 0; slot < world_count; slot++) {
        const float *row = world_data[slot];
        HSD_PadStatus *p = &world_pads[slot];
        unsigned last_button = p->button;
        *p = (HSD_PadStatus){0};
        world_yaw[slot] = isfinite(row[6]) ? row[6] : 0;
        if (!row[0] || (campaign_mode && campaignReserved(slot)))
            continue;

        Gm_PKind type = row[2] ? Gm_PKind_Cpu : Gm_PKind_Human;
        if (row[0] == 2 || Player_GetPlayerSlotType(slot) != type) {
            // CPUs are initialized at level 9 on spawn, even in human
            // slots. Change only ownership, preserving Nana's partner AI.
            Player_SetSlottype(slot, type);
            memset(ftCo_ucf_raw_x[slot], 0, sizeof(ftCo_ucf_raw_x[slot]));
            last_button = 0;
        }
        if (type == Gm_PKind_Cpu || campaign_mode)
            continue;

        // Use the same GameCube buttons, spatial sticks and vertical
        // modifiers as Adventure. No pause or menu bits from network peers.
        p->button = (unsigned)row[3] & 0x778;
        p->last_button = last_button;
        p->trigger = p->repeat = p->button & ~last_button;
        p->release = last_button & ~p->button;
        p->nml_stickX = fmaxf(-1, fminf(1, row[4]));
        p->nml_stickY = fmaxf(-1, fminf(1, row[5]));
        p->stickX = p->nml_stickX * 80;
        p->stickY = p->nml_stickY * 80;
    }
}

static void worldApplyPads(void) {
    for (int slot = 0; slot < world_count; slot++) {
        HSD_PadGameStatus[slot] = world_pads[slot];
        pc_pad_game_raw_x[slot] = world_pads[slot].stickX;
    }
}
