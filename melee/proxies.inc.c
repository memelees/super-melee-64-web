/* SPDX-License-Identifier: GPL-3.0-or-later
 * Native combat partners. The browser renders the network pose separately. */
#include <melee/ft/fighter.h>
#include <melee/ft/ftanim.h>
#include <melee/ft/ftcolanim.h>
#include <melee/ft/ftdata.h>
#include <melee/ft/ftmetal.h>
#include <melee/ft/ftparts.h>
#include <melee/ft/ft_0C88.h>
#include <pc/m3d_akaneia.h>
#include <sysdolphin/baselib/dobj.h>

static unsigned smb_embed_costumes(unsigned character) {
    if (character >= 34 && character <= 40)
        return m3d_akaneia_enabled() ? m3d_akaneia_costume_count(character - 1) : 0;
    if (character > 25)
        return 0;
    int kind = Player_800325C8(character, false);
    return CostumeListsForeachCharacter[kind].numCostumes;
}

/* Shield visuals are owned by the renderer. The receiver resolves actual hits. */
static void smb_native_remote_shield(unsigned seat, unsigned sub, int shielding) {
    (void)seat;
    (void)sub;
    (void)shielding;
}

#include "smb/web_remote.inc"

/* Seats 4..18 are peers 1..15. Local coordinates are in the fighter scene,
 * before the final SM64 world-space conversion by the owner. */
static int web_proxy(unsigned seat, int character, int costume, const SmbFighterState *pose,
                     const SmbFighterState *partner) {
    if (seat < 4 || seat > 18)
        return -1;
    if (!pose)
        return remote_active[seat] ? smb_native_remote_apply(seat, NULL, 0) : 0;
    if (character == CKind_Zelda && pose->kind == Ft_Kind_Seak)
        character = CKind_Seak;
    else if (character == CKind_Seak && pose->kind == Ft_Kind_Zelda)
        character = CKind_Zelda;
    unsigned choices = smb_embed_costumes(character);
    if (!choices || pose->kind != (unsigned)Player_800325C8(character, false))
        return -2;

    SmbRemote remote = {0};
    remote.version = SMB_MAGIC;
    remote.character = character;
    remote.kind = pose->kind;
    remote.costume = (unsigned)costume < choices ? costume : 0;
    remote.grounded = !!pose->grounded;
    remote.percent = pose->percent;
    remote.caps = pose->caps & 3; /* Metal and Vanish Caps only. */
    /* Never allow a network pose to request arbitrary motion entry on the
     * proxy. During a grab, the local paired callbacks take over its motion. */
    remote.motion = remote.grounded ? ftCo_MS_Wait : ftCo_MS_Fall;
    memcpy(remote.position, pose->position, sizeof remote.position);
    memcpy(remote.velocity, pose->velocity, sizeof remote.velocity);
    memcpy(remote.facing, pose->facing, sizeof remote.facing);
    if (partner && pose->kind == Ft_Kind_Popo) {
        remote.partner_active = 1;
        remote.partner = *partner;
        remote.partner.motion = partner->grounded ? ftCo_MS_Wait : ftCo_MS_Fall;
        remote.partner.caps = remote.caps;
    }
    /* Sonic's 3D homing search and other native helpers filter allies. */
    HSD_GObj *local = Player_GetEntity(0);
    if (!local)
        return -3;
    if (campaign_mode && !remote_active[seat]) {
        worldRemove(seat);
        world_data[seat][0] = 0;
        campaign_net_percent[seat] = 0;
    }
    return smb_native_remote_apply(seat, &remote, !((Fighter *)local->user_data)->team);
}
