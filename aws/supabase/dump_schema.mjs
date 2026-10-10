/**
 * Applies the SQL bundle to an in-process Postgres and prints {table: [columns]} as JSON.
 * Used by aws/lambda/test_lambdas.py to check that the Lambda's SCHEMA_CHECKS list names
 * real tables and columns.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const bundle = readFileSync(fileURLToPath(new URL("./ALL_MIGRATIONS.sql", import.meta.url)), "utf8");
const db = new PGlite();
await db.exec("create role anon; create role authenticated;");
await db.exec(bundle);
const r = await db.query("select table_name, column_name from information_schema.columns where table_schema = 'public'");
const out = {};
for (const row of r.rows) (out[row.table_name] ??= []).push(row.column_name);
process.stdout.write(JSON.stringify(out));
