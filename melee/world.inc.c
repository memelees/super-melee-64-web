/* SPDX-License-Identifier: GPL-3.0-or-later
 * One native scene for the whole Free Roam or Battle Royale room.
 * The host worker owns the buffers. Network clients supply pads only. */
#include <emscripten.h>
#include <melee/ft/ftcoll.h>

static int world_kind[32];
static float world_state[32][32];
float *worldBuffer(void) { return world_data[0]; }
int browserWorldActive(void) { return world_count; }

EM_JS(float, webMapFloor, (float x, float y, float z), {
    return Module['worldFloor'] ? Module['worldFloor'](x, y, z) : 0;
});

float browserWorldHeight(const Vec3 *pos) {
    if (!world_ready) return 0;
    if (!campaign_mode) return webMapFloor(pos->x, pos->y, pos->z);
    // The course owns the local player's support plane (height zero).
    // Other actors and articles query the absolute map at their own origin.
    HSD_GObj *actor = Player_GetEntity(0);
    if (actor) {
        Fighter *player = actor->user_data;
        if (fabsf(pos->x - player->cur_pos.x) < .01f &&
            fabsf(pos->z - player->cur_pos.z) < .01f &&
            fabsf(pos->y - player->cur_pos.y) < .01f)
            return browser_floor_y;
    }
    return webMapFloor(pos->x + campaign_offset.x, pos->y + campaign_offset.y,
                       pos->z + campaign_offset.z) - campaign_offset.y;
}

static int validKind(int id) {
    return (id >= 0 && id <= 25) || (id >= 34 && id <= 40);
}

int worldInit(void) {
    if (on_frame || GM_MAX_PLAYERS < 32) return 0;
    for (int i = 0; i < 32; ++i) {
        world_kind[i] = (int)world_data[i][1];
        if (!validKind(world_kind[i])) return 0;
    }
    browser_floor_y = 0;
    world_count = 32;
    if (!battleInit(world_kind[0], 0)) return 0;
    stage_info.blast_zone = (StageBlastZone){-5000, 5000, 5000, -5000};
    for (int i = 0; i < world_count; ++i)
        if (!Player_GetEntity(i)) return 0;
    courseActive = world_ready = 1;
    return containerTables();
}

// A released arrow can outlive its owner link, or disappear while Link
// is still drawing the bow. The death callback must never free it twice.
void browserWorldForget(Item *it) {
    if (!world_ready || (it->kind != It_Kind_Link_Arrow && it->kind != It_Kind_CLink_Arrow))
        return;
    for (int i = 0; i < world_count; ++i) {
        HSD_GObj *obj = Player_GetEntity(i);
        if (!obj) continue;
        Fighter *fp = obj->user_data;
        if ((fp->kind == Ft_Kind_Link || fp->kind == Ft_Kind_CLink) &&
            fp->u.lk.arrow_gobj == it->entity)
            fp->u.lk.arrow_gobj = NULL;
    }
}

static void worldRemove(int slot) {
    if (!Player_GetEntity(slot)) return;
    for (int j = 0; j < 2; ++j) {
        HSD_GObj *obj = Player_GetEntityAtIndex(slot, j);
        if (obj) m3d_ExitLocal(obj->user_data);
    }
    Player_80031EBC(slot);
    Player_InitOrResetPlayer(slot);
    Player_SetSlottype(slot, Gm_PKind_NA);
}

static void worldCreate(int slot, int kind, int cpu) {
    world_kind[slot] = kind;
    Player_SetPlayerCharacter(slot, kind);
    Player_SetCostumeId(slot, 0);
    Player_SetSlottype(slot, cpu ? Gm_PKind_Cpu : Gm_PKind_Human);
    Player_SetTeam(slot, 0);
    Player_SetPadPort(slot, 0);
    Player_SetStocks(slot, 1);
    Player_SetHandicap(slot, 9);
    Player_SetFacingDirection(slot, 1);
    Player_SetNametagSlotID(slot, 0x78);
    Player_SetPlayerAndEntityCpuLevel(slot, 9);
    Player_SetPlayerAndEntityCpuType(slot, 4);
    Player_80031AD0(slot);
    Player_80031848(slot);
}

static void worldAlign(HSD_GObj *obj, const float *in, int reset) {
    Fighter *fp = obj->user_data;
    m3d_ExitLocal(fp);
    Vec3 d = {in[7] - fp->cur_pos.x, in[8] - fp->cur_pos.y, in[9] - fp->cur_pos.z};
    if (reset || fabsf(d.x)+fabsf(d.y)+fabsf(d.z) > .001f)
        shift(obj, d);
    if (reset) {
        fp->input_disabled = fp->is_sleeping = false;
        fp->self_vel = fp->xD4_unk_vel = fp->x8c_kb_vel = (Vec3){0};
        fp->gr_vel = fp->xF0_ground_kb_vel = 0;
        fp->facing_dir = 1;
        fp->x2064_ledgeCooldown = 0;
        fp->x213C = -1;
        mpColl_80043680(&fp->coll_data, &fp->cur_pos);
        fp->coll_data.floor.index = -1;
        fp->coll_data.env_flags = 0;
        ftCommon_8007D5D4(fp);
        ftCo_Fall_Enter(obj);
        // Late joins skip the entrance animation. Restore the model's
        // authored scale before testing bone-based hurtboxes and grabs.
        Fighter_UpdateModelScale(obj);
        fp->self_vel.y = -.1f;
        m3d_SetLane(fp, sinf(in[11]), cosf(in[11]));
    } else if (in[17] && fp->ground_or_air == GA_Air) {
        // The swept map collision stopped this ascent at a ceiling.
        fp->self_vel.y = fminf(0, fp->self_vel.y);
        fp->x8c_kb_vel.y = fminf(0, fp->x8c_kb_vel.y);
    }
    if (in[13] && fp->x1990 < 2) ftColl_8007B760(obj, 2);
}

static void worldActorsBefore(void) {
    for (int i = 0; i < world_count; ++i) {
        if (campaign_mode && campaignReserved(i)) continue;
        const float *in = world_data[i];
        float local[32];
        if (campaign_mode) {
            memcpy(local, in, sizeof local);
            local[7] -= campaign_offset.x;
            local[8] -= campaign_offset.y;
            local[9] -= campaign_offset.z;
            local[15] -= campaign_offset.y;
            in = local;
        }
        int kind = (int)in[1];
        if (!in[0] || !validKind(kind)) {
            worldRemove(i);
            continue;
        }
        if (world_kind[i] != kind || in[18]) worldRemove(i);
        int create = !Player_GetEntity(i), reset = create || in[0] == 2;
        if (create) worldCreate(i, kind, in[2] != 0);
        HSD_GObj *obj = Player_GetEntity(i);
        if (!obj) continue;
        Fighter *fp = obj->user_data;
        if (campaign_mode && !reset && fp->kind == Ft_Kind_Popo) {
            HSD_GObj *partner = Player_GetEntityAtIndex(i, 1);
            if (partner && partner != obj)
                shift(partner, (Vec3){in[7] - fp->cur_pos.x, in[8] - fp->cur_pos.y, in[9] - fp->cur_pos.z});
        }
        worldAlign(obj, in, reset);
        // Human attacks can arrive between the snapshot and this tick.
        fp->dmg.x1830_percent = campaign_mode && !reset && campaign_net_percent[i] > 0
            ? campaign_net_percent[i] : in[12];
        campaign_net_percent[i] = 0;
        if (reset && fp->kind == Ft_Kind_Popo) {
            HSD_GObj *nana = Player_GetEntityAtIndex(i, 1);
            if (nana && nana != obj) worldAlign(nana, in, 1);
        }
        if (reset) {
            memset(swim_state[i], 0, sizeof swim_state[i]);
            if (campaign_mode) {
                memset(world_state[i], 0, sizeof world_state[i]);
                for (unsigned peer = 1; peer < 16; peer++)
                    memset(net_victims[peer][i], 0, sizeof net_victims[peer][i]);
            }
        }
        for (int j = 0; j < 2; ++j) {
            HSD_GObj *actor = Player_GetEntityAtIndex(i, j);
            if (!actor) continue;
            Fighter *body = actor->user_data;
            unsigned flags = in[14] && body->cur_pos.y <= in[15] - 3.f ? SMB_ENV_WATER : 0;
            smb_embed_actor_environment(i, j, flags, in[15]);
        }
    }
    worldPreparePads();
}

static void worldActorsAfter(void) {
    for (int i = 0; i < world_count; ++i) {
        float *out = world_state[i];
        HSD_GObj *obj = Player_GetEntity(i);
        out[0] = 0;
        if (!obj || (campaign_mode && i && campaignReserved(i)) ||
            ((!campaign_mode || i) && !world_data[i][0])) continue;
        Fighter *fp = obj->user_data;
        float lx = 1, lz = 0;
        m3d_GetLane(fp, &lx, &lz);
        out[0] = 1;
        out[1] = fp->kind;
        out[2] = fp->motion_id;
        out[3] = fp->anim_id;
        out[4] = fp->cur_anim_frame;
        out[5] = fp->cur_pos.x;
        out[6] = fp->cur_pos.y;
        out[7] = fp->cur_pos.z;
        out[8] = atan2f(lx * fp->facing_dir, lz * fp->facing_dir);
        out[9] = fp->ground_or_air == GA_Ground;
        out[10] = fp->dmg.x1830_percent;
        out[11] = ftLib_IsShielding(obj) || fp->motion_id == ftCo_MS_GuardReflect;
        out[12] = fp->dmg.x18c4_source_ply;
        out[13] = fp->item_gobj ? (int)((Item*)fp->item_gobj->user_data)->kind : -1;
        out[14] = fp->is_metal | (fp->x2226_b4 << 1);
        out[15] = fp->x34_scale.y;
        if (campaign_mode) {
            out[5] += campaign_offset.x;
            out[6] += campaign_offset.y;
            out[7] += campaign_offset.z;
        } else {
            out[16] = Player_GetCpuLevel(i);
            out[17] = Player_GetPlayerSlotType(i) == Gm_PKind_Cpu;
        }
    }
}

float *worldStep(void) {
    if (!world_ready || campaign_mode) return NULL;
    worldActorsBefore();
    smb_native_actor_environments();
    advance();
    worldActorsAfter();
    return world_state[0];
}

int worldDrop(int kind, float x, float y, float z) {
    if (!world_ready || kind < 0 || kind >= It_Kind_Common_End) return 0;
    if (campaign_mode) {
        x -= campaign_offset.x;
        y -= campaign_offset.y;
        z -= campaign_offset.z;
    }
    SpawnItem spawn = {0};
    spawn.kind = kind;
    spawn.prev_pos = spawn.pos = (Vec3){x, y, z};
    spawn.x44_flag.x0.b0 = 1;
    spawn.facing_dir = 1;
    HSD_GObj *obj = Item_80268B18(&spawn);
    if (!obj) return 0;
    Item *it = obj->user_data;
    it->pos = (Vec3){x, y, z};
    it->x378_itemColl.cur_pos = it->x378_itemColl.prev_pos = it->x378_itemColl.last_pos = it->pos;
    HSD_JObjSetTranslate(obj->hsd_obj, &it->pos);
    if (campaign_mode) campaignSetArticle(it, 1);
    return 1;
}

#include "campaign.inc.c"
