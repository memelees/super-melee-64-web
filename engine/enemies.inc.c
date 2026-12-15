// Adventure's fighter hit capsules feed the native SM64 object behaviors.
// Included by mario.c directly before the move controller. Coordinates and
// radii here are in SM64 units. Body collisions and stomps still run through
// mario_process_interactions, including special bounce and landing actions.
#include <math.h>
#include "object_constants.h"

// Defined in interaction.c but missing from this version's interaction.h.
extern u32 attack_object(struct MarioState *, struct Object *, s32);

enum {
    ADV_HIT_SHOT = 1, ADV_HIT_DOWN = 2, ADV_HIT_GRAB = 16, ADV_HIT_HEAVY = 32
};

// Do not consume a native talk, open, warp, or collection input as an attack.
static int adventure_contact(struct MarioState *m) {
    return m && (m->collidedObjInteractTypes & (INTERACT_TEXT | INTERACT_DOOR |
        INTERACT_WARP_DOOR | INTERACT_WARP | INTERACT_CANNON_BASE | INTERACT_STAR_OR_KEY));
}

// Use the normal held-object update. It chooses light/heavy throws, NPC
// placement, water tosses or Bowser's release with the actual spin velocity.
static int adventure_throw(struct MarioState *m) {
    if (!m || m->playerIndex || !m->heldObj) return 0;
    m->input |= INPUT_B_PRESSED;
    return 1;
}

struct AdventureSweep {
    f32 x, y, z, dx, dy, dz, radius, length2;
};

// Sweep from the prior animation sample to this one, against a cylinder
// centered on the object's hurtbox. Long discontinuities are pose changes.
static int adventure_touch(const struct AdventureSweep *s, const struct Object *obj) {
    f32 height = obj->hurtboxHeight > 0 ? obj->hurtboxHeight : obj->hitboxHeight;
    f32 width = obj->hurtboxRadius > 0 ? obj->hurtboxRadius : obj->hitboxRadius;
    if (!(height > 0 && width > 0)) return 0;
    f32 x = obj->oPosX - s->x, z = obj->oPosZ - s->z;
    f32 y = obj->oPosY - obj->hitboxDownOffset + height * .5f - s->y;
    f32 t = 1.f;
    if (s->length2 > .000001f && s->length2 <= 800.f * 800.f)
        t = fmaxf(0.f, fminf(1.f, (x*s->dx + y*s->dy + z*s->dz) / s->length2));
    x -= t*s->dx;
    z -= t*s->dz;
    f32 r = s->radius + width;
    return x*x + z*z <= r*r && fabsf(y - t*s->dy) <= height * .5f + s->radius;
}

// Bowser's tail anchor sits above the visible tip. Its native trigger tests
// the player's standing height. Use that vertical span for short fighters
// too, while retaining the actual grab's horizontal sweep and active frames.
static int adventure_tail_contact(struct MarioState *m, const struct Object *tail,
                                  struct AdventureSweep sweep) {
    f32 base = tail->oPosY - tail->hitboxDownOffset;
    if (m->pos[1] + m->marioObj->hitboxHeight < base ||
        m->pos[1] > base + tail->hitboxHeight) return 0;
    sweep.y = base + tail->hitboxHeight * .5f;
    sweep.dy = 0;
    sweep.length2 = sweep.dx*sweep.dx + sweep.dz*sweep.dz;
    return adventure_touch(&sweep, tail);
}

// Carry objects with their own behaviors and ownership. The separate tail
// anchor, not Bowser's body, determines whether a grab can reach him.
static int adventure_pickup(struct MarioState *m, struct Object *obj, int tail) {
    struct Object *target = tail ? obj->parentObj : obj;
    if (!target || !(target->activeFlags & ACTIVE_FLAG_ACTIVE) ||
        !(target->oInteractType & INTERACT_GRABBABLE) || target->oHeldState != HELD_FREE ||
        target->oInteractionSubtype & INT_SUBTYPE_NOT_GRABBABLE) return 0;
    if (tail) {
        if (!obj_has_behavior(target, bhvBowser)) return 0;
        // Mirror bowser_tail_anchor_act_0 and the opening cutscene.
        switch (target->oAction) {
            case 4: case 5: case 6: case 19: case 20: return 0;
        }
    } else {
        if (target->oIntangibleTimer != 0 || obj_has_behavior(target, bhvBowser)) return 0;
        // King Bob-omb and other grabbers still counter a frontal approach.
        if (target->oInteractionSubtype & INT_SUBTYPE_GRABS_MARIO) {
            s16 angle = mario_obj_angle_to_object(m, target) + 0x8000 - target->oMoveAngleYaw;
            if (angle >= -0x2aaa && angle <= 0x2aaa) return 0;
        }
    }
    struct Object *previous = m->interactObj;
    u16 input = m->input;
    m->interactObj = target;
    m->input |= INPUT_INTERACT_OBJ_GRABBABLE;
    if (!mario_check_object_grab(m)) {
        m->input = input;
        m->interactObj = previous;
        return 0;
    }
    m->input &= ~(INPUT_INTERACT_OBJ_GRABBABLE | INPUT_B_PRESSED);
    m->collidedObjInteractTypes &= ~INTERACT_GRABBABLE;
    if (tail) {
        target->oIntangibleTimer = 0;
        // act_picking_up_bowser owns the tail pose, held state and sync.
        return 2;
    }
    // This grab has no preceding punch animation. Start the pickup at its
    // commit frame so an unloaded pool slot can never be grabbed later.
    mario_grab_used_object(m);
    if (m->heldObj != target) {
        set_mario_action(m, ACT_IDLE, 0);
        return 0;
    }
    int heavy = (target->oInteractionSubtype & INT_SUBTYPE_GRABS_MARIO) != 0;
    m->actionState = 1;
    m->marioBodyState->grabPos = heavy ? GRAB_POS_HEAVY_OBJ : GRAB_POS_LIGHT_OBJ;
    set_character_animation(m, heavy ? CHAR_ANIM_GRAB_HEAVY_OBJECT : CHAR_ANIM_PICK_UP_LIGHT_OBJ);
    if (target->oSyncID) network_send_object(target);
    return 2;
}

// Several animated hit spheres may overlap the same target. Remember a
// small set of recent sources per object, just as in the native crossover.
struct AdventureVictim {
    const BehaviorScript *behavior;
    u32 sync, sources[8], last;
    u8 cursor, count;
};
static int adventure_first_hit(struct Object *obj, u32 source) {
    static struct AdventureVictim hits[OBJECT_POOL_CAPACITY];
    struct AdventureVictim *v = &hits[obj - gObjectPool];
    if (v->behavior != obj->behavior || v->sync != obj->oSyncID || gGlobalTimer - v->last > 240) {
        v->count = v->cursor = 0;
        v->behavior = obj->behavior;
        v->sync = obj->oSyncID;
    }
    for (int j = 0; j < v->count; j++) if (v->sources[j] == source) return 0;
    v->sources[v->cursor] = source;
    v->cursor = (v->cursor + 1) & 7;
    if (v->count < 8) v->count++;
    v->last = gGlobalTimer;
    return 1;
}

static int adventure_prop_contact(struct MarioState *m, struct Object *obj) {
    // An extended fist can pass over a low box touching the player's body.
    for (int i = 0; i < m->marioObj->numCollidedObjs; i++) {
        if (m->marioObj->collidedObjs[i] != obj) continue;
        s16 angle = mario_obj_angle_to_object(m, obj) - m->faceAngle[1];
        return angle >= -0x2aaa && angle <= 0x2aaa;
    }
    return 0;
}

// source identifies one attack (or an individual projectile) across frames.
// Returns 0 for miss, 1 for hit, 2 for pickup and 3 for a shot blocked by a door.
static int adventure_hit(struct MarioState *m, u32 source, u32 flags, f32 ax, f32 ay, f32 az,
                         f32 bx, f32 by, f32 bz, f32 radius) {
    if (!m || m->playerIndex || !m->marioObj || !m->marioBodyState || !gCurrentArea ||
        !(radius > 0) || !isfinite(radius) || !isfinite(ax+ay+az+bx+by+bz)) return 0;
    int grab = flags & ADV_HIT_GRAB, shot = flags & ADV_HIT_SHOT;
    if (grab && (m->heldObj || m->riddenObj || m->heldByObj || m->freeze ||
        m->action & (ACT_FLAG_AIR | ACT_FLAG_INTANGIBLE | ACT_FLAG_DIVING))) return 0;
    struct AdventureSweep sweep = {ax, ay, az, bx-ax, by-ay, bz-az, radius, 0};
    sweep.length2 = sweep.dx*sweep.dx + sweep.dy*sweep.dy + sweep.dz*sweep.dz;
    const u32 targets = INTERACT_BOUNCE_TOP | INTERACT_BOUNCE_TOP2 | INTERACT_HIT_FROM_BELOW |
        INTERACT_BREAKABLE | INTERACT_BULLY | INTERACT_KOOPA | INTERACT_MR_BLIZZARD |
        INTERACT_GRABBABLE | INTERACT_SPINY_WALKING;
    int hit = 0;
    for (int i = 0; i < OBJECT_POOL_CAPACITY; i++) {
        struct Object *obj = &gObjectPool[i];
        if (!(obj->activeFlags & ACTIVE_FLAG_ACTIVE) || !obj->behavior || obj == m->heldObj ||
            obj == m->riddenObj || obj == m->marioObj) continue;
        u32 type = obj->oInteractType;
        if (type & INTERACT_PLAYER) continue;
        if (grab) {
            int tail = obj_has_behavior(obj, bhvBowserTailAnchor);
            if (!tail && !(type & INTERACT_GRABBABLE)) continue;
            int touched = tail ? adventure_tail_contact(m, obj, sweep) : adventure_touch(&sweep, obj);
            if (touched && adventure_pickup(m, obj, tail)) return 2;
            continue;
        }
        if (shot && (type & (INTERACT_DOOR | INTERACT_WARP_DOOR)) && adventure_touch(&sweep, obj))
            return 3;
        if (!(type & targets) || obj->oIntangibleTimer != 0 ||
            obj->oInteractStatus & (INT_STATUS_WAS_ATTACKED | INT_STATUS_ATTACKED_MARIO)) continue;
        int smallBox = 0;
        if (type & INTERACT_GRABBABLE) {
            // Friendly creatures, scripted grabs and boss throws have their
            // own rules. Attacks must not replace those interactions.
            if (obj->oHeldState != HELD_FREE || obj->oInteractionSubtype & INT_SUBTYPE_HOLDABLE_NPC)
                continue;
            smallBox = obj_has_behavior(obj, bhvBreakableBoxSmall);
            if (!smallBox && !(obj->oInteractionSubtype & INT_SUBTYPE_KICKABLE)) continue;
        }
        if (!adventure_touch(&sweep, obj) &&
            (shot || !(smallBox || type & INTERACT_BREAKABLE) || !adventure_prop_contact(m, obj))) continue;
        if (!adventure_first_hit(obj, source)) continue;
        int attack = (flags & (ADV_HIT_DOWN | ADV_HIT_HEAVY)) ? INT_GROUND_POUND :
                     shot ? INT_FAST_ATTACK_OR_SHELL : INT_PUNCH;
        if (smallBox || (type & INTERACT_GRABBABLE)) attack = INT_KICK;
        attack_object(m, obj, attack);
        // The small crate checks this extra bit to break and spawn its coins.
        if (smallBox) obj->oInteractStatus |= INT_STATUS_STOP_RIDING;
        obj->oMoveAngleYaw = shot && (sweep.dx || sweep.dz) ?
            atan2s(sweep.dz, sweep.dx) : mario_obj_angle_to_object(m, obj);
        if (type & INTERACT_BULLY && obj->hitboxRadius > 0)
            obj->oForwardVel = 3392.f / obj->hitboxRadius;
        if (!hit) {
            play_sound(SOUND_ACTION_HIT_2, obj->header.gfx.cameraToObject);
            if (!shot) set_mario_particle_flags(m, PARTICLE_TRIANGLE, FALSE);
        }
        hit = 1;
        if (shot) break;
    }
    return hit;
}
