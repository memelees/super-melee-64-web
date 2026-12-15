"""Append combat to the existing, same-area CoopDX player update."""


def add_duel(root):
    path = root / 'src/pc/network/packets/packet_player.c'
    text = path.read_text()
    # fixed_network.py checks sender identity and sizeof(PacketPlayerData)
    # before dispatch. Never decode a peer-provided offset or size here.
    if 'bool fixed_player_size(unsigned n)' not in text:
        raise ValueError('Apply fixed_network before duel')
    for before, after in [
        ('#include <stddef.h>', '''#include <stddef.h>
#include <emscripten.h>'''),
        ('    s32 dialogId;', '''    s32 dialogId;
    u8 duel[1280];'''),
        ('    read_packet_data(&data, &gMarioStates[localIndex]);', '''
    read_packet_data(&data, &gMarioStates[localIndex]);
    EM_ASM({
        var send = window.parent.__sm64Transmit;
        if (send) send(HEAPU8.subarray($0, $0 + $1), $2);
    }, data.duel, sizeof(data.duel), gNetworkPlayerLocal->globalIndex);'''),
        ('    np->currPositionValid = true;', '''    np->currPositionValid = true;
    EM_ASM({
        var recv = window.parent.__sm64Receive;
        if (recv) recv(HEAPU8.subarray($0, $0 + $1), $2, $3, $4, $5, $6, $7);
    }, data.duel, sizeof(data.duel), gNetworkPlayerLocal->globalIndex,
       np->localIndex, np->globalIndex, data.pos[0], data.pos[1], data.pos[2]);'''),
        # The ordinary four-tick heartbeat can miss a two-frame attack.
        ('    bool shouldSend = (sTicksSinceSend > 2)', '''    bool shouldSend = (sTicksSinceSend > 2)
        || EM_ASM_INT({
            var send = window.parent.__sm64Transmit;
            return send && send() ? 1 : 0;
        })''')
    ]:
        if text.count(before) != 1:
            raise ValueError(f'Unexpected source boundary in {path}: {before}')
        text = text.replace(before, after)
    path.write_text(text)
