/* SPDX-License-Identifier: GPL-3.0-or-later
 * The course network supplies world-space values in an unaligned packet.
 * Only bounded scalars cross into this module. Never transmit native
 * structures, pointers, model commands or callback indices. */
#include <melee/ft/ftcoll.h>
#include <melee/ft/kinds/ftCommon/ftCo_Damage.h>
#include <melee/ft/kinds/ftCommon/ftCo_CaptureCut.h>
#include <melee/ft/kinds/ftCommon/ftCo_Throw.h>
#include <sysdolphin/baselib/gobjproc.h>
static int ready = 1;
#include "smb/contacts.inc"

static float net[16 * 20];
float *battleNet(void) { return net; }

static int captureMotion(unsigned motion) {
    return (motion >= ftCo_MS_CapturePulledHi && motion <= ftCo_MS_CaptureFoot)
        || (motion >= ftCo_MS_ThrownF && motion <= ftCo_MS_ThrownlwWomen)
        || (motion >= ftCo_MS_ShoulderedWait && motion <= ftCo_MS_ThrownKirby)
        || (motion >= ftCo_MS_CaptureMewtwo && motion <= ftCo_MS_ThrownMewtwoAir)
        || (motion >= ftCo_MS_DamageHi1 && motion <= ftCo_MS_DamageFlyRoll)
        || motion == ftCo_MS_CaptureKirbyYoshi || motion == ftCo_MS_KirbyYoshiEgg
        || motion == ftCo_MS_Fall || motion == ftCo_MS_Wait;
}

static int sendHeld(unsigned id, Vec3 p) {
    SmbGrabState s = {0};
    if (smb_embed_grab_snapshot(id,&s)) return -1;
    SmbFighterState *v = &s.victim_state;
    float values[] = {s.phase,v->kind,v->motion,v->frame,v->percent,v->grounded,
        v->position[0]-p.x, v->position[1]-p.y, v->position[2]-p.z,
        v->facing[0], v->facing[2], s.hitstun,s.grab_timer,
        s.kb_applied,s.hitlag,s.kb_angle,s.element,s.damage_total,
        s.self_velocity[0],s.self_velocity[1],s.self_velocity[2],
        s.knockback_velocity[0],s.knockback_velocity[1],s.knockback_velocity[2]};
    memcpy(net, values, sizeof values);
    return s.phase;
}

static int showHeld(unsigned id, unsigned seat, Vec3 p) {
    for (int i=0;i<24;i++) if (!isfinite(net[i]) || fabsf(net[i]) > 20000) return -1;
    if (net[0]<1 || net[0]>4 || net[1]<0 || net[1]>=40 || net[2]<0 || !captureMotion((unsigned)net[2]) ||
        fabsf(net[6])+fabsf(net[7])+fabsf(net[8])>160 || net[4]<0 || net[4]>999 ||
        net[13]>250 || net[11]>1200 || net[14]>120 || net[16]<0 || net[16]>31) return -1;
    for (int i=18;i<24;i++) if (fabsf(net[i])>60) return -1;
    SmbGrabState s = {.version=SMB_MAGIC,.id=id,.phase=(unsigned)net[0],.catcher=seat,
        .hitstun=net[11],.grab_timer=net[12],.damage_motion=(unsigned)net[2],
        .kb_applied=net[13],.hitlag=net[14],.kb_angle=(int)net[15],
        .element=(unsigned)net[16],.damage_total=net[17]};
    s.victim_state=(SmbFighterState){.kind=(unsigned)net[1],.motion=(unsigned)net[2],
        .frame=net[3],.percent=net[4],.grounded=!!net[5],
        .position={p.x+net[6],p.y+net[7],p.z+net[8]},.facing={net[9],0,net[10]}};
    memcpy(s.self_velocity,net+18,12);
    memcpy(s.knockback_velocity,net+21,12);
    return smb_embed_grab_present(id,0,0,&s);
}

static int receiveAttacks(unsigned slot, unsigned count, Fighter *fp) {
    if (count>16) return -1;
    SmbHit hits[16];
    Vec3 p=fp->cur_pos;
    for (unsigned i=0;i<count;i++) {
        const float *h=net+i*20;
        for(int k=0;k<20;k++) if (!isfinite(h[k])||fabsf(h[k])>65535) return -1;
        hits[i]=(SmbHit){.source=(unsigned)h[16],.index=(unsigned)h[15],
            .start={p.x+h[0],p.y+h[1],p.z+h[2]},.end={p.x+h[3],p.y+h[4],p.z+h[5]},
            .radius=h[6],.damage=h[7],.kb_angle=(int)h[8],.growth=(unsigned)h[9],
            .fixed=(unsigned)h[10],.base=(unsigned)h[11],.element=(unsigned)h[12],
            .flags=(unsigned)h[13],.owner_sub=(unsigned)h[14],.rehit=(unsigned)h[17],
            .severity=(unsigned)h[18],.sound=(unsigned)h[19]};
    }
    int count_hit=smb_embed_net_hits(slot,hits,count);
    memset(net,0,24*sizeof(float));
    for (int type=1;type<=2;type++) {
        uint32_t data[5]; float point[3];
        while (smb_embed_net_event(type,data,point)>0) {
            if (data[0]!=slot || data[3]!=0 || data[4]!=0) continue;
            if (type==1) net[0]=data[1];
            else {net[1]=data[1];net[2]=data[2];}
        }
    }
    net[3]=fp->dmg.x1830_percent;
    net[4]=ftLib_IsShielding(fp->gobj);
    net[5]=fp->dmg.kb_applied;
    return count_hit;
}

/* Commands 1/2 update a seat, 3 processes its attacks and 4..8 relay
 * ownership of a grab. Seats 1..3 are reserved by the desktop host. */
int battleSync(int op, unsigned slot, unsigned id, unsigned count) {
    if (!slot || slot>15) return -1;
    unsigned seat=slot+3;
    HSD_GObj *obj=Player_GetEntity(0);
    if(!obj) return -1;
    Fighter *fp=obj->user_data;
    Vec3 p=fp->cur_pos;
    if(op==1) {
        for(int i=0;i<12;i++) if(!isfinite(net[i]) || fabsf(net[i])>5000) return -1;
        if(net[0]<0 || net[0]>40 || net[1]<0 || net[1]>=40) return -1;
        if(smb_native_grab_borrowed(seat,0)) return 0;
        SmbFighterState state={.kind=(unsigned)net[1],.grounded=!!net[6],.percent=net[4],
            .position={p.x+net[7],p.y+net[8],p.z+net[9]},
            .facing={sinf(net[5]),0,cosf(net[5])},.caps=(unsigned)net[10]};
        SmbFighterState partner = {0};
        int paired = state.kind == Ft_Kind_Popo && net[12] == 1;
        if (paired) {
            for (int i=13;i<=18;i++) if (!isfinite(net[i]) || fabsf(net[i])>5000) return -1;
            if (net[18]<0 || net[18]>999) return -1;
            partner.kind = Ft_Kind_Nana;
            partner.grounded = !!net[17];
            partner.percent = net[18];
            for (int i=0;i<3;i++) partner.position[i] = state.position[i] + net[13+i];
            partner.facing[0] = sinf(net[16]);
            partner.facing[2] = cosf(net[16]);
        }
        return web_proxy(seat,(int)net[0],0,&state,paired ? &partner : NULL);
    }
    if(op==2) {
        smb_embed_net_hits(slot,NULL,0);
        return web_proxy(seat,0,0,NULL,NULL);
    }
    if(op==3) return receiveAttacks(slot,count,fp);
    if(!id) return -1;
    if (op == 4) {
        int rc = smb_embed_grab_begin(id,0,count,seat,0);
        if (rc != -3 || count > 1) return rc;
        RecentCatch *c = &recentCatch[count];
        HSD_GObj *catcher = Player_GetEntityAtIndex(0,count);
        if (!catcher || !c->serial || c->serial != (id & 65535) || ticks - c->at > 8) return rc;
        Fighter *f = catcher->user_data;
        if (f->x8_spawnNum != c->spawn || f->motion_id != ftCo_MS_Wait ||
            f->x221E_b6 || f->is_sleeping || f->grab_cb != c->grab || f->grabbed_cb != c->grabbed)
            return rc;

        // CatchPull inspects the originating motion and frame. Reuse the
        // fighter's own callbacks and roll back if the victim is unavailable.
        float waitFrame = f->cur_anim_frame;
        f->x221E_b6 = true;
        f->motion_id = c->motion;
        f->cur_anim_frame = c->frame;
        rc = smb_embed_grab_begin(id,0,count,seat,0);
        if (rc) {
            f->x221E_b6 = false;
            f->motion_id = ftCo_MS_Wait;
            f->cur_anim_frame = waitFrame;
        } else c->serial = 0;
        return rc;
    }
    if(op==5) return smb_embed_grab_mash(id,count,net[0],net[1]);
    if(op==6) return sendHeld(id,p);
    if(op==7) return showHeld(id,seat,p);
    if(op==8) return smb_embed_grab_end(id,!!count);
    return -1;
}
