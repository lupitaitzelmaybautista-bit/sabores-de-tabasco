"use strict";
// SQLite con el módulo que ya trae Node.js (node:sqlite): NO hay que compilar nada ni instalar Visual Studio.
// Este envoltorio le agrega a la base lo que el resto del código usa: pragma(), transaction() y backup().
// Node avisa que node:sqlite es "experimental"; el aviso no es un error. Se oculta solo ese.
const emit = process.emitWarning;
process.emitWarning = function (w, ...a) {
  const t = typeof w === "string" ? w : w && w.message;
  if (/SQLite is an experimental feature/i.test(t || "")) return;
  return emit.call(process, w, ...a);
};

const { DatabaseSync } = require("node:sqlite");

class Database {
  constructor(file) { this._db = new DatabaseSync(file); this._depth = 0; this._file = file; }
  exec(sql) { return this._db.exec(sql); }
  prepare(sql) { return this._db.prepare(sql); }
  close() { return this._db.close(); }
  pragma(texto, { simple = false } = {}) {
    if (/=/.test(texto)) { this._db.exec(`PRAGMA ${texto}`); return undefined; }
    const filas = this._db.prepare(`PRAGMA ${texto}`).all();
    return simple ? (filas[0] ? Object.values(filas[0])[0] : undefined) : filas;
  }
  /** Igual que better-sqlite3: devuelve una función que ejecuta todo o nada (admite anidarse). */
  transaction(fn) {
    return (...args) => {
      const nivel = this._depth, nombre = `sp${nivel}`;
      this._db.exec(nivel === 0 ? "BEGIN IMMEDIATE" : `SAVEPOINT ${nombre}`);
      this._depth++;
      try {
        const r = fn(...args);
        this._depth--;
        this._db.exec(nivel === 0 ? "COMMIT" : `RELEASE ${nombre}`);
        return r;
      } catch (e) {
        this._depth--;
        try { this._db.exec(nivel === 0 ? "ROLLBACK" : `ROLLBACK TO ${nombre}; RELEASE ${nombre}`); } catch { /* ya revertida */ }
        throw e;
      }
    };
  }
  /** Copia de seguridad consistente en un archivo nuevo. */
  async backup(destino) {
    this._db.exec(`VACUUM INTO '${String(destino).replace(/'/g, "''")}'`);
  }
}
module.exports = { Database };
