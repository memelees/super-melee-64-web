from pathlib import Path


def patch(name, old, new):
    path = Path('local/src') / name
    source = path.read_text()
    if new in source:
        return
    assert source.count(old) == 1, name
    path.write_text(source.replace(old, new))


# UCF history is indexed by fighter player_idx, not physical controller port.
for ext in ('h', 'c'):
    patch('melee/ft/kinds/ftCommon/ftCo_Turn.' + ext,
          'ftCo_ucf_raw_x[4][3]', 'ftCo_ucf_raw_x[32][3]')

# Changing a slot's character or eliminating it removes a fighter mid-match.
# Each live article gets one final callback to clear references to the fighter.
# Run that callback before Akaneia removes the departing fighter's VM handle.
patch('melee/ft/fighter.c', '    it_8026B7F8(fp->gobj);',
      '    if (!early_item_release) it_8026B7F8(fp->gobj);')
patch('melee/ft/fighter.c', '    if (ftData_OnUserDataRemove[kind]) {',
      '''    bool early_item_release = m3d_room_enabled() && kind >= 33;
    if (early_item_release) it_8026B7F8(fp->gobj);
    if (ftData_OnUserDataRemove[kind]) {''')

# A vanilla fighter may never have come in contact with an Akaneia article.
# Give the article's VM a reference under its owner's context before the
# two-argument cleanup callback. The helper reuses an existing handle.
patch('pc/m3d_items.c', '#include "m3d_akaneia.h"',
      '#include "m3d_akaneia.h"\n#include "m3d_room_io.h"')
patch('pc/m3d_items.c', '    uint32_t args[2]={m3d_akaneia_object_export(object,1),two',
      '''    if (two && other && m3d_room_enabled())
        m3d_akaneia_item_created(other, object);
    uint32_t args[2]={m3d_akaneia_object_export(object,1),two''')

# Native items and fighters both take camera subjects, even without a
# renderer. A full room can have 64 bodies and 256 tracked items. Vanilla
# Camera_80029044 spins forever if the preallocated list is exhausted.
patch('melee/gm/gmvs.c', '    Camera_Init(70);',
      '    Camera_Init(m3d_lab_count() > 1 ? GM_MAX_PLAYERS * 2 + 256 : 70);')

# Some Akaneia fighters expose their entire native process chain to the
# guest CPU module. 32 copies of Diddy or Tails exceed the stock 512 slots.
for name in ('pc/m3d_akaneia.c', 'pc/m3d_akaneia_web.c'):
    if name.endswith('_web.c') and not (Path('local/src') / name).exists():
        continue  # Generated later in a clean build.
    patch(name, '} processes[512];', '} processes[64 * GM_MAX_PLAYERS];')
    patch(name, 'if(i==512 || !native)m3d_vm_fail("Native process registry',
          'if(i==sizeof processes / sizeof processes[0] || !native)m3d_vm_fail("Native process registry')

# Diddy's SpecialS_ThrowDetach restores a captured fighter's jump count.
# The Akaneia actor already exports these bytes. Map just the corresponding
# jump counters of borrowed retail opponents, alongside their input timers.
patch('pc/m3d_targets.c', '{0x182c,0x3c},{0x1974,0x18}',
      '{0x182c,0x3c},{0x1968,2},{0x1974,0x18}')
patch('pc/m3d_targets.c', '    m3d_guest_region_host(v+0x670,0x1c,&fp->active_timer);',
      '''    m3d_guest_region_host(v+0x670,0x1c,&fp->active_timer);
    _Static_assert(offsetof(Fighter, x1969_walljumpUsed) == offsetof(Fighter, x1968_jumpsUsed) + 1,
                   "Adjacent jump counters");
    m3d_guest_region_host(v+0x1968,2,&fp->x1968_jumpsUsed);''')
patch('pc/m3d_targets.c', '    if(offset>=0x670 && offset+size<=0x68c)return 1;',
      '''    if(offset>=0x670 && offset+size<=0x68c)return 1;
    if(offset>=0x1968 && offset+size<=0x196a)return 1;''')
