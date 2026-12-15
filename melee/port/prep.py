from pathlib import Path
import re,sys
pc=Path(sys.argv[1])
dst=Path('generated')
dst.mkdir(exist_ok=True)
aur=pc/'extern/aurora/lib/dolphin/os'
for name in ['OSArena.cpp','OSAddress.cpp']:
    src=(aur/name).read_text().replace('#include "internal.hpp"','''#include <stdint.h>
#define POINTER_ADD(addr,offset) (static_cast<unsigned char*>(addr)+(offset))
constexpr uintptr_t ARENA_START_OFFSET=0x4000;
extern "C" { extern void *MEM1Start,*MEM1End; }
''').replace('void AuroraInitArena()', 'extern "C" void AuroraInitArena()')
    (dst/name).write_text(src)
# Use the GameCube heap implementation intact. Omit native debug-only heap
# ownership backtraces, SDL/fmt logging and the C++ standard library link.
src=(aur/'OSAlloc.cpp').read_text().replace('#include "../../logging.hpp"', '#include <cstdio>')
start=src.index('static aurora::Module AllocLog')
end=src.index(';',start)+1
src=src[:start]+'''struct {
    template<typename... Args> [[noreturn]] void fatal(const char *why, Args...) {
        fprintf(stderr,"OSHeap: %s\\n",why);
        abort();
    }
    template<typename... Args> void info(const char*,Args...) {}
} AllocLog;'''+src[end:]
src=src.replace('static const bool sCanary = getenv("MELEE_HEAP_CHECK") != nullptr;', 'constexpr bool sCanary = false;')
src=src[:src.index('using OwnerTrace')] + 'static void recordOwner(const void*){}\nstatic void forgetOwner(const void*){}\n'+src[src.index('static uintptr_t roundUp32'):]
src=src[:src.index('[[noreturn]] static void reportBrokenHeader')]+'static void checkCanaries(const char*){}\n'+src[src.index('\n}',src.index('static void checkCanaries'))+2:]
(dst/'OSAlloc.cpp').write_text(src)
# Single threaded port: keep game alarm ordering, interrupt nesting, async DVD
# and ARQ delivery, and reporting. All waits progress virtual time.
s=(pc/'src/pc/os.c').read_text().replace('#include <SDL3/SDL_timer.h>', '#include <stdint.h>\nvoid web_os_wait(OSTime);')
s=s[:s.index('#ifdef __EMSCRIPTEN__\nstatic pthread_mutex_t')]+s[s.index('static __thread int s_intr_depth'):]
s=s.replace('__thread ','').replace('static int s_is_game_thread;', 'static int s_is_game_thread=1;')
s=re.sub(r'^.*(?:pthread_|init_intr_mutex).*\n', '', s, flags=re.M)
s=s[:s.index('#include "pc/input_poll.h"')]+'void pc_platform_init(void){s_is_game_thread=1;}\n'+s[s.index('/* ---- reporting'):]
s=s.replace('extern void browser_yield(void);\n        browser_yield();','web_os_wait(wait);')
s=s.replace('extern void browser_yield(void);\n    browser_yield();','web_os_wait(0);')
(dst/'os.c').write_text(s)
