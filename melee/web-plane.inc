/* SPDX-License-Identifier: GPL-3.0-or-later
 * Borrow the two faces of the local floor for the duration of one Melee
 * collision query. The SM64 course remains responsible for world terrain. */
extern float browser_floor_y;
extern int browserWorldActive(void);
extern float browserWorldHeight(const Vec3 *pos);

bool browser_floor_active(void) {
    return slicing && current && current->stage == 32;
}

// Intersect a lane with one face. Preserve vertex order and float precision
// at the common edge. The companion AI tests which face the leader is on.
static bool browser_floor_line(int id, const Vec3 *pos, float lx, float lz,
                               float x0, CollVtx *v) {
    if (browserWorldActive()) {
        if (id != 0) return false;
        float y = browserWorldHeight(pos);
        v[lines[0].v0_idx].pos = (Vec2){x0 - 2000, y};
        v[lines[0].v1_idx].pos = (Vec2){x0 + 2000, y};
        return true;
    }
    if (id >= 2) return false;
    float lo = INFINITY, hi = -INFINITY;
    for (int j = 0; j < 3; j++) {
        const float *a = plane[triangleData[id][j]];
        const float *b = plane[triangleData[id][(j + 1) % 3]];
        float da = (a[1] - pos->z) * lx - (a[0] - pos->x) * lz;
        float db = (b[1] - pos->z) * lx - (b[0] - pos->x) * lz;
        if (fabsf(da) < .0001f) da = 0;
        if (fabsf(db) < .0001f) db = 0;
        if (da != 0 && da * db >= 0) continue;
        float t = da == 0 ? 0 : da / (da - db);
        float px = a[0] + t * (b[0] - a[0]), pz = a[1] + t * (b[1] - a[1]);
        float x = x0 + (px - pos->x) * lx + (pz - pos->z) * lz;
        lo = fminf(lo, x);
        hi = fmaxf(hi, x);
    }
    if (hi - lo < .001f) return false;
    v[lines[id].v0_idx].pos = (Vec2){lo, browser_floor_y};
    v[lines[id].v1_idx].pos = (Vec2){hi, browser_floor_y};
    return true;
}

// Each triangle gets its own temporary island. Walking over the diagonal
// uses the linked lines, including when the fighter turns the lane around.
static void browser_floor_islands(CollVtx *v, CollLine *c) {
    overlay_saved_islands = mpIsland_80458E88;
    memset(&mpIsland_80458E88, 0, sizeof mpIsland_80458E88);
    int left = v[lines[0].v0_idx].pos.x < v[lines[1].v0_idx].pos.x ? 0 : 1;
    int right = 1 - left;
    bool pair = !((c[0].flags | c[1].flags) & LINE_FLAG_EMPTY);
    for (int id = 1; id >= 0; --id) {
        if (c[id].flags & LINE_FLAG_EMPTY) continue;
        MapLine *l = &lines[id];
        l->prev_id0 = l->prev_id1 = pair && id == right ? left : -1;
        l->next_id0 = l->next_id1 = pair && id == left ? right : -1;
        mpIsland *island = &overlay_islands[id];
        *island = (mpIsland){0};
        island->vtx0 = l->v0_idx;
        island->vtx1 = l->v1_idx;
        Vec2 a = v[l->v0_idx].pos, b = v[l->v1_idx].pos;
        island->pos0 = (Vec3){a.x, a.y, 0};
        island->pos1 = (Vec3){b.x, b.y, 0};
        island->line0 = island->line1 = id;
        island->next = mpIsland_80458E88.floors;
        mpIsland_80458E88.floors = island;
        if (!island->next) mpIsland_80458E88.non_dynamic_floors_tail = island;
    }
}

// Recovery uses a projected boundary point. Reconstructing both coordinates
// from the edge keeps the lane selection stable when the approach is normal
// to the boundary and the turn depends on the sign of a tiny dot product.
bool browser_floor_ledge(const Vec3 *pos, Vec3 *target) {
    float best = INFINITY;
    for (int i = 0; i < 4; ++i) {
        const float *a = plane[i], *b = plane[(i + 1) % 4];
        float x = b[0] - a[0], z = b[1] - a[1];
        float t = ((pos->x - a[0]) * x + (pos->z - a[1]) * z) / (x*x + z*z);
        t = fminf(1, fmaxf(0, t));
        Vec3 point = {a[0] + t*x, browser_floor_y, a[1] + t*z};
        float dx = point.x - pos->x, dz = point.z - pos->z;
        float distance = dx*dx + dz*dz;
        if (distance < best) {
            *target = point;
            best = distance;
        }
    }
    return isfinite(best);
}
