/* SPDX-License-Identifier: GPL-3.0-or-later
 * These visuals belong to a fighter's existing slot. A partner's coordinates
 * are relative to the leader, so recentering the course cannot split them. */
static float companion[16];
static unsigned spit_tick[32], spit_serial[32];
static Vec3 spit_origin[32], spit_lane[32];

void web_spit_release(Fighter *victim, Fighter *catcher)
{
    unsigned slot = catcher->player_idx;
    if (slot >= 32 || catcher->is_sub_fighter) return;
    float x = 1, z = 0;
    m3d_GetLane(catcher, &x, &z);
    spit_origin[slot] = victim->cur_pos;
    spit_lane[slot] = (Vec3){ x * catcher->facing_dir, 0, z * catcher->facing_dir };
    spit_tick[slot] = ticks;
    spit_serial[slot] = spit_serial[slot] % 65535 + 1;
}

float *battleCompanion(unsigned slot)
{
    memset(companion, 0, sizeof companion);
    if (slot >= 32) return companion;
    HSD_GObj *obj = Player_GetEntity(slot);
    if (!obj) return companion;
    Fighter *lead = obj->user_data;
    /* Game & Watch swaps silhouettes and props in the native action
     * scripts. Publish their visibility, never the mesh or materials. */
    if (lead->kind == Ft_Kind_GameWatch && lead->dobj_list.count <= 128) {
        SmbFighterModel model;
        smb_native_remote_model(lead, &model);
        companion[0] = lead->dobj_list.count;
        for (unsigned i = 0; i < 8; ++i)
            companion[i + 1] = (model.dobj_hidden[i / 2] >> ((i % 2) * 16)) & 65535;
    }
    if (lead->kind == Ft_Kind_Kirby) {
        unsigned kind = lead->u.kb.hat.kind;
        if (kind != Ft_Kind_Kirby && kind < 27 && (!lead->u.kb.hat.jobj || lead->x2225_b2))
            companion[0] = kind + 1;
    }
    if (lead->kind == 38 && spit_serial[slot] && ticks - spit_tick[slot] < 18) {
        companion[11] = spit_serial[slot];
        companion[12] = (float)(ticks - spit_tick[slot]);
        companion[13] = spit_origin[slot].y - lead->cur_pos.y;
        companion[14] = atan2f(spit_lane[slot].x, spit_lane[slot].z);
    }
    if (lead->kind != Ft_Kind_Popo) return companion;
    HSD_GObj *other = Player_GetEntityAtIndex(slot, 1);
    if (!other || other == obj) return companion;
    Fighter *fp = other->user_data;
    if (fp->is_sleeping || fp->kind != Ft_Kind_Nana) return companion;
    float x = 1, z = 0;
    m3d_GetLane(fp, &x, &z);
    companion[1] = 1 + (fp->ground_or_air == 0 ? 2 : 0) +
        (ftLib_IsShielding(other) || fp->motion_id == ftCo_MS_GuardReflect ? 4 : 0);
    companion[2] = fp->cur_pos.x - lead->cur_pos.x;
    companion[3] = fp->cur_pos.y - lead->cur_pos.y;
    companion[4] = fp->cur_pos.z - lead->cur_pos.z;
    companion[5] = atan2f(x * fp->facing_dir, z * fp->facing_dir);
    companion[6] = fp->anim_id;
    companion[7] = fp->cur_anim_frame;
    companion[8] = fp->motion_id;
    companion[9] = fp->dmg.x1830_percent;
    return companion;
}
