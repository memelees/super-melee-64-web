from pathlib import Path
root=Path('local/src/pc/world')
def edit(name,changes):
    path=root/name
    text=path.read_text()
    for f,t in changes:
        assert text.count(f)==1,f
        text=text.replace(f,t)
    path.write_text(text)
# Browser only needs a flat supporting plane. The course supplies terrain,
# ledges, contacts, moving floors, transitions and death barriers.
# The original desktop map replaces the versus stage's scene callback.
# Running that callback here would advance the gameplay random stream for
# invisible background effects, including during match warm-up.
edit("../../melee/gr/ground.c", [
    ("    } else {\n        stage_data->on_init();\n    }\n    m3d_StageInit();",
     "    }\n    m3d_StageInit();")
])
(root/'m3d_reference_data.inc').write_text("""
static const float plane[][2]={{-600,-600},{-600,600},{600,600},{600,-600}};
static const float profileData[][3]={{0,1,0},{32,1,0}};
static const unsigned short triangleData[][3]={{0,1,2},{0,2,3}};
static const RefSurface surface[]={{plane,4,0,1,0,0,{-600,600},profileData,2,NULL,0,{0,0},triangleData,2}};
static const short surfaceLines[16]={0};
static const RefStage ref_stages[]={{32,1,16,1,surface,surfaceLines}};
""")
edit("m3d_item.c",[
("void m3d_ItemForget(Item* ip)\n{", """void m3d_ItemForget(Item* ip)
{
    extern void browserWorldForget(Item*);
    browserWorldForget(ip);"""),
("static M3dItem m3d_items[M3D_ITEM_CAPACITY];","""static M3dItem m3d_items[M3D_ITEM_CAPACITY];
static unsigned browser_ids[M3D_ITEM_CAPACITY],browser_next;
Item* browser_item(unsigned n, unsigned* id,float* x,float* z) {
    if(n>=M3D_ITEM_CAPACITY)return NULL;
    *id=browser_ids[n];*x=m3d_items[n].lx;*z=m3d_items[n].lz;
    return m3d_items[n].ip;
}"""),
("if (m->ip == NULL) {","if (m->ip == NULL) {\n            browser_ids[i]=32768+(++browser_next & 32767);")])
# The desktop local support square has two face IDs. A single continuous
# floor changes the partner's approach and when she starts copying input.
(root/'web-plane.inc').write_text(Path(__file__).with_name('web-plane.inc').read_text())
edit("m3d_reference.c",[
("void m3d_ReferenceSlice(", '#include "web-plane.inc"\nvoid m3d_ReferenceSlice('),
("int vi[2]={lines[li].v0_idx,lines[li].v1_idx};bool hit=true;\n        if(lines[li].hi_flags&1) {","""int vi[2]={lines[li].v0_idx,lines[li].v1_idx};bool hit=true;
        if(current->stage==32) {
            hit=browser_floor_line(li,pos,lx,lz,x0,v);
        } else if(lines[li].hi_flags&1) {"""),
("    overlay_slice(pos,lx,lz,x0,v,c);","""    if(current->stage==32) browser_floor_islands(v,c);
    else overlay_slice(pos,lx,lz,x0,v,c);"""),
("if(m3d_ReferenceOverlayActive())mpIsland_80458E88=overlay_saved_islands;",
 "if(current->stage==32||m3d_ReferenceOverlayActive())mpIsland_80458E88=overlay_saved_islands;")])
edit("m3d_delfino.c",[
("bool m3d_DelfinoExactLines(void) {return slicing;}", """extern bool browser_floor_active(void);
bool m3d_DelfinoExactLines(void) {return slicing || browser_floor_active();}""")])
edit("m3d_move.c",[
("        return m3d_ReferenceLedge(&fp->cur_pos,target);","""        extern bool browser_floor_ledge(const Vec3 *, Vec3 *);
        return browser_floor_ledge(&fp->cur_pos, target);"""),
("float m3d_ImportedBlastTop(Fighter* fp)\n{","float m3d_ImportedBlastTop(Fighter* fp)\n{\n    return 10000;"),
("int m3d_ImportedBlastSide(Fighter* fp)\n{","int m3d_ImportedBlastSide(Fighter* fp)\n{\n    return 0;")])
