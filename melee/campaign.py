# SPDX-License-Identifier: GPL-3.0-or-later
"""Let incoming human attacks reach the area's native CPU roster."""
from pathlib import Path

smb = Path('local/src/pc/smb')
names = ('melee_damage_events.inc', 'melee_network_combat.inc', 'melee_network_grab.inc')
text = '\n'.join((smb / name).read_text() for name in names)


def replace(old, new):
    global text
    assert text.count(old) == 1, old
    text = text.replace(old, new)


# Incoming peers still use desktop network IDs. A victim can occupy any
# physical seat in a campaign, including a high seat with a partner.
replace('net_victims[19][19]', 'net_victims[19][GM_MAX_PLAYERS]')
replace('net_victim_cursor[19][19]', 'net_victim_cursor[19][GM_MAX_PLAYERS]')
replace('for(unsigned seat=0;seat<19;seat++)for(unsigned sub=0;sub<2;sub++) {',
        'for(unsigned seat=0;seat<(campaign_mode?GM_MAX_PLAYERS:19);seat++)for(unsigned sub=0;sub<2;sub++) {')
replace('        if(seat>3&&!smb_native_grab_borrowed(seat,sub))continue;',
        '''        if (campaign_mode && peer && peer < 16 && !campaignReserved(seat)) {
            // Followers receive authoritative positions and percentages.
            if (!world_data[seat][0] || !world_data[seat][2]) continue;
        } else if(seat>3&&!smb_native_grab_borrowed(seat,sub))continue;''')
replace('        fp->dmg.x1838_percentTemp=state->damage;',
        '''        if (campaign_mode && attacker)
            fp->dmg.x18c4_source_ply = attacker->player_idx;
        fp->dmg.x1838_percentTemp=state->damage;''')
replace('smb_net_damage(fp,best,best_attacker);smb_net_queue',
        '''smb_net_damage(fp,best,best_attacker);
            if (campaign_mode && !sub && !campaignReserved(seat))
                campaign_net_percent[seat] = fp->dmg.x1830_percent;
            smb_net_queue''')
(smb / 'contacts.inc').write_text(text)
