"use strict";
const { AsyncLocalStorage } = require("node:async_hooks");
const mysql = require("mysql2/promise");
class Database {
  constructor(options) {
    this.pool = mysql.createPool({ ...options, waitForConnections: true, connectionLimit: 10, charset: "utf8mb4", timezone: "Z" });
    this.context = new AsyncLocalStorage();
  }
  query(sql, params = []) {
    sql = sql.replace(/\bINSERT\s+OR\s+IGNORE\b/ig, "INSERT IGNORE").replace(/datetime\('now'\)/ig, "CURRENT_TIMESTAMP");
    return (this.context.getStore() || this.pool).execute(sql, params);
  }
  prepare(sql) {
    return {
      get: async (...params) => { const [rows] = await this.query(sql, params); return rows[0]; },
      all: async (...params) => { const [rows] = await this.query(sql, params); return rows; },
      run: async (...params) => { const [r] = await this.query(sql, params); return { changes: r.affectedRows, lastInsertRowid: r.insertId }; },
    };
  }
  transaction(fn) {
    return async (...args) => {
      if (this.context.getStore()) return fn(...args);
      const c = await this.pool.getConnection();
      try { await c.beginTransaction(); const result = await this.context.run(c, () => fn(...args)); await c.commit(); return result; }
      catch (e) { await c.rollback(); throw e; } finally { c.release(); }
    };
  }
  close() { return this.pool.end(); }
}
module.exports = { Database };
