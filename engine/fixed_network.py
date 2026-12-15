#!/usr/bin/env python3
"""Restrict the pinned CoopDX Web engine to peer gameplay and save synchronization.

Run once on a clean source tree. All edits are checked before writing.
The web transport assigns client slots. No mod negotiation or lobby is needed.
"""
import re
import sys
from pathlib import Path

def one(text,before,after):
    if text.count(before)!=1:raise ValueError('Network safety boundary: '+before[:90])
    return text.replace(before,after)

def function(text,name,replacement):
    match=re.search(r'^\w[^\n;]*\b'+re.escape(name)+r'\([^;]*?\)\s*\{',text,re.M)
    if not match:raise ValueError('Network safety function: '+name)
    start=match.start();at=match.end();depth=1
    # Ignore comments and quoted strings while finding the complete function.
    token=re.compile(r'/\*.*?\*/|//[^\n]*|"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'|[{}]',re.S)
    for item in token.finditer(text,at):
        if item.group()=='{':depth+=1
        elif item.group()=='}':
            depth-=1
            if not depth:return text[:start]+replacement+text[item.end():]
    raise ValueError('Unclosed function: '+name)

def patched_sources(original):
    result={}
    path='src/pc/network/packets/packet_read_write.c';source=original(path)
    source=function(source,'packet_write',r'''void packet_write(struct Packet* packet, void* data, u16 length) {
    if(!packet)return;
    if(packet->error||packet->writeError)return;
    if(!length)return; /* Native callers use NULL,0 for an empty field. */
    if(!data||packet->cursor>PACKET_LENGTH-sizeof(u32)||
       length>PACKET_LENGTH-sizeof(u32)-packet->cursor) {
        packet->error=true;packet->writeError=true;return;
    }
    memcpy(packet->buffer+packet->cursor,data,length);
    packet->cursor+=length;packet->dataLength=packet->cursor;
}''')
    source=function(source,'packet_read',r'''void packet_read(struct Packet* packet, void* data, u16 length) {
    if(!packet||packet->error)return;
    if(!length)return;
    if(!data||packet->dataLength>PACKET_LENGTH-sizeof(u32)||
       packet->cursor>packet->dataLength||length>packet->dataLength-packet->cursor) {
        packet->error=true;return;
    }
    memcpy(data,packet->buffer+packet->cursor,length);packet->cursor+=length;
}''')
    source=one(source,'u8 packet_initial_read(struct Packet* packet) {',r'''u8 packet_initial_read(struct Packet* packet) {
    if(!packet||packet->error||packet->dataLength<5||packet->dataLength>PACKET_LENGTH-sizeof(u32))return FALSE;
    packet->cursor=3;packet->orderedFromGlobalId=0;packet->orderedGroupId=0;packet->orderedSeqId=0;
    packet->courseNum=packet->actNum=packet->areaIndex=0;packet->levelNum=0;''')
    source=one(source,'    // don\'t drop packet\n    return TRUE;',r'''    if((flags&0xf0)||(packet->levelAreaMustMatch&&packet->levelMustMatch)||
       (packetIsOrdered&&(!packet->orderedGroupId||!packet->orderedSeqId||packet->orderedFromGlobalId>=MAX_PLAYERS)))packet->error=true;
    return !packet->error;''')
    source=one(source,'u32 packet_hash(struct Packet* packet) {','u32 packet_hash(struct Packet* packet) {\n    if(!packet||packet->dataLength>PACKET_LENGTH-sizeof(u32))return 0;')
    source=one(source,'bool packet_check_hash(struct Packet* packet) {','bool packet_check_hash(struct Packet* packet) {\n    if(!packet||packet->error||packet->dataLength<5||packet->dataLength>PACKET_LENGTH-sizeof(u32))return false;')
    source=one(source,'    memset(dstPacket->buffer, 0, PACKET_LENGTH);',r'''    if(!srcPacket||!dstPacket)return;
    if(srcPacket->error||srcPacket->writeError||srcPacket->dataLength<5||srcPacket->dataLength>PACKET_LENGTH-sizeof(u32)) {
        memset(dstPacket,0,sizeof *dstPacket);dstPacket->error=true;dstPacket->writeError=true;return;
    }
    memset(dstPacket->buffer, 0, PACKET_LENGTH);''')
    source=one(source,'    dstPacket->orderedGroupId = srcPacket->orderedGroupId;','    dstPacket->orderedFromGlobalId = srcPacket->orderedFromGlobalId;\n    dstPacket->orderedGroupId = srcPacket->orderedGroupId;')
    source=one(source,'    u16* seqId = (u16*)&packet->buffer[PACKET_ORDERED_SEQ_ID_OFFSET];\n    *seqId = packet->orderedSeqId;','    memcpy(&packet->buffer[PACKET_ORDERED_SEQ_ID_OFFSET],&packet->orderedSeqId,sizeof packet->orderedSeqId);')
    result[path]=source
    path='src/pc/network/packets/packet.c';source=original(path)
    source=one(source,'#include "../network.h"','#include "../network.h"\n#include "../../fixed_network.h"')
    source=function(source,'packet_compress',r'''void packet_compress(struct Packet* p, u8** compBuffer, u32* compSize) {
    if(!compBuffer||!compSize)return;
    *compBuffer=NULL;*compSize=0;
    if(!p||p->error||p->writeError||p->dataLength<5||p->dataLength>PACKET_LENGTH-sizeof(u32))return;
    uLong sourceSize=p->dataLength+sizeof(u32);uLongf compressedLen=compressBound(sourceSize);
    increase_comp_buffer(compressedLen);
    if(sCompBuffer&&compress2(sCompBuffer,&compressedLen,p->buffer,sourceSize,Z_BEST_COMPRESSION)==Z_OK) {
        *compBuffer=sCompBuffer;*compSize=compressedLen;
    }
}''')
    source=function(source,'packet_decompress',r'''bool packet_decompress(struct Packet* p, u8* compBuffer, u32 compSize) {
    if(!p||!compBuffer||!compSize||compSize>compressBound(PACKET_LENGTH))return false;
    p->dataLength=0;uLongf decompSize=PACKET_LENGTH;
    if(uncompress(p->buffer,&decompSize,compBuffer,compSize)!=Z_OK||decompSize<5+sizeof(u32)||decompSize>PACKET_LENGTH)return false;
    p->dataLength=(u16)(decompSize-sizeof(u32));return true;
}''')
    source=one(source,'void packet_process(struct Packet* p) {\n    if (gNetworkType == NT_NONE) { return; }','void packet_process(struct Packet* p) {\n    if (!p||p->error||gNetworkType == NT_NONE) { return; }')

    source=one(source, '    u8 packetType = (u8)p->buffer[0];', '''    if (!packet_initial_read(p) || !fixed_receive_allowed(p)) return;
    u8 packetType = (u8)p->buffer[0];''')
    source=one(source, '    if (packet_initial_read(p)) {', '    if (!p->error) {')
    source=one(source, '    if (p->requestBroadcast) {', '    if (!p->error && p->requestBroadcast) {')
    source=one(source, 'network_send_kick(0, EKT_BANNED);','network_send_kick(p->localIndex, EKT_BANNED);')
    source=function(source, 'packet_spoofed', '''bool packet_spoofed(struct Packet* p, u8 id) {
    return !fixed_sender(p, id);
}''')
    result[path]=source
    path='src/pc/network/packets/packet_ordered.c';source=original(path)
    source=one(source,'    u8 globalId = p->orderedFromGlobalId;\n    if (globalId > MAX_PLAYERS) { return; }', '    if(!p||p->error)return;\n    u8 globalId = p->orderedFromGlobalId;\n    if (globalId >= MAX_PLAYERS) { return; }')
    source=one(source,'    opl = calloc(1, sizeof(struct OrderedPacketList));','    opl = calloc(1, sizeof(struct OrderedPacketList));\n    if(!opl)return;')
    source=one(source,'    opt = malloc(sizeof(struct OrderedPacketTable));','    opt = malloc(sizeof(struct OrderedPacketTable));\n    if(!opt)return;')
    source=source.replace('if (globalIndex > MAX_PLAYERS)', 'if (globalIndex >= MAX_PLAYERS)')
    result[path]=source
    path='src/pc/network/network.c';source=original(path)

    source=one(source, '#include "network.h"', '#include "network.h"\n#include "../fixed_network.h"')
    source=function(source, 'network_allow_mod_dev_mode', 'bool network_allow_mod_dev_mode(void) { return false; }')
    source=function(source, 'network_allow_unknown_local_index', '''bool network_allow_unknown_local_index(enum PacketType type) {
    return type == PACKET_JOIN_REQUEST || type == PACKET_KICK || type == PACKET_ACK;
}''')
    source=one(source, '    // receive packet\n', '''    if (!data || !dataLength || dataLength > PACKET_LENGTH || !gNetworkSystem) return;
    if (localIndex >= MAX_PLAYERS && localIndex != UNKNOWN_LOCAL_INDEX) return;
    // receive packet\n''')
    source=one(source, '    if (localIndex != UNKNOWN_LOCAL_INDEX && localIndex != 0) {', '''    if (!fixed_type(p.buffer[0]) || !packet_check_hash(&p)) return;
    if (localIndex != UNKNOWN_LOCAL_INDEX && localIndex != 0) {''')
    source=one(source, '''    // subtract and check hash
    if (!packet_check_hash(&p)) {
        LOG_ERROR("invalid packet hash!");
        return;
    }
''', '')
    source=one(source, '    // set destination', '''    if (!fixed_type(p->packetType) || p->error || p->writeError ||
        p->dataLength < 5 || p->dataLength > PACKET_LENGTH - sizeof(u32) ||
        (localIndex >= MAX_PLAYERS && localIndex != PACKET_DESTINATION_SERVER)) return;
    // set destination''')
    source=one(source,'        djui_chat_box_create();', '')
    result[path]=source

    path='src/pc/network/packets/packet_reliable.c'
    source=original(path)
    source=one(source, 'network_send_to(0, &ack);', 'network_send_to(gNetworkType == NT_SERVER ? p->localIndex : 0, &ack);')
    source=one(source, 'if (node->p.seqId == seqId) {', '''if (node->p.seqId == seqId &&
            (gNetworkType == NT_CLIENT || node->p.localIndex == p->localIndex)) {''')
    source=one(source, '    node->p = *p;', '    if (!node) return;\n    node->p = *p;')
    result[path]=source

    path='src/pc/network/socket/socket_websocket.c'
    source=original(path)
    source=one(source, '        var data = pkt.data;', '''        var data = pkt.data;
        if (!(data instanceof Uint8Array) || !data.length || data.length > 3000 ||
            !Number.isInteger(slotId) || slotId < 0 || slotId >= 16) continue;''')
    source=one(source, '        if (sIsHostMode) {\n            // HOST MODE:', '''        if (sIsHostMode != (gNetworkType == NT_SERVER)) continue;
        if (sIsHostMode ? (slotId == 0 || slotId >= MAX_PLAYERS) : slotId != 0) continue;
        if (sIsHostMode) {
            // HOST MODE:''')
    source=one(source, '    sCurSocket = socket_initialize();', '''    sSentModListRequest = false;
    sCurSocket = socket_initialize();''')
    source=one(source, '    if (!sSentModListRequest && !sIsHostMode && peer_is_connected()) {', '''    if (gNetworkType == NT_CLIENT && !sSentModListRequest && !sIsHostMode && peer_is_connected()) {''')
    source=one(source, '        network_send_mod_list_request();', '''        if (!gNetworkServerAddr) gNetworkServerAddr = network_duplicate_address(0);
        network_send_join_request();''')
    source=one(source, '    sIsHostMode = peer_is_host();', '''    sIsHostMode = peer_is_host();
    if (sIsHostMode && gNetworkType == NT_SERVER) {
        int gone = EM_ASM_INT({
            return PeerNetwork.drainDisconnects ? PeerNetwork.drainDisconnects() : 0;
        });
        for (int i = 1; i < MAX_PLAYERS; ++i) {
            if ((gone & (1 << i)) && gNetworkPlayers[i].connected)
                network_player_disconnected(gNetworkPlayers[i].globalIndex);
        }
    }''')
    source=source.replace('sSentModListRequest','sSentJoinRequest').replace('mod list','join')
    source=one(source, '    memcpy(address, &sAddr[localIndex],', '    if (!address) return NULL;\n    memcpy(address, &sAddr[localIndex],')
    source=one(source, '    return !memcmp(addr1, addr2,', '    return addr1 && addr2 && !memcmp(addr1, addr2,')
    result[path]=source

    path='src/pc/network/version.h'
    result[path]=one(original(path), '#define SM64COOPDX_VERSION "v1.4.1"',
                     '#define SM64COOPDX_VERSION "SuperMelee64-web-1"')
    path='src/pc/network/packets/packet_join.c';source=original(path)
    source=one(source,'#include "../network.h"','#include "../network.h"\n#include "../../fixed_network.h"')
    source=function(source,'network_receive_join_request',r'''void network_receive_join_request(struct Packet* p) {
    if(!p||p->error||gNetworkType!=NT_SERVER||p->cursor>p->dataLength||
       p->dataLength-p->cursor!=MAX_VERSION_LENGTH+1+sizeof(struct PlayerPalette)+MAX_CONFIG_STRING)return;
    char version[MAX_VERSION_LENGTH]={0},expected[MAX_VERSION_LENGTH]={0};
    packet_read(p,version,sizeof version);snprintf(expected,sizeof expected,"%s",get_version());
    if(p->error||memcmp(version,expected,sizeof version))return;
    packet_read(p,&sJoinRequestPlayerModel,sizeof(u8));packet_read(p,&sJoinRequestPlayerPalette,sizeof sJoinRequestPlayerPalette);
    packet_read(p,sJoinRequestPlayerName,sizeof sJoinRequestPlayerName);
    if(p->error)return;sJoinRequestPlayerName[sizeof sJoinRequestPlayerName-1]=0;
    memset(sJoinRequestDiscordId,0,sizeof sJoinRequestDiscordId);network_send_join(p);
}''')
    source=one(source,'void network_receive_join(struct Packet* p) {',r'''void network_receive_join(struct Packet* p) {
    if(!p||p->error||gNetworkType!=NT_CLIENT||!fixed_host(p)||p->cursor>p->dataLength||
       p->dataLength-p->cursor!=MAX_VERSION_LENGTH+1+sizeof(s16)+11+sizeof eeprom+1+sizeof(struct PlayerPalette)+MAX_CONFIG_STRING)return;''')
    source=one(source,'    if (memcmp(version, remoteVersion, MAX_VERSION_LENGTH) != 0) {','    if (memcmp(version, remoteVersion, MAX_VERSION_LENGTH) != 0) {\n        remoteVersion[MAX_VERSION_LENGTH-1]=0; /* Bound the error message too. */')
    source=one(source, '    network_player_connected(NPT_SERVER, 0, hostModel, &hostPalette, hostName, "0");', '''
    if (p->error || !myGlobalIndex || myGlobalIndex >= MAX_PLAYERS ||
        gCurrSaveFileNum < 1 || gCurrSaveFileNum > NUM_SAVE_FILES ||
        gServerSettings.maxPlayers < 2 || gServerSettings.maxPlayers > MAX_PLAYERS) return;
    hostName[sizeof hostName - 1] = 0;
    network_player_connected(NPT_SERVER, 0, hostModel, &hostPalette, hostName, "0");''')
    for line in ('djui_chat_box_create();','network_send_lua_sync_table_request();',
                 'mods_activate(&gRemoteMods);','djui_panel_modlist_create(NULL);'):
        source=one(source, '    '+line, '')
    result[path]=source

    path='src/pc/network/packets/packet_network_players.c'
    source=original(path)
    source=one(source, '    packet_read(p, &connectedCount, sizeof(u8));', '''    packet_read(p, &connectedCount, sizeof(u8));
    const size_t slotSize = 23 + sizeof(struct PlayerPalette) + MAX_CONFIG_STRING + 64;
    if (p->error || connectedCount > MAX_PLAYERS || !gNetworkPlayerLocal ||
        p->dataLength - p->cursor != connectedCount * slotSize) return;''')
    source=one(source, '        if (globalIndex >= MAX_PLAYERS) { continue; }', '''
        playerName[sizeof playerName - 1] = 0;
        discordId[sizeof discordId - 1] = 0;
        if (p->error || globalIndex >= MAX_PLAYERS) return;
        if (npType != (globalIndex == 0 ? NPT_SERVER :
            globalIndex == gNetworkPlayerLocal->globalIndex ? NPT_LOCAL : NPT_CLIENT)) return;''')
    result[path]=source

    path='src/pc/network/packets/packet_player_settings.c'
    result[path]=one(original(path), '    if (globalId == gNetworkPlayers[0].globalIndex || globalId > MAX_PLAYERS) {',
                     '''    playerName[sizeof playerName - 1] = 0;
    if (p->error || globalId == gNetworkPlayers[0].globalIndex || globalId >= MAX_PLAYERS) {''')
    path='src/pc/network/packets/packet_player.c'
    source=one(original(path), 'void network_receive_player(struct Packet* p) {',
               '''bool fixed_player_size(unsigned n) { return n == 1 + sizeof(struct PacketPlayerData); }

void network_receive_player(struct Packet* p) {
    if (!fixed_player_size(p->dataLength - p->cursor)) return;''')
    source=one(source, '    if (gNetworkType == NT_SERVER && *((u32*)(p->buffer + p->cursor + offsetof(struct PacketPlayerData, action))) == ACT_DEBUG_FREE_MOVE) {',
               '''    u32 action;
    memcpy(&action, p->buffer + p->cursor + offsetof(struct PacketPlayerData, action), sizeof action);
    if (gNetworkType == NT_SERVER && action == ACT_DEBUG_FREE_MOVE) {''')
    result[path]=source

    # Variable-length gameplay records need bounds even with a valid packet header.
    path='src/pc/network/packets/packet_area.c'
    source=one(original(path), '    if (syncId >= SYNC_ID_BLOCK_SIZE) { return; }',
               '    if (syncId >= SYNC_ID_BLOCK_SIZE || sRemoveSyncIdsIndex >= SYNC_ID_BLOCK_SIZE) return;')
    source=one(source, '    packet_read(p, &sRemoveSyncIdsIndex, sizeof(u32));', '''    u32 count = 0;
    packet_read(p, &count, sizeof(count));
    if (p->error || count > SYNC_ID_BLOCK_SIZE ||
        p->dataLength - p->cursor < count * sizeof(u32) + sizeof(u16)) return;
    sRemoveSyncIdsIndex = count;''')
    source=one(source,'    // read respawners', '''    if (p->error || p->dataLength - p->cursor != 32u * respawnerCount) return;
    // read respawners''')
    result[path]=source
    path='src/pc/network/packets/packet_spawn_objects.c'
    source=one(original(path),'    struct Object* spawned[MAX_SPAWN_OBJECTS_PER_PACKET] = { 0 };',
               '''    if (p->error || objectCount > MAX_SPAWN_OBJECTS_PER_PACKET ||
        p->dataLength - p->cursor != objectCount * (31 + sizeof(u32) * OBJECT_NUM_FIELDS)) return;
    struct Object* spawned[MAX_SPAWN_OBJECTS_PER_PACKET] = { 0 };''')
    source=one(source, '            // this object has a known parent', '''            if (i && data.parentId >= i) return;
            // this object has a known parent''')
    result[path]=source
    path='src/pc/network/packets/packet_level_macro.c'
    source=one(original(path),'    // read and execute macro deletions', '''    struct Area *area = &gAreaData[thisAreaIndex];
    if (!area->macroObjectsAltered) return;
    unsigned limit = 0;
    while (area->macroObjects[limit] != -1 && (area->macroObjects[limit] & 0x1FF) >= 31) limit += 5;
    // read and execute macro deletions''')
    idx='        packet_read(p, &index, sizeof(u16));'
    if source.count(idx)!=2: raise ValueError(path)
    result[path]=source.replace(idx,idx+'\n        if (p->error || index >= limit || index % 5 != 4) return;')
    path='src/pc/network/packets/packet_level_respawn_info.c'
    key='    packet_read(p, &areaIndex,       sizeof(s16));'
    result[path]=one(original(path),key,key+'\n    if (p->error || areaIndex < 0 || areaIndex >= MAX_AREAS) return;')

    result['src/pc/fixed_network.h']=GATE
    # Retain exported C function signatures for the native UI and web linker.
    for module in ('chat','command_mod','custom','download','global_popup','lua_custom',
                   'lua_sync_table','mod_list'):
        path=f'src/pc/network/packets/packet_{module}.c'
        methods=re.findall(r'^(?:void|u8) network_\w+\([^;\n]*\) \{', original(path), re.M)
        if not methods: raise ValueError(path)
        result[path]='#include "../network.h"\n'+''.join(
            method+(' return 0;' if method.startswith('u8 ') else '')+' }\n' for method in methods)

    path='src/pc/web/web_lobby.c'
    if 'web_lobby_fetch_rooms' not in original(path): raise ValueError(path)
    result[path]='''#include "web_lobby.h"
void web_lobby_on_room(int id,int n,int max,const char* v,const char* h,const char* d) {}
void web_lobby_on_query_finish(void) {}
bool ns_web_lobby_query(WebLobbyQueryCallbackPtr cb, WebLobbyQueryFinishCallbackPtr finish) {
    return false;
}
void ns_web_lobby_register(const char* room, bool unlisted) {}
void ns_web_lobby_unregister(void) {}
void ns_web_lobby_update(void) {}
void web_lobby_shutdown(void) {}
'''
    path='src/pc/mods/mods.c'
    source=original(path)
    for name, body in [('mods_init',''), ('mods_refresh_local',''), ('mods_shutdown',''),
                       ('mods_activate','mods_clear(&gActiveMods);'), ('mods_enable',''),
                       ('mods_generate_remote_base_path','return false;')]:
        source=stub(source,name,body)
    result[path]=source
    for path, name, body in [
        ('src/pc/mods/mod_import.c', 'mod_import_file', 'return false;'),
        ('src/pc/lua/smlua.c', 'smlua_load_script', 'return 1;'),
        ('src/pc/chat_commands.c', 'exec_chat_command', 'return false;'),
        ('src/pc/web/web_main.c', 'web_mod_import_file', 'return 0;'),
        ('src/pc/web/web_main.c', 'web_mods_set_enabled', ''),
        ('src/pc/web/web_main.c', 'web_mods_refresh', ''),
    ]:
        result[path]=stub(result.get(path,original(path)),name,body)
    return result


def stub(source, name, body):
    head=re.search(r'^\w+\s+'+re.escape(name)+r'\([^;\n]*\) \{',source,re.M)
    if not head: raise ValueError(name)
    return function(source,name,head.group()+' '+body+' }')


GATE=r'''#pragma once
#include "pc/network/version.h"
#include "game/area.h"
#include "game/save_file.h"
#include <string.h>
#ifdef COOPNET
#error Fixed web rooms require COOPNET=0
#endif

bool fixed_player_size(unsigned n);

static inline bool fixed_type(unsigned t) {
    switch (t) {
        case PACKET_ACK: case PACKET_PLAYER: case PACKET_OBJECT: case PACKET_SPAWN_OBJECTS:
        case PACKET_SPAWN_STAR: case PACKET_SPAWN_STAR_NLE: case PACKET_COLLECT_STAR:
        case PACKET_COLLECT_COIN: case PACKET_COLLECT_ITEM: case PACKET_JOIN_REQUEST:
        case PACKET_JOIN: case PACKET_KICK: case PACKET_KEEP_ALIVE: case PACKET_LEAVING:
        case PACKET_SAVE_FILE: case PACKET_SAVE_SET_FLAG: case PACKET_SAVE_REMOVE_FLAG:
        case PACKET_NETWORK_PLAYERS: case PACKET_DEATH: case PACKET_PING: case PACKET_PONG:
        case PACKET_CHANGE_LEVEL: case PACKET_CHANGE_AREA: case PACKET_LEVEL_AREA_REQUEST:
        case PACKET_LEVEL_REQUEST: case PACKET_LEVEL: case PACKET_AREA_REQUEST: case PACKET_AREA:
        case PACKET_SYNC_VALID: case PACKET_LEVEL_SPAWN_INFO: case PACKET_LEVEL_MACRO:
        case PACKET_LEVEL_AREA_INFORM: case PACKET_LEVEL_RESPAWN_INFO: case PACKET_CHANGE_WATER_LEVEL:
        case PACKET_PLAYER_SETTINGS: case PACKET_NETWORK_PLAYERS_REQUEST: case PACKET_REQUEST_FAILED:
            return true;
        default: return false;
    }
}

static inline bool fixed_host(const struct Packet *p) {
    return gNetworkType == NT_CLIENT && gNetworkServerAddr && p->addr &&
        gNetworkSystem->match_addr(gNetworkServerAddr, p->addr) &&
        (gNetworkPlayerServer ? p->localIndex == gNetworkPlayerServer->localIndex :
                                p->localIndex == UNKNOWN_LOCAL_INDEX);
}

static inline bool fixed_sender(const struct Packet *p, unsigned global) {
    if (!gNetworkPlayerLocal || global >= MAX_PLAYERS || global == gNetworkPlayerLocal->globalIndex) return false;
    if (gNetworkType == NT_CLIENT) {
        struct NetworkPlayer *np = network_player_from_global_index(global);
        return fixed_host(p) && np && np->connected;
    }
    return p->localIndex > 0 && p->localIndex < MAX_PLAYERS &&
        gNetworkPlayers[p->localIndex].connected && gNetworkPlayers[p->localIndex].globalIndex == global;
}

// Called before ACK, native dispatch, ordered queues or forwarding to other peers.
static inline bool fixed_receive_allowed(const struct Packet *p) {
    if (p->error || p->cursor > p->dataLength || !fixed_type(p->packetType)) return false;
    bool server = gNetworkType == NT_SERVER;
    bool direct = !p->requestBroadcast && p->destGlobalId == 0;
    const u8 *body = p->buffer + p->cursor;
    unsigned size = p->dataLength - p->cursor;
    if (p->destGlobalId >= MAX_PLAYERS && p->destGlobalId != PACKET_DESTINATION_BROADCAST) return false;
    if (server) {
        if (!p->localIndex || p->localIndex >= MAX_PLAYERS) return false;
        if (p->packetType == PACKET_JOIN_REQUEST) return direct && !p->orderedGroupId;
        if (!gNetworkPlayers[p->localIndex].connected) return false;
    } else {
        if (!fixed_host(p)) return false;
        if (p->packetType == PACKET_JOIN) return !p->orderedGroupId && !p->requestBroadcast && gNetworkSentJoin;
        if (p->packetType == PACKET_KICK) return !p->orderedGroupId && size == 1;
        if (!gNetworkPlayerLocal && p->packetType != PACKET_ACK) return false;
    }
    if (p->orderedGroupId && !fixed_sender(p, p->orderedFromGlobalId)) return false;
    switch (p->packetType) {
        case PACKET_ACK: return !p->requestBroadcast && size == 2;
        case PACKET_PLAYER: return fixed_player_size(size) && fixed_sender(p, body[0]);
        case PACKET_PLAYER_SETTINGS:
            return size == 2 + MAX_CONFIG_STRING + sizeof(struct PlayerPalette) && fixed_sender(p, body[0]);
        case PACKET_NETWORK_PLAYERS: return !server && size >= 1;
        case PACKET_NETWORK_PLAYERS_REQUEST: return server && direct && size == 0;
        case PACKET_LEAVING: return size == 1 && body[0] < MAX_PLAYERS && (!server || (direct && fixed_sender(p,body[0])));
        case PACKET_KEEP_ALIVE: return size == 0;
        case PACKET_PING: case PACKET_PONG: return size == 9 && body[0] < MAX_PLAYERS;
        case PACKET_COLLECT_STAR: {
            if (size != 31) return false;
            s16 file, course, star;
            memcpy(&file, body, 2); memcpy(&course, body + 2, 2); memcpy(&star, body + 28, 2);
            return file == gCurrSaveFileNum && course >= 0 && course <= COURSE_COUNT &&
                star >= 0 && star < 8 && body[30] <= 1;
        }
        case PACKET_SAVE_FILE: case PACKET_SAVE_SET_FLAG: case PACKET_SAVE_REMOVE_FLAG: {
            bool save = p->packetType == PACKET_SAVE_FILE;
            if (size != (save ? 5 : 14) || (save && (!server || !direct))) return false;
            s32 file;
            memcpy(&file, body, sizeof file);
            return file >= 0 && file < NUM_SAVE_FILES && file == gCurrSaveFileNum - 1 && body[size - 1] <= 1;
        }
        case PACKET_SPAWN_STAR: return size == 42;
        case PACKET_SPAWN_STAR_NLE: return size == 9;
        case PACKET_COLLECT_COIN: return size == 24;
        case PACKET_COLLECT_ITEM: return size == 16;
        case PACKET_DEATH: case PACKET_REQUEST_FAILED: return size == 1;
        case PACKET_CHANGE_LEVEL: case PACKET_CHANGE_AREA: return server && direct && size == 8;
        case PACKET_LEVEL_REQUEST: return size == 7;
        case PACKET_LEVEL_AREA_REQUEST: case PACKET_AREA_REQUEST: case PACKET_SYNC_VALID: return size == 9;
        case PACKET_LEVEL: return size == 11;
        case PACKET_AREA: return size >= 32;
        case PACKET_LEVEL_SPAWN_INFO: return size >= 10 && size == 10u + 2u * body[9];
        case PACKET_LEVEL_MACRO: {
            if (size < 11) return false;
            unsigned off = 10u + 2u * body[9];
            return off < size && size == off + 1u + 4u * body[off];
        }
        case PACKET_LEVEL_AREA_INFORM: return size == 13 && fixed_sender(p, body[2]);
        case PACKET_LEVEL_RESPAWN_INFO: return size == 12;
        case PACKET_CHANGE_WATER_LEVEL: return size == 3;
        case PACKET_OBJECT: return size >= 13;
        case PACKET_SPAWN_OBJECTS: return size >= 1;
        default: return false;
    }
}
'''

if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit('Usage: python3 fixed_network.py ENGINE_ROOT')
    root = Path(sys.argv[1]).resolve()
    changes = patched_sources(lambda path: (root / path).read_text())
    for path, text in changes.items():
        (root / path).write_text(text)
    print(f'Applied fixed-content web networking to {len(changes)} files')
