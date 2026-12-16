import fs from 'node:fs';
import path from 'node:path';


export class Manifest {
  constructor(dir) {
    this.dir = dir;
    this.filePath = path.join(dir, 'MANIFEST.json');
    this.state = {
      version: 1,
      nextSstId: 1,
      nextSeq: 0,
      walSeq: 1,
      levels: [[], [], []]
    };
  }


  load() {
    if (!fs.existsSync(this.filePath)) return this.state;
    const raw = fs.readFileSync(this.filePath, 'utf8');
    const parsed = JSON.parse(raw);
    this.state = {
      version: parsed.version || 1,
      nextSstId: parsed.nextSstId || 1,
      nextSeq: parsed.nextSeq || 0,
      walSeq: parsed.walSeq || 1,
      levels: Array.isArray(parsed.levels) ? parsed.levels : [[], [], []]
    };
    while (this.state.levels.length < 3) this.state.levels.push([]);
    return this.state;
  }

  save() {
    const tmp = `${this.filePath}.tmp`;
    const fd = fs.openSync(tmp, 'w');
    try {
      fs.writeSync(fd, JSON.stringify(this.state, null, 2));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, this.filePath);
  }

  addTable(level, tableMeta) {
    while (this.state.levels.length <= level) this.state.levels.push([]);
    this.state.levels[level].push({
      id: tableMeta.id,
      minKey: tableMeta.minKey.toString('base64'),
      maxKey: tableMeta.maxKey.toString('base64'),
      count: tableMeta.count,
      sizeBytes: tableMeta.sizeBytes
    });
    this.save();
  }

  replaceTables(removeIds, addLevel, addedMetas) {
    const rmSet = new Set(removeIds);
    this.state.levels = this.state.levels.map((lvl) => lvl.filter((t) => !rmSet.has(t.id)));
    while (this.state.levels.length <= addLevel) this.state.levels.push([]);
    for (const m of addedMetas) {
      this.state.levels[addLevel].push({
        id: m.id,
        minKey: m.minKey.toString('base64'),
        maxKey: m.maxKey.toString('base64'),
        count: m.count,
        sizeBytes: m.sizeBytes
      });
    }
    this.save();
  }

  tableCount() {
    return this.state.levels.reduce((acc, l) => acc + l.length, 0);
  }

  allTableIds() {
    const out = new Set();
    for (const lvl of this.state.levels) {
      for (const t of lvl) out.add(t.id);
    }
    return out;
  }
}
