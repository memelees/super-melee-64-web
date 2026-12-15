"""Capture only opaque geometry in the web renderer for the character depth pass."""

def add_occlusion(edit):
    edit('src/pc/gfx/gfx_pc.c',
        ('static bool dropped_frame = false;', '''static bool dropped_frame = false;

// Positions are already in clip space. The separate fighter canvas can
// replay just these triangles into depth without a WebGL pixel readback.
static float adventureDepth[8192 * 3 * 4];
static unsigned adventureDepthSize;
extern void adventure_present(float *depth, int size);'''),
        ('    bool z_is_from_0_to_1 = gfx_rapi->z_is_from_0_to_1();', '''    if (depth_test && z_upd && !cm->use_alpha && !zmode_decal &&
        adventureDepthSize + 12 <= sizeof(adventureDepth) / sizeof(float)) {
        for (int k = 0; k < 3; k++) {
            adventureDepth[adventureDepthSize++] = v_arr[k]->x;
            adventureDepth[adventureDepthSize++] = v_arr[k]->y;
            adventureDepth[adventureDepthSize++] = v_arr[k]->z;
            adventureDepth[adventureDepthSize++] = v_arr[k]->w;
        }
    }

    bool z_is_from_0_to_1 = gfx_rapi->z_is_from_0_to_1();'''),
        ('    gfx_run_dl(commands);', '''    adventureDepthSize = 0;
    gfx_run_dl(commands);
    adventure_present(adventureDepth, adventureDepthSize);'''))
