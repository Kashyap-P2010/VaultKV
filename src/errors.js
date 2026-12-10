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
