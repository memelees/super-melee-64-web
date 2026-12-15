#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sysdolphin/baselib/controller.h>
#include <melee/ft/kinds/ftCommon/ftCo_Jump.h>
#include <melee/ft/kinds/ftCommon/ftCo_Fall.h>
#include <melee/ft/ftcommon.h>
static struct {HSD_GObj* object;unsigned active,ticks;float horizontal,vertical;} smb_wall_flight[2];
extern int smb_embed_active(void);
int smb_native_wall_flight(Fighter* fp) {
    unsigned sub=fp->is_sub_fighter?1:0;
    return fp->player_idx==0&&smb_wall_flight[sub].object==fp->gobj&&smb_wall_flight[sub].active;
}
/* Called in the same lane-local frame as every normal native physics callback.
 * SM64 is 30 Hz; holding each velocity for two native ticks reproduces its
 * 62-up / 24-out wall kick and 4/frame gravity, independently of fighter weight. */
int smb_native_wall_physics(Fighter* fp) {
    if(!smb_embed_active()||!smb_native_wall_flight(fp))return 0;
    unsigned sub=fp->is_sub_fighter?1:0;
    if(fp->ground_or_air==GA_Ground||!((fp->motion_id==ftCo_MS_JumpF||fp->motion_id==ftCo_MS_JumpB)||(fp->motion_id>=ftCo_MS_Fall&&fp->motion_id<=ftCo_MS_FallB))) {
        smb_wall_flight[sub].active=0;return 0;
    }
    float* horizontal=&smb_wall_flight[sub].horizontal;
    float* vertical=&smb_wall_flight[sub].vertical;
    unsigned t=smb_wall_flight[sub].ticks++;
    if(t%2==0)*horizontal=fmaxf(0,*horizontal-.0175f);
    fp->self_vel=(Vec3){*horizontal,*vertical,0};fp->fall_fast=false;
    if(t%2==1) {
        *vertical=fmaxf(-3.75f,*vertical-.2f);
        /* Stock SM64 neutral air drag: 0.35 units per 30 Hz frame. Melee
         * still supplies camera-relative heading and interruptible moves. */
    }
    if(getenv("SMB_SCENARIO")&&t<12)fprintf(stderr,"SMB WALL TRAJECTORY kind=%d tick=%u vx=%.4f vy=%.4f motion=%d\n",fp->kind,t,fp->self_vel.x,fp->self_vel.y,fp->motion_id);
    return 1;
}
