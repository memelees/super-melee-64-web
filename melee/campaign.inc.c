/* SPDX-License-Identifier: GPL-3.0-or-later
 * The course owns player 0 and human proxies. Every other seat shares the
 * same scheduler, collision passes, CPU planner and article registry. */
static int campaignReserved(int slot) {
    return !slot || (slot >= 4 && slot < 19 && remote_active[slot]);
}

unsigned campaignSlots(void) {
    unsigned available = 0;
    if (campaign_mode)
        for (unsigned i = 1; i < 32; ++i)
            if (!campaignReserved(i)) available |= 1u << i;
    return available;
}

int campaignInit(int character, int costume) {
    if (on_frame || GM_MAX_PLAYERS < 32 || !validKind(character)) return 0;
    // Reserve the full match before creating player 0. Guest appearances
    // and the current course determine which other actors to load.
    campaign_mode = 1;
    world_count = 32;
    if (!battleInit(character, costume)) return 0;
    stage_info.blast_zone = (StageBlastZone){-5000, 5000, 5000, -5000};
    courseActive = world_ready = 1;
    return containerTables();
}

void campaignOrigin(float x, float y, float z) {
    campaign_origin = (Vec3){x, y, z};
}

float *campaignState(void) { return campaign_mode ? world_state[0] : NULL; }

// Called inside Fighter_procInput after CPU planning and before button
// edges or thresholds are evaluated. A guest replays this controller in
// the same native movement lane, without a second camera projection.
void m3d_lab_input(Fighter *fp) {
    unsigned i = fp->player_idx;
    if (!campaign_mode || i >= 32 || fp->is_sub_fighter || campaignReserved(i)) return;
    float *in = world_data[i], *out = world_state[i];
    if (!in[0]) return;
    if (!in[2]) {
        m3d_SetLane(fp, sinf(in[6]), cosf(in[6]));
        fp->input.held_buttons[0] = (unsigned)in[3] & 0xfff;
        fp->input.lstick[0].x = fminf(1, fmaxf(-1, in[4]));
        fp->input.lstick[0].y = fminf(1, fmaxf(-1, in[5]));
        fp->input.triggers[0] = fminf(1, fmaxf(0, in[20]));
        fp->input.cstick[0].x = fminf(1, fmaxf(-1, in[21]));
        fp->input.cstick[0].y = fminf(1, fmaxf(-1, in[22]));
    }
    float lx = 1, lz = 0;
    m3d_GetLane(fp, &lx, &lz);
    out[16] = fp->input.held_buttons[0] & 0xfff;
    out[17] = fp->input.lstick[0].x;
    out[18] = fp->input.lstick[0].y;
    out[19] = atan2f(lx, lz);
    out[20] = fp->input.triggers[0];
    out[21] = fp->input.cstick[0].x;
    out[22] = fp->input.cstick[0].y;
}

static void campaignBefore(Vec3 start, int warp) {
    // The host positions actors in absolute course coordinates. The local
    // fighter is recentered periodically and works in floor-relative Y.
    Vec3 previous = campaign_offset;
    campaign_offset = (Vec3){campaign_origin.x - start.x, campaign_origin.y - start.y,
                             campaign_origin.z - start.z};
    Vec3 d = {previous.x - campaign_offset.x, previous.y - campaign_offset.y,
              previous.z - campaign_offset.z};
    for (int i = 0; i < 256; ++i) {
        unsigned serial;
        float x, z;
        Item *it = browser_item(i, &serial, &x, &z);
        if (!it || !campaignArticle(it, i, serial)) continue;
        if (warp && !it->owner && it->kind < It_Kind_Common_End && ticks > 180) {
            Item_8026A8EC(it->entity);
            continue;
        }
        if (fabsf(d.x) + fabsf(d.y) + fabsf(d.z) < .001f) continue;
        for (int j = 0; j < 4; ++j)
            translateHit(&it->x5D4_hitboxes[j].hit, d);
        it->pos.x += d.x;
        it->pos.y += d.y;
        it->pos.z += d.z;
        it->x378_itemColl.cur_pos = it->x378_itemColl.prev_pos =
            it->x378_itemColl.last_pos = it->pos;
        HSD_JObjSetTranslate(it->entity->hsd_obj, &it->pos);
    }
    worldActorsBefore();
}

static void campaignAfter(void) { worldActorsAfter(); }
