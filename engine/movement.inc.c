// The fighter owns ordinary ground and air motion. Give the host its
// normal actions for doors, warps, hazards, cutscenes and held objects.
#include <emscripten.h>
#include "enemies.inc.h"
extern s32 lava_boost_on_wall(struct MarioState *);

static struct {
    float x, y, z, yaw, intended, stick, grounded, vx, vy, vz;
    float playable, level, area, coins, lives, health, wallX, wallZ, tick;
    float control, defense, pound, jump, relocate, vanish, nativeHurt, floorY, act;
    float cameraYaw, stickX, stickY;
} fighterStep;
static float adventureIncoming;
static int adventureWall;
static int adventurePound;
static bool adventureControl;
static u32 adventureAction;

EMSCRIPTEN_KEEPALIVE
float adventure_floor(float x, float y, float z) {
    struct Surface *floor;
    return find_floor(x,y,z,&floor);
}

// Query the same static and moving course geometry used by the camera.
// Keep the ray length bounded, including when a target is a remote player.
EMSCRIPTEN_KEEPALIVE
int adventure_blocked(float ax, float ay, float az, float bx, float by, float bz) {
    Vec3f start = {ax,ay,az}, dir = {bx-ax,by-ay,bz-az}, point;
    float d = vec3f_length(dir);
    if (!isfinite(d) || d > 6000.f) return 1;
    if (d < .01f) return 0;
    struct Surface *surface;
    find_surface_on_ray(start,dir,&surface,point,3.f);
    return surface != NULL;
}

EMSCRIPTEN_KEEPALIVE
int adventure_strike(int source, int flags, float ax, float ay, float az,
    float bx, float by, float bz, float radius) {
    struct MarioState *m = gMarioState;
    if (!m || m->playerIndex || !m->floor || m->freeze) return 0;
    if (!isfinite(ax+ay+az+bx+by+bz+radius) || radius < 1 || radius > 600) return 0;
    return adventure_hit(m, source, flags, ax, ay, az, bx, by, bz, radius);
}

// Only queried on the targeting frame of a homing attack.
EMSCRIPTEN_KEEPALIVE
const float *adventure_enemy(float yaw) {
    static float result[3];
    struct MarioState *m = gMarioState;
    if (!m || !gCurrentArea) return NULL;
    float limit = 1000.f * 1000.f;
    const float sx = sinf(yaw), sz = cosf(yaw);
    const float *best = NULL;
    for (int i = 0; i < OBJECT_POOL_CAPACITY; i++) {
        struct Object *o = &gObjectPool[i];
        if (!(o->activeFlags & ACTIVE_FLAG_ACTIVE) || !o->behavior || o->oIntangibleTimer ||
            !(o->oInteractType & (INTERACT_BOUNCE_TOP | INTERACT_BOUNCE_TOP2 | INTERACT_BULLY |
                INTERACT_KOOPA | INTERACT_MR_BLIZZARD | INTERACT_SPINY_WALKING))) continue;
        float dx=o->oPosX-m->pos[0], dy=o->oPosY-m->pos[1], dz=o->oPosZ-m->pos[2];
        float len=dx*dx+dz*dz;
        if (len+dy*dy>=limit || sx*dx+sz*dz<.32f*sqrtf(len)) continue;
        limit=len+dy*dy;
        vec3f_set(result,o->oPosX,o->oPosY,o->oPosZ);
        best=result;
    }
    return best;
}

static int adventure_free(struct MarioState *m) {
    if (!m->floor || m->health < 0x100 || m->freeze || m->heldObj || m->riddenObj ||
        m->heldByObj || m->squishTimer || sCurrPlayMode != PLAY_MODE_NORMAL ||
        (m->input & (INPUT_FIRST_PERSON | INPUT_SQUISHED)) || m->pos[1] < m->waterLevel - 90 ||
        m->quicksandDepth > 1 || (m->flags & MARIO_WING_CAP) || gWarpTransition.isActive) return 0;
    switch (m->action) {
        case ACT_IDLE: case ACT_WALKING: case ACT_BRAKING: case ACT_BRAKING_STOP:
        case ACT_FINISH_TURNING_AROUND: case ACT_TURNING_AROUND:
        case ACT_JUMP: case ACT_DOUBLE_JUMP: case ACT_TRIPLE_JUMP:
        case ACT_FREEFALL: case ACT_JUMP_LAND: case ACT_FREEFALL_LAND:
        case ACT_JUMP_LAND_STOP: case ACT_FREEFALL_LAND_STOP:
        case ACT_START_CROUCHING: case ACT_CROUCHING: case ACT_STOP_CROUCHING:
        case ACT_JUMP_KICK: case ACT_BACKFLIP: case ACT_LONG_JUMP:
        case ACT_SIDE_FLIP: case ACT_WALL_KICK_AIR:
            break;
        case ACT_GROUND_POUND_LAND: if (!adventurePound) return 0; break;
        default: return 0;
    }
    // Keep scripted slides, conveyors, wind and steep floors in the host.
    if (m->floor->type == SURFACE_HORIZONTAL_WIND || m->floor->type == SURFACE_VERTICAL_WIND ||
        m->floor->type == SURFACE_BURNING || m->floor->type == SURFACE_INSTANT_QUICKSAND ||
        (!(m->action & ACT_FLAG_AIR) && (m->floor->normal.y < .61f ||
           ((m->input & INPUT_ABOVE_SLIDE) && mario_floor_is_slippery(m))))) return 0;
    if (adventure_contact(m) && (m->input & INPUT_B_PRESSED)) return 0;
    return 1;
}

static void adventure_movement(struct MarioState *m) {
    if (m->playerIndex) return;
    adventureControl = false;
    if (m->heldObj && (m->input & INPUT_B_PRESSED)) adventure_throw(m);
    int free = adventure_free(m);
    adventureAction = m->action;
    adventureIncoming = m->vel[1];
    fighterStep = (__typeof__(fighterStep)){
        m->pos[0], m->pos[1], m->pos[2], m->faceAngle[1] * (3.14159265f / 32768),
        m->intendedYaw * (3.14159265f / 32768), m->controller->stickMag / 64.f,
        !(m->action & ACT_FLAG_AIR), m->vel[0], m->vel[1], m->vel[2],
        free, gCurrLevelNum, gCurrAreaIndex, m->numCoins, m->numLives, m->health,
        adventureWall && m->wall ? m->wall->normal.x : 0,
        adventureWall && m->wall ? m->wall->normal.z : 0, gGlobalTimer,
        0,0,0,0,0, !!(m->flags & MARIO_VANISH_CAP), m->hurtCounter, m->floorHeight, gCurrActStarNum,
        (m->controller->stickMag ? (s16)(m->intendedYaw - atan2s(-m->controller->stickY,m->controller->stickX))
                                 : m->area->camera->yaw) * (3.14159265f / 32768),
        m->controller->stickX / 64.f, m->controller->stickY / 64.f
    };
    adventureWall = 0;
    if (adventurePound) adventurePound--;
    EM_ASM({
        var tick=window.parent.__sm64Fight;
        if(tick) tick(HEAPF32.subarray($0 >>> 2, ($0 + $1) >>> 2), Module._adventure_strike, Module._adventure_floor,
            function(yaw) {
                var i=Module._adventure_enemy(yaw) >>> 2;
                return i ? {x:HEAPF32[i], y:HEAPF32[i+1], z:HEAPF32[i+2]} : null;
            }, Module._adventure_blocked);
    }, &fighterStep, sizeof(fighterStep));
    if (!free || !fighterStep.control || m->heldObj || m->action != adventureAction) return;
    if (!isfinite(fighterStep.vx+fighterStep.vy+fighterStep.vz+fighterStep.yaw)) return;
    if (fighterStep.control == 2 && (m->action & ACT_FLAG_AIR)) {
        set_mario_action(m, ACT_GROUND_POUND, 0);
        return;
    }
    adventureControl = true;
    // Prevent a second (SM64) punch, kick or jump for this input.
    m->input &= ~(INPUT_B_PRESSED | INPUT_A_PRESSED | INPUT_Z_PRESSED);
    if (fighterStep.defense && m->invincTimer < 2) m->invincTimer = 2;
    m->faceAngle[1] = (s16)(fighterStep.yaw * (32768 / 3.14159265f));
}

// Called after SM64 has applied floor and enemy interactions. A warp,
// native pickup, hurt response or dialogue always wins the frame.
static int adventure_step(struct MarioState *m) {
    if (m->playerIndex || !adventureControl || m->action != adventureAction ||
        !m->floor || m->freeze || m->heldObj || m->health < 0x100) return 0;
    if (adventureIncoming <= 0 && m->vel[1] >= 30) {
        fighterStep.vy = m->vel[1];
        fighterStep.grounded = 0;
    }
    if (fighterStep.relocate) {
        // Grab offsets are small. Resolve them through the same collision
        // queries as any other displacement instead of teleporting.
        fighterStep.vx = fmaxf(-80, fminf(80, fighterStep.x - m->pos[0]));
        fighterStep.vy = fmaxf(-80, fminf(80, fighterStep.y - m->pos[1]));
        fighterStep.vz = fmaxf(-80, fminf(80, fighterStep.z - m->pos[2]));
    }
    vec3f_set(m->vel, fighterStep.vx, fighterStep.vy, fighterStep.vz);
    m->forwardVel = sqrtf(m->vel[0]*m->vel[0] + m->vel[2]*m->vel[2]);
    m->slideVelX = m->vel[0];
    m->slideVelZ = m->vel[2];
    m->faceAngle[0] = m->faceAngle[2] = 0;
    if (!fighterStep.grounded || m->vel[1] > 0) {
        m->action = ACT_FREEFALL;
        if (fighterStep.jump) {
            m->peakHeight = m->pos[1];
            m->marioObj->platform = NULL;
            play_mario_sound(m, SOUND_ACTION_TERRAIN_JUMP, 0);
        }
        int result = perform_air_step(m, AIR_STEP_CHECK_LEDGE_GRAB | AIR_STEP_CHECK_HANG);
        if (result == AIR_STEP_GRABBED_LEDGE) {
            set_mario_action(m, ACT_LEDGE_GRAB, 0); return 1;
        }
        if (result == AIR_STEP_GRABBED_CEILING) {
            set_mario_action(m, ACT_START_HANGING, 0); return 1;
        }
        if (result == AIR_STEP_HIT_LAVA_WALL) {
            lava_boost_on_wall(m); return 1;
        }
        if (result == AIR_STEP_LANDED) {
            play_mario_landing_sound(m, SOUND_ACTION_TERRAIN_LANDING);
            m->vel[1] = 0;
            m->action = ACT_IDLE;
            if (fighterStep.pound) adventurePound = 3;
        } else {
            adventureWall = result == AIR_STEP_HIT_WALL;
            // The two disc physics ticks already included gravity.
            m->vel[1] = m->vel[1] == 0 && fighterStep.vy > 0 ? 0 : fighterStep.vy;
        }
    } else {
        m->vel[1] = 0;
        m->action = m->forwardVel > .5f ? ACT_WALKING : ACT_IDLE;
        mario_update_moving_sand(m);
        mario_update_windy_ground(m);
        if (perform_ground_step(m) == GROUND_STEP_LEFT_GROUND) m->action = ACT_FREEFALL;
        else if (fighterStep.pound) adventurePound = 3;
    }
    if (adventurePound && m->action != ACT_FREEFALL) m->action = ACT_GROUND_POUND_LAND;
    m->actionArg = 0;
    m->actionState = m->actionTimer = 0;
    set_character_animation(m, m->action == ACT_FREEFALL ? CHAR_ANIM_GENERAL_FALL :
        m->action == ACT_WALKING ? CHAR_ANIM_RUNNING : CHAR_ANIM_IDLE_HEAD_CENTER);
    return 1;
}
