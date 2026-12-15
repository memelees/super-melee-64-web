// The fighter owns ordinary ground and air motion. Give the host its
// normal actions for doors, warps, hazards, cutscenes and held objects.
#include <emscripten.h>
#include "enemies.inc.h"
extern s32 lava_boost_on_wall(struct MarioState *);
extern s32 update_sliding(struct MarioState *, f32);
extern u32 perform_water_full_step(struct MarioState *, Vec3f);
extern void apply_water_current(struct MarioState *, Vec3f);

// Match the local fighter's traversal flags. These never enter a room packet.
enum { AD_SLIDE = 32, AD_WATER = 512, AD_SHELL = 1024, AD_WING = 2048, AD_METAL = 4096, AD_WING_CAP = 32768, AD_WING_FADING = 65536 };

static struct {
    float x, y, z, yaw, intended, stick, grounded, vx, vy, vz;
    float playable, level, area, coins, lives, health, wallX, wallZ, tick;
    float control, defense, pound, jump, relocate, vanish, nativeHurt, floorY, act;
    float cameraYaw, stickX, stickY;
    float flags, water, lava, launch, travelX, travelY, travelZ, headroom, traversal, fly, waterDamage;
} fighterStep;
static float adventureIncoming;
static int adventureWall;
static int adventurePound;
static bool adventureControl;
static u32 adventureAction;
static bool adventureWet, adventureSliding, adventureNative;
static int adventureBurn, adventureLavaWall;
static float adventureWallX, adventureWallZ;
static float adventureAirDamage;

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

// 1 allows normal fighter control. 2 needs the optional native terrain
// callbacks. With no callback the course keeps its original action.
static int adventure_free(struct MarioState *m, int flags, int launch) {
    if (!m->floor || m->health < 0x100 || m->freeze || m->heldObj ||
        m->heldByObj || m->squishTimer || sCurrPlayMode != PLAY_MODE_NORMAL ||
        (m->input & (INPUT_FIRST_PERSON | INPUT_SQUISHED)) ||
        m->quicksandDepth > 1 || gWarpTransition.isActive) return 0;
    if (flags & (AD_WING | AD_SHELL)) return 2;
    // The tower spawns the player already airborne. Give the native
    // fighter the same air control here as after picking up a red box.
    if (m->action == ACT_FLYING && (flags & AD_WING_CAP)) return 2;
    if (m->riddenObj) return 0;
    if (launch) return 2;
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
        case ACT_WATER_IDLE: case ACT_WATER_PLUNGE: case ACT_WATER_ACTION_END:
        case ACT_BREASTSTROKE: case ACT_SWIMMING_END: case ACT_FLUTTER_KICK:
        case ACT_METAL_WATER_STANDING: case ACT_METAL_WATER_WALKING:
        case ACT_METAL_WATER_FALLING: case ACT_METAL_WATER_FALL_LAND:
        case ACT_METAL_WATER_JUMP: case ACT_METAL_WATER_JUMP_LAND:
            return 2;
        default: return 0;
    }
    // Wind and quicksand depend on the course's own action transitions.
    if (m->floor->type == SURFACE_HORIZONTAL_WIND || m->floor->type == SURFACE_VERTICAL_WIND ||
        m->floor->type == SURFACE_INSTANT_QUICKSAND) return 0;
    if (adventure_contact(m) && (m->input & INPUT_B_PRESSED)) return 0;
    if ((flags & AD_WATER) || m->floor->type == SURFACE_BURNING || (m->flags & MARIO_WING_CAP) ||
        (!(m->action & ACT_FLAG_AIR) && (m->floor->normal.y < .61f ||
           ((m->input & INPUT_ABOVE_SLIDE) && mario_floor_is_slippery(m))))) return 2;
    return 1;
}

static void adventure_movement(struct MarioState *m) {
    if (m->playerIndex) return;
    adventureControl = false;
    if (m->heldObj && (m->input & INPUT_B_PRESSED)) adventure_throw(m);
    int flags = (m->flags & MARIO_METAL_CAP) ? AD_METAL : 0;
    if (m->flags & MARIO_WING_CAP) {
        flags |= AD_WING_CAP;
        if (m->capTimer && m->capTimer <= 60) flags |= AD_WING_FADING;
    }
    if (m->action == ACT_FLYING && !(flags & AD_WING_CAP)) flags |= AD_WING;
    else if (m->action & ACT_FLAG_RIDING_SHELL) flags |= AD_SHELL;
    else if (m->waterLevel > -10000 && m->pos[1] < m->waterLevel + (adventureWet ? 20 : -70)) flags |= AD_WATER;
    int launch = m->action == ACT_SHOT_FROM_CANNON ? 2 :
        (m->action == ACT_THROWN_FORWARD || m->action == ACT_THROWN_BACKWARD);
    int free = adventure_free(m, flags, launch);
    if (!free || !(flags & AD_WATER)) adventureAirDamage = 0;
    int grounded = (!(m->action & ACT_FLAG_AIR) && !launch);
    if (flags & AD_WATER) grounded = m->pos[1] <= m->floorHeight + 1 && m->vel[1] <= 0;
    int lava = 0;
    if (adventureBurn) adventureBurn--;
    if (free && !adventureBurn && !(flags & (AD_SHELL | AD_WING | AD_METAL))) {
        if (adventureLavaWall) lava = 2;
        else if (m->floor->type == SURFACE_BURNING && grounded && m->pos[1] < m->floorHeight + 10) lava = 1;
    }
    adventureLavaWall = 0;
    if (!free) {
        adventureWet = adventureSliding = false;
        adventureWall = adventureBurn = 0;
    }
    adventureAction = m->action;
    adventureIncoming = m->vel[1];
    fighterStep = (__typeof__(fighterStep)){
        m->pos[0], m->pos[1], m->pos[2], m->faceAngle[1] * (3.14159265f / 32768),
        m->intendedYaw * (3.14159265f / 32768), m->controller->stickMag / 64.f,
        grounded, m->vel[0], m->vel[1], m->vel[2],
        free, gCurrLevelNum, gCurrAreaIndex, m->numCoins, m->numLives, m->health,
        adventureWall ? adventureWallX : 0, adventureWall ? adventureWallZ : 0, gGlobalTimer,
        0,0,0,0,0, !!(m->flags & MARIO_VANISH_CAP), m->hurtCounter, m->floorHeight, gCurrActStarNum,
        (m->controller->stickMag ? (s16)(m->intendedYaw - atan2s(-m->controller->stickY,m->controller->stickX))
                                 : m->area->camera->yaw) * (3.14159265f / 32768),
        m->controller->stickX / 64.f, m->controller->stickY / 64.f,
        flags, m->waterLevel, lava, launch, 0, 0, 0,
        m->ceil ? fmaxf(0, m->ceilHeight-m->pos[1]) : 0, 0, 0, 0
    };
    if (adventureWall) adventureWall--;
    if (launch) {
        fighterStep.travelX = m->forwardVel * sins(m->faceAngle[1]);
        fighterStep.travelY = m->vel[1];
        fighterStep.travelZ = m->forwardVel * coss(m->faceAngle[1]);
    }
    // Use the host's slide steering and surface-dependent acceleration.
    if (adventureNative && free && grounded && !launch && !(flags & (AD_SHELL | AD_WING | AD_WATER)) &&
        (adventureSliding || mario_floor_is_slippery(m))) {
        m->slideVelX = m->vel[0];
        m->slideVelZ = m->vel[2];
        m->forwardVel = hypotf(m->slideVelX, m->slideVelZ);
        m->slideYaw = m->forwardVel > 1 ? atan2s(m->slideVelZ, m->slideVelX)
            : atan2s(m->floor->normal.z, m->floor->normal.x);
        adventureSliding = !update_sliding(m, 4.f);
        if (adventureSliding) {
            fighterStep.flags = flags | AD_SLIDE;
            fighterStep.travelX = m->slideVelX;
            fighterStep.travelZ = m->slideVelZ;
            if (fabsf(m->forwardVel) > 10) {
                play_sound(SOUND_MOVING_TERRAIN_SLIDE + m->terrainSoundAddend, m->marioObj->header.gfx.cameraToObject);
                m->particleFlags |= PARTICLE_DUST;
            }
        }
    } else adventureSliding = false;
    if (adventurePound) adventurePound--;
    EM_ASM({
        var tick=window.parent.__sm64Fight;
        if(tick) tick(HEAPF32.subarray($0 >>> 2, ($0 + $1) >>> 2), Module._adventure_strike, Module._adventure_floor,
            function(yaw) {
                var i=Module._adventure_enemy(yaw) >>> 2;
                return i ? {x:HEAPF32[i], y:HEAPF32[i+1], z:HEAPF32[i+2]} : null;
            }, Module._adventure_blocked);
    }, &fighterStep, sizeof(fighterStep));
    if (free && fighterStep.control) adventureNative = fighterStep.traversal != 0;
    if (!free || !fighterStep.control || m->heldObj || m->action != adventureAction ||
        (free == 2 && !adventureNative) || (flags & (AD_SHELL | AD_WING))) return;
    if (!isfinite(fighterStep.vx+fighterStep.vy+fighterStep.vz+fighterStep.yaw)) return;
    if (m->action == ACT_FLYING && m->area->camera->mode == CAMERA_MODE_BEHIND_MARIO)
        set_camera_mode(m->area->camera, m->area->camera->defMode, 1);
    if (launch) {
        m->invincTimer = 30;
        m->faceAngle[0] = m->marioObj->header.gfx.angle[0] = 0;
        if (launch == 2) set_camera_mode(m->area->camera, m->area->camera->defMode, 1);
    }
    if (adventureNative && m->floor->type == SURFACE_BURNING && grounded) {
        // mario_handle_special_floors runs immediately after this hook.
        // The native bounce already owns the impact, including hitlag.
        adventureAction = m->action = ACT_FREEFALL;
    }
    if (adventureNative && lava) {
        adventureBurn = 12;
        m->particleFlags |= PARTICLE_FIRE;
        play_sound(SOUND_MOVING_LAVA_BURN, m->marioObj->header.gfx.cameraToObject);
    }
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
        if (fabsf(fighterStep.vy) > .01f) fighterStep.grounded = 0;
    }
    vec3f_set(m->vel, fighterStep.vx, fighterStep.vy, fighterStep.vz);
    m->forwardVel = sqrtf(m->vel[0]*m->vel[0] + m->vel[2]*m->vel[2]);
    m->slideVelX = m->vel[0];
    m->slideVelZ = m->vel[2];
    m->faceAngle[0] = m->faceAngle[2] = 0;
    if (adventureNative && ((int)fighterStep.flags & AD_WATER)) {
        // Use CoopDX's water collision and currents, without the surface
        // clamp in perform_water_step. A rising fighter can jump clear.
        Vec3f step, next;
        vec3f_copy(step, m->vel);
        bool metal = (m->flags & MARIO_METAL_CAP) != 0;
        // One air wedge per eight percent. Queue only native hits, since
        // course hazards already use the ordinary SM64 health counters.
        adventureAirDamage += fighterStep.waterDamage * 32.f;
        if (!m->hurtCounter && adventureAirDamage >= 1) {
            int loss = (int)fminf(64.f, adventureAirDamage);
            adventureAirDamage -= loss;
            // update_mario_health consumes one 64-unit tick after this
            // movement pass. Credit a partial final tick in advance.
            m->hurtCounter = 1;
            m->health += 64 - loss;
        }
        if (!metal && !fighterStep.relocate) apply_water_current(m, step);
        vec3f_sum(next, m->pos, step);
        u32 result = perform_water_full_step(m, next);
        if (result == WATER_STEP_CANCELLED) vec3f_set(m->vel, 0, 0, 0);
        if (result == WATER_STEP_HIT_CEILING && m->vel[1] > 0) m->vel[1] = 0;
        if (result == WATER_STEP_HIT_FLOOR) m->vel[1] = 0;
        if (!adventureWet) m->particleFlags |= PARTICLE_WATER_SPLASH;
        adventureWet = true;
        m->action = !metal ? ACT_WATER_IDLE :
            m->pos[1] > m->floorHeight + 1 ? ACT_METAL_WATER_FALLING :
            m->forwardVel > .5f ? ACT_METAL_WATER_WALKING : ACT_METAL_WATER_STANDING;
        m->actionState = m->actionTimer = 0;
        m->actionArg = 0;
        vec3f_copy(m->marioObj->header.gfx.pos, m->pos);
        vec3s_set(m->marioObj->header.gfx.angle, 0, m->faceAngle[1], 0);
        set_character_animation(m, CHAR_ANIM_GENERAL_FALL);
        return 1;
    }
    if (adventureWet) {
        adventureWet = false;
        m->particleFlags |= PARTICLE_WATER_SPLASH;
        set_camera_mode(m->area->camera, m->area->camera->defMode, 1);
    }
    if (!fighterStep.grounded || m->vel[1] > 0) {
        m->action = ACT_FREEFALL;
        if (fighterStep.jump) {
            m->peakHeight = m->pos[1];
            m->marioObj->platform = NULL;
            play_mario_sound(m, SOUND_ACTION_TERRAIN_JUMP, 0);
        }
        int result = perform_air_step(m, fighterStep.relocate ? 0 : AIR_STEP_CHECK_LEDGE_GRAB | AIR_STEP_CHECK_HANG);
        if (result == AIR_STEP_GRABBED_LEDGE) {
            set_mario_action(m, ACT_LEDGE_GRAB, 0); return 1;
        }
        if (result == AIR_STEP_GRABBED_CEILING) {
            set_mario_action(m, ACT_START_HANGING, 0); return 1;
        }
        if (result == AIR_STEP_HIT_LAVA_WALL && !adventureNative) {
            lava_boost_on_wall(m); return 1;
        }
        if ((result == AIR_STEP_HIT_WALL || result == AIR_STEP_HIT_LAVA_WALL) && m->wall) {
            float norm = hypotf(m->wall->normal.x, m->wall->normal.z);
            if (norm > .01f) {
                adventureWallX = m->wall->normal.x / norm;
                adventureWallZ = m->wall->normal.z / norm;
                adventureWall = 4;
            }
            if (result == AIR_STEP_HIT_LAVA_WALL) adventureLavaWall = 1;
        }
        if (result == AIR_STEP_LANDED) {
            adventureWall = 0;
            play_mario_landing_sound(m, SOUND_ACTION_TERRAIN_LANDING);
            m->vel[1] = 0;
            m->action = ACT_IDLE;
            if (fighterStep.pound) adventurePound = 3;
        } else {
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

// Keep the course camera's heading and zoom controls, but lift the eye
// above a flying fighter. Lakitu normally stays close to the floor during
// jumps, which leaves only sky in view after a few consecutive air jumps.
void adventure_wing_camera(struct Camera *camera) {
    static float blend;
    static u32 frame;
    struct MarioState *m = gMarioState;
    if (!m || !m->marioObj || !camera || camera->cutscene || gWarpTransition.isActive ||
        m->action == ACT_FIRST_PERSON || !adventureControl) {
        blend = 0;
        return;
    }
    if (gGlobalTimer - frame > 1) blend = 0;
    frame = gGlobalTimer;
    // When time runs out high above the floor, keep the landing in view.
    // A normal jump never starts this camera on its own.
    int descending = blend > 0 && m->pos[1] - m->floorHeight > 390.f;
    int flying = adventureNative && ((m->flags & MARIO_WING_CAP) || descending)
                 && (m->action & ACT_FLAG_AIR)
                 && !((int)fighterStep.flags & (AD_WATER | AD_SHELL));
    blend = flying ? fminf(1.f, blend + .10f) : fmaxf(0.f, blend - .085f);
    if (!blend) return;

    Vec3f origin = {m->pos[0], m->pos[1] + 95.f, m->pos[2]};
    float distance = hypotf(gLakituState.pos[0] - gLakituState.focus[0],
                            gLakituState.pos[2] - gLakituState.focus[2]);
    distance = fminf(1400.f, fmaxf(840.f, distance));
    float height = fminf(1.f, fmaxf(0.f, (m->pos[1] - m->floorHeight) / 1300.f));
    Vec3f offset = {distance * sins(gLakituState.yaw), distance * (.34f + .32f * height),
                    distance * coss(gLakituState.yaw)};
    Vec3f hit;
    struct Surface *wall;
    find_surface_on_ray(origin, offset, &wall, hit, 3.f);
    if (wall) {
        vec3f_copy(offset, hit);
        vec3f_sub(offset, origin);
        vec3f_mul(offset, .89f);
    }
    for (int i = 0; i < 3; ++i) {
        gLakituState.pos[i] += blend * (origin[i] + offset[i] - gLakituState.pos[i]);
        float aim = origin[i] - (i == 1 ? .12f * distance : 0.f);
        gLakituState.focus[i] += blend * (aim - gLakituState.focus[i]);
    }
}
