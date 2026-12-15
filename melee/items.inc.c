/* SPDX-License-Identifier: GPL-3.0-or-later
 * The course owns uncollected drops. On a successful claim, insert an
 * ordinary common item in the active scene for the pickup animation. */
#include <melee/ft/kinds/ftCommon/ftpickupitem.h>
#include <sysdolphin/baselib/dobj.h>
#include <melee/gr/ground.h>
#include <melee/it/it_3F14.h>
#include <melee/it/itspawn.h>

// The regular match builds these tables when it starts its random drop
// scheduler. Adventure schedules drops online, but a container still needs
// both native tables. An empty table cannot be searched by bisectValue.
static int containerTables(void) {
    if (!it_804A0E60.size) it_8026CF04();
    if (!it_804A0E50.size) {
        s32 fallback[It_Kind_Common_End];
        for (unsigned i=0; i<It_Kind_Common_End; ++i) fallback[i]=1;
        s32 *weights = Ground_801C2AD8();
        if (!weights) weights = fallback;
        u64 all = (1ULL << (It_Kind_Common_End - It_Kind_Container_End))-1;
        it_8026CA4C(&it_804A0E50, weights, all, It_Kind_Container_End, 1);
        if (!it_804A0E50.x8) {
            weights = fallback;
            it_8026CA4C(&it_804A0E50, weights, all, It_Kind_Container_End, 1);
        }
        it_8026CD50(weights, all, 1);
    }
    return it_804A0E60.size && it_804A0E50.size;
}

static int canCollect(Fighter *fp) {
    if (!fp || fp->item_gobj || fp->x1978 || fp->victim_gobj || fp->input_disabled ||
        fp->is_sleeping || fp->ground_or_air != GA_Ground ||
        smb_native_grab_remote_controlled(fp))
        return 0;
    int m = fp->motion_id;
    return m == ftCo_MS_Wait || (m >= ftCo_MS_WalkSlow && m <= ftCo_MS_RunBrake)
        || m == ftCo_MS_SquatWait || m == ftCo_MS_Landing;
}

static int reusable(unsigned kind) {
    return (kind>=It_Kind_Bat && kind<=It_Kind_Parasol) ||
           kind==It_Kind_L_Gun ||
           (kind>=It_Kind_S_Scope && kind<=It_Kind_F_Flower);
}

static int resting(Item *it) {
    return reusable(it->kind) && it->msid==0 && !it->xDC8_word.flags.x13 &&
           Item_IsGrabbable(it->entity);
}

// A landed, idle implement can go back to the shared course. Resolve
// the native serial locally so a network packet cannot supply a pointer.
int battleSettle(unsigned target) {
    for (unsigned i=0; i<256; ++i) {
        unsigned serial;
        float x,z;
        Item *it = browser_item(i,&serial,&x,&z);
        if (!it || serial!=target || !resting(it)) continue;
        int ammo = it->xD4C;
        Item_8026A8EC(it->entity);
        return ammo<0 || ammo>=65535 ? 0 : ammo+1;
    }
    return -1;
}

int battlePickup(int kind, int ammo) {
    HSD_GObj *actor = Player_GetEntity(0);
    if (!actor || kind < 0 || kind >= It_Kind_Common_End)
        return 0;
    Fighter *fp = actor->user_data;
    if (!canCollect(fp)) return 0;
    if (kind < It_Kind_Container_End && !containerTables()) return 0;
    SpawnItem spawn = {0};
    spawn.kind = kind;
    spawn.prev_pos = spawn.pos = fp->cur_pos;
    spawn.x44_flag.x0.b0 = 1;
    spawn.facing_dir = fp->facing_dir;
    HSD_GObj *item = Item_80268B5C(&spawn);
    if (!item) return 0;
    Item *created = item->user_data;
    // Zero means a new drop. A transferred item can only lose uses.
    if (reusable(kind) && ammo>0 && ammo-1<created->xD4C)
        created->xD4C=ammo-1;
    // The grounded spawn searches the original stage in two dimensions.
    // Restore the contacting fighter's position on the course plane.
    created->pos.x = fp->cur_pos.x;
    created->pos.z = fp->cur_pos.z;
    created->x378_itemColl.cur_pos = created->x378_itemColl.prev_pos =
        created->x378_itemColl.last_pos = created->pos;
    HSD_JObjSetTranslate(item->hsd_obj, &created->pos);
    if (kind == It_Kind_Star || kind == It_Kind_Kinoko || kind == It_Kind_DKinoko) {
        // The shared drop has already registered a body contact. Run
        // Melee's own touch handler before the item starts moving away.
        Item *it = item->user_data;
        ftColl_80077C60(it, &it->x5D4_hitboxes[0].hit, fp, NULL);
        return 1;
    }
    if (ftpickupitem_80094790(actor)) return 1;
    // Containers cannot be grabbed on their spawn tick. The native
    // HeavyGet animation searches again when the hands reach the box.
    if (kind==It_Kind_Box || kind==It_Kind_Taru ||
        kind==It_Kind_Kusudama || kind==It_Kind_TaruCann)
        ftpickupitem_80094694(actor, ftCo_MS_HeavyGet, false);
    return 1;
}

/* The first 32 drawing objects use one visibility mask. Traverse the
 * authored joint order, following the same order as the archive reader. */
static void itemDrawMask(HSD_JObj *root, unsigned *index, unsigned *bits) {
    for (HSD_JObj *j=root; j && *index<32; j=j->next) {
        for (HSD_DObj *d=HSD_JObjGetDObj(j); d && *index<32; d=d->next) {
            if ((j->flags & JOBJ_HIDDEN) || (d->flags & DOBJ_HIDDEN))
                *bits |= 1u << *index;
            ++*index;
        }
        if (j->child) itemDrawMask(j->child,index,bits);
    }
}

/* Attached objects inherit the fighter bone in native space. The
 * item position is an independent collision origin until the throw. */
static void heldPose(Item *it, Vec3 origin, float *row) {
    if (!ftLib_IsFighter(it->owner)) return;
    HSD_JObj *hand = ftLib_GetPartJObj(it->owner, it->xDC4);
    if (!hand) return;
    MtxPtr m = HSD_JObjGetMtxPtr(hand);
    row[2] = m[0][3]-origin.x;
    row[3] = m[1][3]-origin.y;
    row[4] = m[2][3]-origin.z;
    // HSD composes Z, Y, X. Extract the rotation from the normalized
    // basis, independent of the scale of the fighter and its hand.
    row[7] = atan2f(m[2][1],m[2][2]);
    row[8] = atan2f(-m[2][0],hypotf(m[0][0],m[1][0]));
    row[9] = atan2f(m[1][0],m[0][0]);
}

// An item can outlive the owner pointer, for example after a throw. Track
// ownership by serial so a recycled item cell never inherits an old tag.
static unsigned campaign_serial[256];
static unsigned char campaign_article[256];

static int campaignArticle(Item *it, unsigned index, unsigned serial) {
    if (campaign_serial[index] != serial) {
        campaign_serial[index] = serial;
        campaign_article[index] = 0;
    }
    if (it->owner && ftLib_IsFighter(it->owner))
        campaign_article[index] = ((Fighter *)it->owner->user_data)->player_idx != 0;
    return campaign_article[index];
}

static void campaignSetArticle(Item *it, int bot) {
    for (unsigned i = 0; i < 256; ++i) {
        unsigned serial;
        float lx, lz;
        if (browser_item(i, &serial, &lx, &lz) != it) continue;
        campaign_serial[i] = serial;
        campaign_article[i] = bot;
        break;
    }
}

static float *itemList(int bots) {
    static float lists[2][8+20*64];
    float *list = lists[bots];
    HSD_GObj *actor = Player_GetEntity(0);
    int absolute = (world_ready && !campaign_mode) || bots;
    if (!actor && !absolute) return NULL;
    Vec3 origin = {0};
    memset(list,0,8*sizeof(float));
    if (!absolute) {
        Fighter *fp = actor->user_data;
        list[0] = list[5] = 0;
        list[1] = canCollect(fp);
        list[2] = fp->item_gobj ? (int)((Item*)fp->item_gobj->user_data)->kind : -1;
        list[3] = fp->is_metal | (fp->x2226_b4 << 1);
        list[4] = fp->x34_scale.y;
        origin = fp->cur_pos;
    }
    if (bots)
        origin = (Vec3){-campaign_offset.x, -campaign_offset.y, -campaign_offset.z};
    unsigned limit = absolute ? 64 : 8;
    for (unsigned i=0; i<256 && list[0]<limit; i++) {
        unsigned serial;
        float x,z;
        Item *it = browser_item(i,&serial,&x,&z);
        if (!it || (campaign_mode && campaignArticle(it,i,serial) != bots)) continue;
        float *row = list + 8 + 20*(int)list[0]++;
        memset(row,0,sizeof(float)*20);
        if (resting(it)) list[5] = serial;
        row[0] = serial;
        row[1] = it->kind;
        row[2] = it->pos.x - origin.x;
        row[3] = it->pos.y - origin.y;
        row[4] = it->pos.z - origin.z;
        row[5] = it->anim_id;
        row[6] = it->x5CC_currentAnimFrame;
        if (it->kind == It_Kind_Peach_Turnip && !it->anim_id)
            row[6] = it->xDD4_itemVar.peachturnip.xDD8 & 7;
        if (it->kind == It_Kind_Foods) row[6] = it->xDD4_itemVar.foods.x0;
        HSD_JObj *model = it->entity->hsd_obj;
        if (model) {
            memcpy(row+7,&model->rotate,3*sizeof(float));
            memcpy(row+10,&model->scale,3*sizeof(float));
            unsigned index=0, hidden=0;
            itemDrawMask(model,&index,&hidden);
            row[13] = hidden & 65535;
            row[14] = hidden >> 16;
        }
        row[15] = it->xDC8_word.flags.x13;
        if (row[15]) heldPose(it,origin,row);
        else row[8] = m3d_ItemWorldYaw(it, row[8]);
        if (absolute && it->owner && ftLib_IsFighter(it->owner)) {
            Fighter *owner = it->owner->user_data;
            row[15] += 2 * (1 + owner->player_idx);
        }
        row[16] = it->msid;
        row[17] = x*it->x40_vel.x;
        row[18] = it->x40_vel.y;
        row[19] = z*it->x40_vel.x;
    }
    return list;
}


float *battleItems(void) { return itemList(0); }
float *campaignItems(void) { return campaign_mode ? itemList(1) : NULL; }
