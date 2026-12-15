/*
 * Included in CoopDX rendering_graph_node.c. Keep the original scene graph
 * traversal (animation, shadows, hand positions and carried items), replacing
 * only the player mesh. Reuse the two camera-relative root matrices from the
 * simulation and the game's interpolated camera for each displayed frame.
 */
#include <emscripten.h>
#include "pc/network/network.h"
#include "game/player_palette.h"

extern u8 sTransitionColorFadeCount[4];

enum AdventurePose {
    AD_IDLE, AD_RUN, AD_JUMP, AD_FALL, AD_HIT, AD_ATTACK, AD_SPECIAL,
    AD_SHIELD, AD_DODGE, AD_GRAB, AD_HELD, AD_THROW, AD_HOLD, AD_SWIM, AD_FLY, AD_DIVE
};

struct AdventurePlayer {
    f32 slot, first, second, costume, pose, direction, opacity, speed;
    Mat4 transform;
};
struct AdventureView {
    Mat4 projection;
    f32 tick, fade, count, reserved;
    struct AdventurePlayer players[MAX_PLAYERS];
};
static struct AdventureView adventureView;
static struct {
    Mtx previous, current;
    struct GraphNodeObject *object;
} adventureRoots[MAX_PLAYERS];
static s32 adventureCount;
static bool adventureEnabled;
static u8 adventureIdentity[3];

// Cache by costume so the texture cache never shows the previous stock.
static u8 stockImages[256][512] __attribute__((aligned(8)));
static int stockIds[256], stockCount;
const u8 *adventureStock;
static void adventure_stock(int first, int second, int color) {
    int id = (first << 16) | (second << 8) | color;
    adventureStock = NULL;
    for (int i = 0; i < stockCount; ++i) {
        if (stockIds[i] == id) {
            adventureStock = stockImages[i];
            return;
        }
    }
    if (stockCount >= 256) return;
    int present = EM_ASM_INT({
        var stock = window.adventureOptions.stock;
        var bytes = stock && stock(String.fromCharCode($0, $1), $2);
        if (!bytes || bytes.length !== 512) return 0;
        HEAPU8.set(bytes, $3);
        return 1;
    }, first, second, color, stockImages[stockCount]);
    if (present) {
        adventureStock = stockImages[stockCount];
        stockIds[stockCount++] = id;
    }
}

// CoopDX includes a palette in both the initial handshake and a live player
// settings update. The replaced player's emblem color can carry our identity
// without changing the network packet layout or adding text to nicknames.
EMSCRIPTEN_KEEPALIVE
void adventure_set_fighter(int first, int second, int color) {
    if (first < 'A' || first > 'Z' || second < 'a' || second > 'z' || color < 0 || color > 7) return;
    adventure_stock(first, second, color);
    adventureIdentity[0] = (u8)first;
    adventureIdentity[1] = (u8)second;
    adventureIdentity[2] = (u8)(224 + color);
    memcpy(configPlayerPalette.parts[EMBLEM], adventureIdentity, 3);
    if (gNetworkPlayerLocal && gNetworkPlayerLocal->connected) {
        memcpy(gNetworkPlayerLocal->palette.parts[EMBLEM], adventureIdentity, 3);
        memcpy(gNetworkPlayerLocal->overridePalette.parts[EMBLEM], adventureIdentity, 3);
        if (gNetworkType != NT_NONE) network_send_player_settings();
    }
}

static void adventure_begin(void) {
    adventureCount = 0;
    adventureView.reserved = 0;
    adventureEnabled = EM_ASM_INT({
        try { return typeof window.parent.__sm64FighterFrame === 'function' ? 1 : 0; }
        catch (e) { return 0; }
    });
}

// Most native actions persist across multiple animation frames. Classification
// uses the engine's named flags, with individual overrides for special moves.
static enum AdventurePose adventure_pose(struct MarioState *m, f32 *direction) {
    *direction = 0;
    switch (m->action) {
        case ACT_PUNCHING: case ACT_MOVE_PUNCHING: case ACT_WATER_PUNCH:
            if (m->actionArg >= 9) *direction = 2;
            return AD_ATTACK;
        case ACT_JUMP_KICK: *direction = 2; return AD_ATTACK;
        case ACT_SLIDE_KICK: case ACT_SLIDE_KICK_SLIDE: *direction = -1; return AD_ATTACK;
        case ACT_GROUND_POUND: case ACT_GROUND_POUND_LAND: *direction = -1; return AD_SPECIAL;
        case ACT_DIVE: case ACT_DIVE_SLIDE: case ACT_STOMACH_SLIDE: return AD_DIVE;
        case ACT_SHOT_FROM_CANNON: case ACT_FLYING: return AD_FLY;
        case ACT_PICKING_UP: case ACT_DIVE_PICKING_UP: case ACT_PICKING_UP_BOWSER: return AD_GRAB;
        case ACT_GRABBED: return AD_HELD;
        case ACT_HOLDING_BOWSER: return AD_HOLD;
        case ACT_RELEASING_BOWSER: case ACT_WATER_THROW: return AD_THROW;
        case ACT_CROUCHING: case ACT_START_CROUCHING: case ACT_CRAWLING:
        case ACT_CROUCH_SLIDE: case ACT_BUTT_SLIDE: case ACT_RIDING_SHELL_GROUND: return AD_SHIELD;
        case ACT_FORWARD_ROLLOUT: case ACT_BACKWARD_ROLLOUT: return AD_DODGE;
        case ACT_STAR_DANCE_EXIT: case ACT_STAR_DANCE_NO_EXIT: case ACT_STAR_DANCE_WATER:
            return m->actionTimer < 12 ? AD_JUMP : AD_IDLE;
        case ACT_PUSHING_DOOR: case ACT_PULLING_DOOR: case ACT_ENTERING_STAR_DOOR:
        case ACT_WARP_DOOR_SPAWN: case ACT_CLIMBING_POLE: return AD_RUN;
        default: break;
    }
    if (m->action & ACT_FLAG_THROWING) return AD_THROW;
    if (m->action & ACT_FLAG_INVULNERABLE) return AD_HIT;
    if (m->heldObj || (m->action & (ACT_FLAG_HANGING | ACT_FLAG_ON_POLE))) return AD_HOLD;
    if (m->action & ACT_FLAG_SWIMMING) return AD_SWIM;
    if (m->action & ACT_FLAG_AIR) return m->vel[1] > 0 ? AD_JUMP : AD_FALL;
    if ((m->action & ACT_FLAG_MOVING) && fabsf(m->forwardVel) > 0.4f) return AD_RUN;
    return AD_IDLE;
}

static void adventure_object(struct Object *node) {
    if (!adventureEnabled || !gCurMarioBodyState || !gCurGraphNodeCamera ||
        !gCurGraphNodeCamera->matrixPtr || !gCurGraphNodeCamera->matrixPtrPrev ||
        adventureCount >= MAX_PLAYERS) return;
    struct MarioState *m = get_mario_state_from_object(node);
    if (!m || m->marioObj != node || m->playerIndex >= MAX_PLAYERS) return;

    int slot = m->playerIndex;
    struct NetworkPlayer *np = &gNetworkPlayers[slot];
    int i = adventureCount++;
    adventureRoots[i].object = &node->header.gfx;
    struct AdventurePlayer *p = &adventureView.players[i];
    p->slot = slot;
    if (m->flags & MARIO_METAL_CAP) adventureView.reserved += (1u << slot);
    p->pose = adventure_pose(m, &p->direction);
    p->speed = fabsf(m->forwardVel);
    p->opacity = (m->flags & MARIO_VANISH_CAP) ? 0.58f : 1.f;
    if (m->flags & MARIO_TELEPORTING) p->opacity *= m->fadeWarpOpacity / 255.f;
    if (slot) p->opacity *= MIN(1.f, np->fadeOpacity / 32.f);
    if ((!slot && get_first_person_enabled()) || m->action == ACT_DISAPPEARED ||
        m->action == ACT_IN_CANNON || (slot && !np->connected)) p->opacity = 0;

    // Strip today's and the previous tick's cameras. Interpolation must
    // happen in world space, even if Lakitu is orbiting a stationary player.
    Mat4 inverse;
    mtxf_inverse(inverse, *gCurGraphNodeCamera->matrixPtr);
    mtxf_mul(adventureRoots[i].current.m, gMatStack[gMatStackIndex], inverse);
    mtxf_inverse(inverse, *gCurGraphNodeCamera->matrixPtrPrev);
    mtxf_mul(adventureRoots[i].previous.m, gMatStackPrev[gMatStackIndex], inverse);
}

static bool adventure_hide(void *list) {
    if (!gCurGraphNodeObject || !adventureCount || gCurGraphNodeHeldObject) return false;
    if (gShadowInterpCurrent && gShadowInterpCurrent->gfx == list) return false;
    return adventureRoots[adventureCount - 1].object == gCurGraphNodeObject;
}

static void adventure_draw(f32 delta, Mtx *camera) {
    if (!adventureEnabled) return;
    int count = (camera && sPerspectiveNode && sPerspectiveMtx && sCameraNode &&
                 !gWarpTransition.pauseRendering) ? adventureCount : 0;
    adventureView.tick = gGlobalTimer + delta;
    adventureView.fade = 1.f;
    adventureView.count = count;
    if (gWarpTransition.isActive && gWarpTransition.time > 1) {
        f32 f = MIN(1.f, (sTransitionColorFadeCount[0] + delta) / gWarpTransition.time);
        adventureView.fade = (gWarpTransition.type & 1) ? 1.f - f : f;
    }
    if (count) {
        EM_ASM({
            window.parent.__sm64Camera = HEAPF32.subarray($0 >>> 2, ($0 >>> 2) + 16);
        }, camera);
        Mat4 roll;
        mtxf_rotate_xy(roll, sCameraNode->rollScreen);
        mtxf_mul(adventureView.projection, roll, sPerspectiveMtx->m);
        for (int j = 0; j < 4; j++)
            adventureView.projection[j][0] *= gfx_current_dimensions.x_adjust_ratio;
    }
    for (int i = 0; i < count; i++) {
        struct AdventurePlayer *p = &adventureView.players[i];
        const u8 *id = p->slot ? gNetworkPlayers[(int)p->slot].palette.parts[EMBLEM] : adventureIdentity;
        p->first = id[0];
        p->second = id[1];
        p->costume = (int)id[2] - 224;
        EM_ASM({
            var pose=window.parent.__sm64Pose;
            var move=pose && pose($0);
            if(move && move.pose >= 16 && move.pose <= 52) {
                var i = $1 >>> 2;
                HEAPF32[i+4] = move.pose;
                HEAPF32[i+5] = move.direction;
                HEAPF32[i+7] = move.frame + 2 * $2;
            }
        }, (int)p->slot, p, delta);
        Mtx *from = &adventureRoots[i].previous;
        Mtx *to = &adventureRoots[i].current;
        // Avoid collapsing the model for one frame on a 180 degree turn.
        detect_and_skip_mtx_interpolation(&to, &from);
        Mtx root;
        delta_interpolate_mtx(&root, from, to, delta);
        mtxf_mul(p->transform, root.m, camera->m);
    }
}

void adventure_present(float *depth, int size) {
    if (!adventureEnabled) return;
    int count = (int)adventureView.count;
    EM_ASM({
        var draw = window.parent.__sm64FighterFrame;
        if (draw) draw(HEAPF32.subarray($0 >>> 2, ($0 >>> 2) + 20 + 24 * $1), HEAPF32.subarray($2 >>> 2, ($2 >>> 2) + $3));
    }, &adventureView, count, depth, size);
}
