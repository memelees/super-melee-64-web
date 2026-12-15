"""Use the desktop network owner and paired-grab routines, without diagnostics."""
from pathlib import Path
from shutil import copyfile
import runpy

here = Path(__file__).resolve().parent
dest = Path('local/src/pc/smb')
dest.mkdir(exist_ok=True)
source = here / "desktop"
for f in list(source.glob("melee_*.inc")) + [source/"bridge_protocol.h"]:
    copyfile(f, dest/f.name)
for f in here.glob("*.inc.c"):
    copyfile(f, dest.parent/f.name)

# Only the native damage, contact and capture routines are needed here.
parts = ("melee_damage_events.inc", "melee_network_combat.inc", "melee_network_grab.inc")
(dest / "contacts.inc").write_text("\n".join((dest / name).read_text() for name in parts))

path = Path('local/src/melee/ft/fighter.c')
text = path.read_text()
for a, b in [
    ('    fp->x8_spawnNum = Fighter_NewSpawn_80068E40();', '    smb_native_damage_reset(fp);'),
    ('        fp->dmg.x1830_percent += damage_amount;', '        smb_native_damage_applied(fp, damage_amount);'),
]:
    assert text.count(a) == 1, a
    text = text.replace(a, a+'\n'+b if 'reset' in b else b+'\n'+a)
path.write_text('#include <melee/ft/types.h>\nextern void smb_native_damage_applied(Fighter*,float);\n'
                'extern void smb_native_damage_reset(Fighter*);\n'+text)
for patch in ('proxy-hooks.py', 'environment.py'):
    runpy.run_path(str(here/patch))
