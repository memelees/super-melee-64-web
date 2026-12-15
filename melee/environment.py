# SPDX-License-Identifier: GPL-3.0-or-later
"""Install the supplied adventure callbacks in a fresh browser build tree.

Run from the directory containing local/. Only the game-side traversal and
power-up routines are needed. The host owns the mesh, renderer and respawns.
"""
from pathlib import Path

src = Path("local/src")
smb = src / "pc/smb"


def replace_once(source, start, replacement):
    if source.count(start) != 1:
        raise ValueError(f"Missing or ambiguous fighter callback {start!r}")
    return source.replace(start, replacement, 1)


# Keep the original lane-local physics. The browser host passes sampled
# terrain rather than a second copy of the course's triangle tree.
parts = ("melee_walljump.inc", "melee_powerups.inc", "melee_environment.inc")
(smb / "environment_parts.inc").write_text("\n".join((smb / name).read_text() for name in parts))

path = src / "melee/ft/fighter.c"
text = path.read_text()
if "smb_native_water_before_input" not in text:
    text = replace_once(text, "            if (fp->input_cb) {", """            if (!smb_native_water_before_input(fp) &&
                !smb_native_wall_before_input(fp) && fp->input_cb) {""")
    text = replace_once(text, "        if (fp->phys_cb) {",
                        "        if (!smb_native_travel_physics(fp) && fp->phys_cb) {")
    text = replace_once(text, "            fp->phys_cb(gobj);",
                        "            fp->phys_cb(gobj);\n            smb_native_water_physics(fp);")
    text = replace_once(text, "    ftCo_800D3158(gobj);",
                        "    smb_native_slide_velocity(fp);\n    ftCo_800D3158(gobj);")
    path.write_text("""#include <melee/ft/types.h>
extern int smb_native_water_before_input(Fighter*);
extern int smb_native_wall_before_input(Fighter*);
extern int smb_native_travel_physics(Fighter*);
extern void smb_native_water_physics(Fighter*);
extern void smb_native_slide_velocity(Fighter*);
""" + text)

# Adventure manages 19 fighter/proxy seats. A full world match has a real
# fighter in each slot and supplies the local stick and water surface per seat.
water = smb / "melee_traversal.inc"
text = water.read_text()
assert text.count(">=19") == 3 and text.count("seat<19") == 1
text = text.replace(">=19", ">=(world_ready ? GM_MAX_PLAYERS : 19)")
text = text.replace("seat<19", "seat<(world_ready ? GM_MAX_PLAYERS : 19)")
text = replace_once(text, "    unsigned buttons=host_environment.buttons;", """
    if (world_ready && (!campaign_mode || fp->player_idx)) {
        const float *row = world_data[fp->player_idx];
        if (campaign_mode || row[2] || fp->is_sub_fighter) {
            *depth = fp->input.lstick[0].y > .3f ? 1 : fp->input.lstick[0].y < -.3f ? -1 : 0;
            *along = fp->input.lstick[0].x * .8f;
            return fminf(1, fabsf(fp->input.lstick[0].x));
        }
        unsigned buttons = (unsigned)row[3];
        *depth = !!(buttons & 8) - !!(buttons & 0x40);
        float c = cosf(row[6]), s = sinf(row[6]), lx, lz;
        m3d_GetLane(fp, &lx, &lz);
        *along = ((row[4]*c-row[5]*s)*lx - (row[4]*s+row[5]*c)*lz) * .8f;
        return fminf(1, hypotf(row[4], row[5]));
    }
    unsigned buttons=host_environment.buttons;""")
water.write_text(text)
