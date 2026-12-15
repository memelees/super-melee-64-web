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
static const float plane[][2]={{-1024,-1024},{1024,-1024},{1024,1024},{-1024,1024}};
static const float profileData[][3]={{0,1,0},{32,1,0}};
static const unsigned short triangleData[][3]={{0,1,2},{2,3,0}};
static const RefSurface surface[]={{plane,4,0,1,0,0,{-1024,1024},profileData,2,NULL,0,{0,0},triangleData,2}};
static const short surfaceLines[16]={0};
static const RefStage ref_stages[]={{32,1,16,1,surface,surfaceLines}};
""")
edit("m3d_item.c",[
("static M3dItem m3d_items[M3D_ITEM_CAPACITY];","""static M3dItem m3d_items[M3D_ITEM_CAPACITY];
static unsigned browser_ids[M3D_ITEM_CAPACITY],browser_next;
Item* browser_item(unsigned n, unsigned* id,float* x,float* z) {
    if(n>=M3D_ITEM_CAPACITY)return NULL;
    *id=browser_ids[n];*x=m3d_items[n].lx;*z=m3d_items[n].lz;
    return m3d_items[n].ip;
}"""),
("if (m->ip == NULL) {","if (m->ip == NULL) {\n            browser_ids[i]=32768+(++browser_next & 32767);")])
edit("m3d_reference.c",[
("int vi[2]={lines[li].v0_idx,lines[li].v1_idx};bool hit=true;\n        if(lines[li].hi_flags&1) {","""int vi[2]={lines[li].v0_idx,lines[li].v1_idx};bool hit=true;
        if(current->stage==32) {
            hit=!!(lines[li].hi_flags&1);
            for(int k=0;k<2;k++) v[vi[k]].pos=(Vec2){x0+(k?1024:-1024),0};
        } else if(lines[li].hi_flags&1) {""")])
edit("m3d_move.c",[
("float m3d_ImportedBlastTop(Fighter* fp)\n{","float m3d_ImportedBlastTop(Fighter* fp)\n{\n    return 10000;"),
("int m3d_ImportedBlastSide(Fighter* fp)\n{","int m3d_ImportedBlastSide(Fighter* fp)\n{\n    return 0;")])
