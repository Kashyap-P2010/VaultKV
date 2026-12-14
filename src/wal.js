import fs from 'node:fs';


export class WriteAheadLog {
  constructor(filePath, opts = {}) {
    this.filePath = filePath;
    this.syncWrites = opts.syncWrites !== false;
    this.strictRecovery = Boolean(opts.strictRecovery);
    this.fd = null;
  }

  open() {
    this.fd = fs.openSync(this.filePath, 'a+');
    return this;
  }

  appendPut(key, valStr) {
    const line = `PUT\t${Buffer.from(key).toString('base64')}\t${Buffer.from(valStr).toString('base64')}\n`;
    fs.writeSync(this.fd, line);
    if (this.syncWrites) fs.fsyncSync(this.fd);
  }


  appendDel(key) {
    const line = `DEL\t${Buffer.from(key).toString('base64')}\n`;
    fs.writeSync(this.fd, line);
    if (this.syncWrites) fs.fsyncSync(this.fd);
  }

  replay() {
    if (!fs.existsSync(this.filePath)) return [];
    const raw = fs.readFileSync(this.filePath, 'utf8');
    const records = [];
    for (const line of raw.split('\n')) {
      if (!line) continue;
      const parts = line.split('\t');
      if (parts[0] === 'PUT' && parts.length >= 3) {
        records.push({
          op: 'PUT',
          key: Buffer.from(parts[1], 'base64').toString('utf8'),
          value: Buffer.from(parts[2], 'base64').toString('utf8')
        });
      } else if (parts[0] === 'DEL' && parts.length >= 2) {
        records.push({
          op: 'DEL',
          key: Buffer.from(parts[1], 'base64').toString('utf8')
        });
      }
    }
    return records;
  }

  reset() {
    if (this.fd !== null) {
      fs.closeSync(this.fd);
      this.fd = null;
    }
    if (fs.existsSync(this.filePath)) {
      fs.truncateSync(this.filePath, 0);
    }
    this.fd = fs.openSync(this.filePath, 'a+');
  }

  close() {
    if (this.fd !== null) {
      fs.closeSync(this.fd);
      this.fd = null;
    }
  }
}
