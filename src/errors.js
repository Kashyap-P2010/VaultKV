export class VaultError extends Error {
  constructor(message, code = 'VAULT_ERR') {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
  }
}


export class NotFoundError extends VaultError {
  constructor(key) {
    super(`Key not found: ${key}`, 'ERR_NOT_FOUND');
    this.key = key;
  }
}

export class ChecksumError extends VaultError {
  constructor(offset, expected, actual) {
    super(`CRC mismatch at offset ${offset}: expected ${expected}, got ${actual}`, 'ERR_CHECKSUM');
    this.offset = offset;
    this.expected = expected;
    this.actual = actual;
  }
}

export class CorruptionError extends VaultError {
  constructor(reason) {
    super(`Storage corruption: ${reason}`, 'ERR_CORRUPTION');
  }
}

export class ConflictError extends VaultError {
  constructor(reason) {
    super(reason, 'ERR_CONFLICT');
  }
}

export class PayloadTooLargeError extends VaultError {
  constructor(size, limit) {
    super(`Payload ${size} bytes exceeds limit ${limit}`, 'ERR_TOO_LARGE');
    this.size = size;
    this.limit = limit;
  }
}
