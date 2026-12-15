// Compiled into the WebAssembly host. The room host owns the save slot.
// Only input and identity cross the boundary during gameplay.
#include "game/save_file.h"
#include "game/area.h"
#include "game/level_update.h"
#include "pc/network/network.h"

extern void adventure_set_fighter(int first, int second, int costume);

static void adventure_setup(void) {
    EM_ASM({
        stringToUTF8(window.adventureOptions.tag, $0, $1);
    }, configPlayerName, sizeof(configPlayerName));
    int id = EM_ASM_INT({
        var opt = window.adventureOptions;
        return (opt.fighter.charCodeAt(0) << 16) | (opt.fighter.charCodeAt(1) << 8) | opt.costume;
    });
    adventure_set_fighter(id >> 16, (id >> 8) & 255, id & 255);
    configPlayerModel = 0;
    configSkipIntro = true;
    configNametags = true;
    configHostSaveSlot = 1;
    configAmountOfPlayers = MAX_PLAYERS;
    configPlayerInteraction = PLAYER_INTERACTIONS_NONE;
    configBubbleDeath = true;
    configStayInLevelAfterStar = 0;
    configMasterVolume = EM_ASM_INT({return window.adventureOptions.muted ? 0 : 68;});
    configWindow.w = EM_ASM_INT({return window.adventureSize()[0];});
    configWindow.h = EM_ASM_INT({return window.adventureSize()[1];});
}

EMSCRIPTEN_KEEPALIVE
void adventure_mute(int muted) {
    configMasterVolume = muted ? 0 : 68;
}

EMSCRIPTEN_KEEPALIVE
void adventure_save(void) {
    if (gNetworkType == NT_SERVER && gCurrSaveFileNum == 1 && gSaveFileModified)
        save_file_do_save(0, TRUE);
}

static void adventure_tick(void) {
    static int ticks;
    if ((++ticks % 15) != 0 || gNetworkType == NT_NONE) return;
    adventure_save();
    int count = 0;
    for (int i = 0; i < MAX_PLAYERS; i++) count += gNetworkPlayers[i].connected != 0;
    EM_ASM({
        window.adventureReport($0,$1,$2,$3,$4,$5);
    }, gNetworkType == NT_SERVER, count, gCurrLevelNum, gCurrAreaIndex, gCurrActStarNum, save_file_get_total_star_count(0,0,24));
}
