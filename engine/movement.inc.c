// Reuse native actions for movement, contact, damage and network replication.
// Allow one additional aerial jump in ordinary, unencumbered platforming.
static void adventure_movement(struct MarioState *m) {
    static bool spent;
    if (m->playerIndex != 0 || m->freeze || !m->floor) return;
    if (!(m->action & ACT_FLAG_AIR)) spent = false;
    if (m->heldObj || m->riddenObj || m->health < 0x100) return;
    if (!(m->input & INPUT_A_PRESSED) || spent) return;
    switch (m->action) {
        case ACT_JUMP: case ACT_FREEFALL: case ACT_DOUBLE_JUMP:
        case ACT_TRIPLE_JUMP: case ACT_SIDE_FLIP: case ACT_BACKFLIP:
        case ACT_WALL_KICK_AIR: case ACT_LONG_JUMP: case ACT_JUMP_KICK:
            if (m->pos[1] - m->floorHeight < 32.f) return;
            spent = true;
            m->input &= ~INPUT_A_PRESSED;
            set_mario_action(m, ACT_DOUBLE_JUMP, 0);
            m->vel[1] = 47.f;
            break;
        default: break;
    }
}
