/** A problem worth showing to the person who uploaded the game. */
export class PortError extends Error {
  constructor(code, message, details = {}) {
    super(message)
    this.name = 'PortError'
    this.code = code
    Object.assign(this, details)
  }
}
