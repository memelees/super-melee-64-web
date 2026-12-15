# SPDX-License-Identifier: GPL-3.0-or-later
"""Apply Super Melee 64's remote-player hooks to the pinned fighter sources."""
from pathlib import Path
import re

root = Path("local/src")
ft = root / "melee/ft"
pc = root / "pc"
smb = pc / "smb"


def once(text, old, replacement):
    if text.count(old) != 1:
        raise RuntimeError(f"Unexpected native proxy hook: {old!r}")
    return text.replace(old, replacement)


def patch(file, includes, changes):
    source = file.read_text()
    for old, new in changes:
        source = once(source, old, new)
    file.write_text('#include <melee/ft/types.h>\n' + includes + '\n' + source)


# A remote character is an actual Fighter. Skip its gameplay callbacks until
# the catcher temporarily takes ownership to run a pair of native grab states.
remote = "extern int smb_native_remote_controlled(Fighter*);"
changes = []
for proc in ("GrabColl", "AttackColl", "Cpu", "Camera", "Hitlag", "Input", "CollResolve", "Update", "Map", "Anim"):
    start = f"void Fighter_proc{proc}(Fighter_GObj* gobj)\n{{"
    action = "smb_native_remote_anim(gobj); " if proc == "Anim" else ""
    changes.append((start, start + "\n    if (smb_native_remote_controlled(GET_FIGHTER(gobj))) { " + action + "return; }"))
patch(ft / "fighter.c", remote + "\nextern void smb_native_remote_anim(HSD_GObj*);", changes)
start = "bool ftLib_IsSamePlayer(HSD_GObj* gobj0, HSD_GObj* gobj1)\n{"
patch(ft / "ftlib.c", remote, [(start, start + """
    if ((gobj0 && smb_native_remote_controlled(GET_FIGHTER(gobj0))) ||
        (gobj1 && smb_native_remote_controlled(GET_FIGHTER(gobj1)))) return true;""")])

# Body collisions stay owner-resolved. The closest-opponent searches used
# by native specials and guided items must still see other player slots.
file = ft / "ftlib.c"
source = file.read_text()
predicate = "ftLib_IsSamePlayer(gobj, cur)"
if source.count(predicate) != 4:
    raise RuntimeError("Unexpected native opponent queries")
source = source.replace(predicate, "(fp && fp->player_idx == GET_FIGHTER(cur)->player_idx)")
file.write_text(source)

# A player can enter the room after the match-start roster preload. Follow
# the desktop adapter's lazy load for the newly swallowed fighter's ability.
file = ft / "kinds/ftKirby/ftkirby.c"
boundary = "    if (fp->u.kb.hat.kind != kind) {"
file.write_text(once(file.read_text(), boundary, """    if (kind < 0 || kind >= Ft_Kind_Akaneia0 ||
        !ftKb_Init_803CA9D0[kind].filename) {
        kind = Ft_Kind_Kirby;
    } else if (kind != Ft_Kind_Kirby) {
        ftKb_SpecialN_800EED50(kind, fp->costume_id);
    }
""" + boundary))

# Seeking the pose of a captured player must not spawn duplicate projectiles,
# trigger callbacks, or apply damage. Keep native script timing and visual ops.
present = "extern int smb_native_presentation_only(Fighter*);"
patch(ft / "ftanim.c", present, [
    ("    ftCo_800DB500(gobj);", "    if (!smb_native_presentation_only(fp)) ftCo_800DB500(gobj);"),
])
changes = []
for cmd, actor, table in (("ftCommand", "fighter_gobj", "ftAction_803C06E8"), ("cmd", "gobj", "ftAction_803C07AC")):
    condition = f"if (Command_Execute({cmd}, eventCode) == false) {{"
    changes.append((condition, f"if (eventCode == 9 && smb_native_presentation_only(fp)) {{ {cmd}->x8.u++; }} else " + condition))
    call = f"{table}[eventCode]({actor}, {cmd});"
    changes.append((call, f"""if (eventCode >= ARRAY_SIZE({table})) {{ {cmd}->x8.u = NULL; }}
                else if (smb_native_presentation_only(fp) && !smb_native_presentation_command(eventCode))
                    {cmd}->x8.u += ftAction_803C0870[eventCode];
                else {call}"""))
condition = "if (!Command_Execute(cmd, id)) {"
changes.append((condition, "if (id == 9 && smb_native_presentation_only(fp)) { cmd->x8.u++; } else " + condition))
patch(ft / "ftaction.c", present + "\nextern int smb_native_presentation_command(unsigned);", changes)

# Check native state indices against the actual compiled tables, including
# the optional runtime-registered moves of the seven additional characters.
file = ft / "ftdata.c"
source = file.read_text()
table = re.search(r"MotionState\* ftData_CharacterStateTables\[Ft_Kind_Max\] = \{(.*?)\};", source, re.S)[1]
counts = [x.strip() for x in table.split(",") if x.strip()]
bounds = ", ".join("0" if x == "NULL" else f"sizeof({x}) / sizeof(MotionState)" for x in counts)
file.write_text(source + """
extern unsigned smb_native_added_motion_count(unsigned);
unsigned smb_native_motion_count(unsigned kind) {
    static const unsigned lengths[] = {""" + bounds + """};
    if (kind >= 33 && kind < 40) return 341 + smb_native_added_motion_count(kind);
    return kind < ARRAY_SIZE(lengths) ? 341 + lengths[kind] : 0;
}
""")
file = pc / "m3d_akaneia.c"
file.write_text(file.read_text() + """
unsigned smb_native_added_motion_count(unsigned kind) {
    return kind >= 33 && kind < 40 ? move_counts[kind - 33] : 0;
}
""")

# Preserve the desktop HUD callbacks, including for actors added after scene
# setup. Damage digit shake consumes the same random stream as idle actions.
file = root / "melee/if/ifstatus.c"
file.write_text(once(file.read_text(),
                     "(m3d_room_enabled() || (s32) ifStatus_804D6D60 > arg0)",
                     "(arg0 >= 0 && arg0 < GM_MAX_PLAYERS)"))

# Keep the desktop actor creation, release, targeting and hurt-state logic.
# The browser already renders remote shields, items, animation and audio.
source = (smb / "melee_remote.inc").read_text()
for token in ('#include "melee_remote_shield.inc"',
              'static void smb_native_remote_articles(unsigned,const SmbItem*,unsigned);',
              'smb_native_remote_articles(seat,NULL,0);',
              'smb_native_clear_npc_items(seat);',
              'smb_native_expect_costume(seat,Player_GetCostumeId(seat));',
              'lbAudioAx_8002785C();'):
    if token not in source:
        raise RuntimeError(f"Unexpected desktop actor source: {token}")
    source = source.replace(token, "")
(smb / "web_remote.inc").write_text(source)

# Map the Akaneia release callback to the desktop capture protocol.
file = pc / "m3d_akaneia.c"
source = file.read_text()
anchor = 'static uint32_t object_handle(HSD_GObj* object)\n{'
assert source.count(anchor) == 1
source = source.replace(anchor, '''#include <melee/ft/kinds/ftCommon/ftCo_Fall.h>
/* Super Melee 64 ends a capture when the fighter links clear. The owner
 * resumes in Fall. Skip the detached proxy's star accessory and its local
 * flight, leaving damage and action timing to Dedede's original script. */
extern void web_spit_release(Fighter*, Fighter*);
static void web_star_spit(HSD_GObj* victim, HSD_GObj* catcher)
{
    if (!victim || !catcher || victim == catcher ||
        ((Fighter*)catcher->user_data)->kind != 38)
        m3d_vm_fail("Invalid star spit participants");
    web_spit_release(victim->user_data, catcher->user_data);
    ftCo_Fall_Enter(victim);
}
''' + anchor)
anchor = 'static uint32_t diddy_release_targets[2];'
assert source.count(anchor) == 1
source = source.replace(anchor, '''#include <melee/ft/ftwalkcommon.h>
/* Eating a fighter uses the common walk transitions. The native callback
 * supplies the adjusted animation frame in f1 to Dedede's original script. */
static uint32_t web_dedede_walk;
static void web_dedede_walk_enter(HSD_GObj* object, float frame)
{
    uint32_t handle = object_handle(object);
    after_native();
    m3d_vm_call_original_f32(5, web_dedede_walk, &handle, 1, &frame, 1);
    before_native();
}
static void web_dedede_walk_check(HSD_GObj* object, uint32_t callback)
{
    if (!object || actor(object)->index != 5 || callback != web_dedede_walk)
        m3d_vm_fail("Unexpected Dedede walk callback");
    ftWalkCommon_800DFEC8(object, web_dedede_walk_enter);
}
''' + anchor)
anchor = '        const char* names[2]={"SpecialS_BreakDetach"'
assert source.count(anchor) == 1
file.write_text(source.replace(anchor, '''        uint32_t spit=m3d_vm_symbol(5,"AS_EnterStarSpitState");
        if (!spit) m3d_vm_fail("Missing Dedede star spit state");
        const struct M3dNativeCall spit_hook={spit,(void(*)(void))web_star_spit,M3D_VOID,2,
            {M3D_OBJECT,M3D_OBJECT},{-1,-1},{1,1}};
        m3d_native_register(&spit_hook);
        web_dedede_walk=m3d_vm_symbol(5,"SpecialN_ASWalk");
        if (!web_dedede_walk) m3d_vm_fail("Missing Dedede walk state");
        const struct M3dNativeCall walk_hook={0x800dfec8,(void(*)(void))web_dedede_walk_check,M3D_VOID,2,
            {M3D_OBJECT,M3D_U32},{-1,-1},{1,0}};
        m3d_native_register(&walk_hook);
''' + anchor))
