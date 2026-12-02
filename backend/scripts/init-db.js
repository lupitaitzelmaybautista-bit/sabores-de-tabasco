"use strict";
const fs = require("node:fs");
const path = require("node:path");
const mysql = require("mysql2/promise");
const { loadConfig } = require("../src/config");

async function main() {
  const schemaPath = path.join(__dirname, "..", "..", "base_de_datos", "sabores_de_tabasco.sql");
  let schema = fs.readFileSync(schemaPath, "utf8");
  const createDatabase = /^\s*CREATE DATABASE IF NOT EXISTS sabores_de_tabasco\s+CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;\s*/im;
  const useDatabase = /^\s*USE sabores_de_tabasco;\s*/im;
  if (!createDatabase.test(schema) || !useDatabase.test(schema)) {
    throw new Error("No se reconoció el encabezado esperado del esquema MySQL.");
  }
  schema = schema.replace(createDatabase, "").replace(useDatabase, "");

  const connection = await mysql.createConnection({ ...loadConfig().mysql, multipleStatements: true });
  try {
    await connection.query(schema);
    console.log("Esquema MySQL inicializado correctamente.");
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error("No se pudo inicializar la base de datos:", error);
  process.exitCode = 1;
});
