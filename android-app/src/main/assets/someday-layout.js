(() => {
  const minRadii = [48, 56, 64, 72, 80];
  const gap = 19;
  const columnStagger = 70;
  const cellSize = (minRadii[4] + 7) * 2 + gap + columnStagger;
  const turn = Math.PI * 2;
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  function variation(id, seed) {
    let value = Math.imul(id ^ seed, 0x45d9f3b);
    value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
    return ((value ^ (value >>> 16)) >>> 0) / 0x100000000;
  }

  function radiusFor(item) {
    return minRadii[(item.want_rating ?? 3) - 1] + Math.floor(variation(item.id, 11) * 8);
  }

  function spatialIndex() {
    const cells = new Map();
    const cell = (value) => Math.floor(value / cellSize);
    const keyOf = ({ x, y }) => cell(x) + "," + cell(y);
    return {
      add(entry) {
        const key = keyOf(entry);
        if (!cells.has(key)) cells.set(key, new Set());
        cells.get(key).add(entry);
      },
      remove(entry) {
        const key = keyOf(entry);
        const entries = cells.get(key);
        entries?.delete(entry);
        if (!entries?.size) cells.delete(key);
      },
      *near(x, y) {
        const column = cell(x);
        const row = cell(y);
        for (let horizontal = column - 1; horizontal <= column + 1; horizontal++) {
          for (let vertical = row - 1; vertical <= row + 1; vertical++) {
            const entries = cells.get(horizontal + "," + vertical);
            if (entries) yield* entries;
          }
        }
      }
    };
  }

  function distanceBetween(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function overlaps(entry, neighbor) {
    return entry !== neighbor && distanceBetween(entry, neighbor) < entry.radius + neighbor.radius + gap - .0001;
  }

  function hasRoom(point, index, stagger) {
    for (const neighbor of index.near(point.x, point.y)) {
      if (overlaps(point, neighbor)) return false;
      if (!stagger) continue;
      const dx = Math.abs(point.x - neighbor.x);
      const dy = Math.abs(point.y - neighbor.y);
      const separation = point.radius + neighbor.radius + gap;
      if (dx < 33 && dy < separation + columnStagger) return false;
      if (dy < 26 && dx < separation + 45) return false;
    }
    return true;
  }

  function moveAside(entry, index) {
    let distance = 0;
    let direction = 0;
    for (const neighbor of index.near(entry.x, entry.y)) {
      if (!overlaps(entry, neighbor)) continue;
      const shift = entry.radius + neighbor.radius + gap - distanceBetween(entry, neighbor);
      if (shift <= distance) continue;
      distance = shift;
      direction = entry.x === neighbor.x && entry.y === neighbor.y
        ? variation(entry.item.id, 41) * turn : Math.atan2(entry.y - neighbor.y, entry.x - neighbor.x);
    }
    if (!distance) return;
    const point = { radius: entry.radius, x: entry.x, y: entry.y };
    index.remove(entry);
    // Keep other balls fixed while looking for the closest available spot.
    for (let step = distance + .02; ; step += 4) {
      for (let spoke = 0; spoke < 24; spoke++) {
        const angle = direction + spoke * turn / 24;
        point.x = entry.x + Math.cos(angle) * step;
        point.y = entry.y + Math.sin(angle) * step;
        if (!hasRoom(point, index, false)) continue;
        entry.x = point.x;
        entry.y = point.y;
        index.add(entry);
        return;
      }
    }
  }

  function addUnplaced(entry, index, count) {
    const phase = variation(entry.item.id, 43) * turn;
    for (let attempt = Math.max(0, count * 3 - 24); ; attempt++) {
      const distance = 42 * Math.sqrt(attempt) * (.9 + .2 * variation(entry.item.id, 79 + attempt));
      const angle = phase + attempt * goldenAngle;
      entry.x = Math.cos(angle) * distance * .72;
      entry.y = Math.sin(angle) * distance * 1.25;
      if (!hasRoom(entry, index, true)) continue;
      index.add(entry);
      return;
    }
  }

  function arrange(items, anchoredId, target) {
    const index = spatialIndex();
    const entries = items.map((item) => ({
      item, radius: radiusFor(item),
      x: item.id === anchoredId && target ? target.x : item.map_x,
      y: item.id === anchoredId && target ? target.y : item.map_y
    }));
    const saved = entries.filter(({ x, y }) => Number.isFinite(x) && Number.isFinite(y));
    for (const entry of saved) index.add(entry);
    const anchor = saved.find((entry) => entry.item.id === anchoredId);
    if (anchor) {
      const neighbors = [...index.near(anchor.x, anchor.y)].filter((entry) => overlaps(anchor, entry));
      for (const entry of neighbors) moveAside(entry, index);
    }
    for (const entry of saved) {
      if (entry !== anchor) moveAside(entry, index);
    }
    const unplaced = entries.filter(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))
      .sort((a, b) => b.radius - a.radius || b.item.id - a.item.id);
    unplaced.forEach((entry, i) => addUnplaced(entry, index, saved.length + i));
    return entries;
  }

  function changes(entries) {
    return entries.filter(({ item, x, y }) => item.map_x !== x || item.map_y !== y)
      .map(({ item, x, y }) => ({ id: item.id, x, y }));
  }

  function wallAngle(item) {
    return item.wall_angle ?? [-2, 2, 1, -1][item.id % 4];
  }

  function wallWidth(item) {
    const length = (text) => [...(text || "")].reduce((sum, char) => sum + (/[ -~]/.test(char) ? .56 : 1), 0);
    return Math.round(Math.min(228, 126 + Math.max(0, length(item.title) * 2.7 + length(item.note) * .92 - 24)));
  }

  function arrangeWall(items, sizes) {
    const entries = items.map((item) => {
      const { width, height } = sizes.get(item.id);
      const angle = wallAngle(item);
      const turn = angle * Math.PI / 180;
      const sine = Math.abs(Math.sin(turn));
      const cosine = Math.abs(Math.cos(turn));
      return {
        item, x: item.wall_x, y: item.wall_y, width, height, angle, stack: item.wall_stack ?? 0,
        halfWidth: (width * cosine + height * sine) / 2,
        halfHeight: (height * cosine + width * sine) / 2
      };
    });
    const placed = entries.filter(({ x, y }) => Number.isFinite(x) && Number.isFinite(y));
    const unplaced = entries.filter(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y));
    for (const entry of unplaced) {
      const candidates = [-1, 1].map((side) => {
        const x = side * (entry.halfWidth + 9);
        let y = entry.halfHeight;
        const obstacles = placed.filter((note) => Math.abs(note.x - x) < note.halfWidth + entry.halfWidth + 15)
          .sort((a, b) => a.y - a.halfHeight - (b.y - b.halfHeight));
        for (const note of obstacles) {
          const top = note.y - note.halfHeight;
          const bottom = note.y + note.halfHeight;
          if (y + entry.halfHeight + 15 <= top) break;
          if (y - entry.halfHeight - 15 < bottom) y = bottom + entry.halfHeight + 15;
        }
        return { x, y };
      });
      Object.assign(entry, candidates[0].y <= candidates[1].y ? candidates[0] : candidates[1]);
      placed.push(entry);
    }
    return entries;
  }

  function wallChanges(entries) {
    return entries.filter(({ item, x, y }) => item.wall_x !== x || item.wall_y !== y)
      .map(({ item, x, y }) => ({ id: item.id, x, y }));
  }

  window.northTockSomedayLayout = { arrange, changes, arrangeWall, wallAngle, wallChanges, wallWidth };
})();
