from pathlib import Path
p = Path("local/src/melee/gm/gmscene.c")
s = p.read_text()
key="    while (temp_r25->unk_C == 0) {"
if "web_battle_enter" not in s:
    assert s.count(key)==1
    s=s.replace(key, """    extern void web_battle_enter(void (*)(void));
    web_battle_enter(on_frame);
"""+key)
    s += """
void web_battle_run(void (*on_frame)(void)) {
    HSD_PadFlushQueue(HSD_PAD_FLUSH_QUEUE_THROWAWAY);
    fn_800195FC();
    lb_800195D0();
    gm_RunSimTick(on_frame, &gm_80479D58);
    gm_80479D58.unk_4++;
}
"""
    p.write_text(s)

import runpy
runpy.run_path(str(Path(__file__).with_name('world.py')))
runpy.run_path(str(Path(__file__).with_name('contacts.py')))
runpy.run_path(str(Path(__file__).with_name('world-pads.py')))
runpy.run_path(str(Path(__file__).with_name('campaign.py')))
