"""Prepare an isolated checkout of the ROM-loading web port for Adventure."""
from pathlib import Path
from subprocess import check_output
from fixed_network import patched_sources
import sys

REVISION = '1277ec162448cbb8944100a8411ec6bb394c9d10'
source = Path(sys.argv[1]).resolve()
here = Path(__file__).resolve().parent

def git(*args):
    return check_output(['git', '-C', source, *args]).decode()

if git('rev-parse', 'HEAD').strip() != REVISION:
    raise SystemExit('Unsupported CoopDX checkout')

def update(path, text):
    path = source / path
    if not path.exists() or path.read_text() != text:
        path.write_text(text)

def edit(path, *edits):
    text = git('show', 'HEAD:' + path)
    for before, after in edits:
        if text.count(before) != 1:
            raise ValueError(f'Unexpected source boundary in {path}: {before}')
        text = text.replace(before, after)
    update(path, text)

# Keep the upstream web linker and the language resources only. The launcher
# supplies a single local cartridge, never a mod, URL or prebuilt save.
edit('Makefile',
    ('\t  guLookAtRef.c \\\n', ''),
    ('    $(if $(wildcard mods),--preload-file mods@/sm64coopdx/mods) \\\n', ''),
    ('    $(if $(wildcard dynos),--preload-file dynos@/sm64coopdx/dynos) \\\n', ''),
    ('--shell-file src/pc/web/shell.html', '--shell-file src/pc/web/shell.html -g0'))
for folder, name in [('pc','adventure'), ('game','fighters'), ('game','movement'),('game','enemies')]:
    filename = name + '.inc.c'
    update('src/'+folder+'/'+filename[:-1]+'h', (here / filename).read_text())

edit('src/pc/pc_main.c',
    ('static void web_auto_network(void) {', '#include "adventure.inc.h"\nstatic void web_auto_network(void) {'),
    ("var j = params.get('join') || '';", "var j = '';"),
    ("var h = params.get('host') || '';", "var h = '';"),
    ("var r = params.get('room') || '';", "var r = window.adventureOptions.room;"),
    ('    configfile_load();', '    configfile_load();\n    adventure_setup();'),
    ('''            // Register with lobby server
            bool unlisted = EM_ASM_INT({ return localStorage.getItem('sm64coopdx_unlisted') === 'true' ? 1 : 0; });
            ns_web_lobby_register(sWebRoomParam, unlisted);''', ''),
    ('            sProf_ticks++;', '            adventure_tick();\n            sProf_ticks++;'),
    ("console.error('[Web] gameLoop exception:', e);","window.adventureError('The adventure stopped. Rejoin from the fighter screen.'); console.error(e); return;"),
    ('var _bgTimeout = null;', 'var _raf = null; var _bgTimeout = null;'),
    ('                _bgTimeout = null;\n                requestAnimationFrame(gameLoop);',
     '                _bgTimeout = null;\n                _raf = requestAnimationFrame(gameLoop);'),
    ("if (!document.hidden && _bgTimeout === null) {", """cancelAnimationFrame(_raf);
            clearTimeout(_bgTimeout);
            if (document.hidden) {
                _bgTimeout = setTimeout(gameLoop, 50);
            } else {"""),
    ('// Tab became visible again — switch back to rAF\n                requestAnimationFrame(gameLoop);',
     '_bgTimeout = null; _raf = requestAnimationFrame(gameLoop);'),
    ('        requestAnimationFrame(gameLoop);\n    });','        _raf = requestAnimationFrame(gameLoop);\n    });'))
edit('src/game/rendering_graph_node.c',
    # The renderer always requests a fixed reflection basis. The unused
    # view matrix and the proprietary SDK helper can both be dropped.
    ('''    Mtx lMtx;
    guLookAtReflect(&lMtx, &lookAt, 0, 0, 0, /* eye */ 0, 0, 1, /* at */ 1, 0, 0 /* up */);''',
     '''    lookAt.l[0].l.dir[1] = 127;
    lookAt.l[1].l.dir[0] = 127;'''),
    ('void patch_mtx_before(void) {', '#include "fighters.inc.h"\nvoid patch_mtx_before(void) {\n    adventure_begin();'),
    ('    gCamSkipInterp = 0;', '    adventure_draw(delta, translateCamSpace ? &camInterp : NULL);\n    gCamSkipInterp = 0;'),
    ('static void geo_append_display_list(void *displayList, s16 layer) {',
     'static void geo_append_display_list(void *displayList, s16 layer) {\n    if (adventure_hide(displayList)) return;'),
    ('gCurGraphNodeObject = (struct GraphNodeObject *) node;',
     'gCurGraphNodeObject = (struct GraphNodeObject *) node;\n                adventure_object(node);'))
edit('src/game/hud.c',
    ('void render_hud_mario_lives(void) {', '''extern const u8 *adventureStock;
void render_hud_mario_lives(void) {'''),
    ('gMarioState->character->hudHeadTexture.texture',
     'adventureStock ? (const Texture *)adventureStock : gMarioState->character->hudHeadTexture.texture'))
edit('src/game/camera.c',
    ('    update_lakitu(c);', '''    update_lakitu(c);
    extern void adventure_wing_camera(struct Camera *);
    adventure_wing_camera(c);'''))
edit('src/game/mario.c',
    ('        while (inLoop) {', '''        if (adventure_step(gMarioState)) inLoop = FALSE;
        while (inLoop) {'''),
    ('s32 execute_mario_action(UNUSED struct Object *o) {',
     '#include "movement.inc.h"\ns32 execute_mario_action(UNUSED struct Object *o) {'),
    ('        update_mario_inputs(gMarioState);','        update_mario_inputs(gMarioState);\n        adventure_movement(gMarioState);'))
edit('src/pc/controller/controller_entry_point.c',
    ('#include "macros.h"', '#include "macros.h"\n#include <emscripten.h>'),
    ('    web_touch_apply_stick(&pad->stick_x, &pad->stick_y);', '''    unsigned control = EM_ASM_INT({return window.parent.__sm64Pad();});
    pad->button = control & 65535;
    pad->stick_x = (s8)(control >> 16);
    pad->stick_y = (s8)(control >> 24);
    pad->ext_stick_x = pad->ext_stick_y = 0;'''))
edit('src/pc/gfx/gfx_sdl2.c',
    ('static void gfx_sdl_main_loop(void (*run_one_game_iter)(void)) {',
     '''EMSCRIPTEN_KEEPALIVE
void adventure_resize(int w, int h) {
    if (wnd && w > 0 && h > 0 && w <= 4096 && h <= 4096) SDL_SetWindowSize(wnd, w, h);
}

static void gfx_sdl_main_loop(void (*run_one_game_iter)(void)) {'''))
edit('src/pc/web/web_main.c',
    ("localStorage.setItem('sm64coopdx_save', btoa(bin));","window.adventureSave(btoa(bin));"),
    ("localStorage.setItem('sm64coopdx_config', data);", "void data;"))
def original(path):
    if path == 'src/pc/web/web_main.c':
        return (source / path).read_text()
    return git('show', 'HEAD:' + path)

for path, text in patched_sources(original).items():
    update(path, text)

from occlusion import add_occlusion
add_occlusion(edit)

from duel import add_duel
add_duel(source)
