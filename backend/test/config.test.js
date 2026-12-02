"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadConfig } = require("../src/config");

test("usa las variables MySQL que Railway proporciona", () => {
  const config = loadConfig({
    MYSQLHOST: "mysql.railway.internal",
    MYSQLPORT: "3307",
    MYSQLUSER: "app",
    MYSQLPASSWORD: "secret",
    MYSQLDATABASE: "railway",
  });
  assert.deepEqual(config.mysql, {
    host: "mysql.railway.internal",
    port: 3307,
    user: "app",
    password: "secret",
    database: "railway",
  });
});

test("las variables DB_* tienen prioridad sobre las variables MySQL de Railway", () => {
  const config = loadConfig({
    DB_HOST: "db.example",
    DB_PORT: "3308",
    DB_USER: "override",
    DB_PASSWORD: "override-secret",
    DB_NAME: "custom",
    MYSQLHOST: "mysql.railway.internal",
    MYSQLPORT: "3307",
    MYSQLUSER: "app",
    MYSQLPASSWORD: "secret",
    MYSQLDATABASE: "railway",
  });
  assert.deepEqual(config.mysql, {
    host: "db.example",
    port: 3308,
    user: "override",
    password: "override-secret",
    database: "custom",
  });
});
