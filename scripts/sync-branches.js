#!/usr/bin/env node
/**
 * CLI Tool: Sync Branches from Raja Emas Indonesia (REI) External API
 *
 * Usage:
 *   node scripts/sync-branches.js
 *   or: npm run sync:branches
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";

const ROOT_DIR = fileURLToPath(new URL("../", import.meta.url));
const envPath = path.join(ROOT_DIR, ".env");
if (existsSync(envPath) && typeof loadEnvFile === "function") {
  try {
    loadEnvFile(envPath);
  } catch {
    // Abaikan jika berkas .env tidak dapat dimuat
  }
}

import pg from "pg";
import { loadConfig } from "../src/config/index.js";
import { syncBranches } from "../src/modules/branches/branch.sync.js";

async function main() {
  console.log("========================================================");
  console.log("🚀 [REI Branch Synchronizer] Memulai sinkronisasi cabang");
  console.log("========================================================");

  let config;
  try {
    config = loadConfig();
  } catch (err) {
    console.error(`✖ [Config Error]: ${err.message}`);
    process.exit(1);
  }

  const pool = new pg.Pool({
    connectionString: config.db.url,
    max: 2,
    statement_timeout: 30000,
  });

  try {
    await pool.query("SELECT 1");
    console.log("✔ Terhubung ke basis data PostgreSQL");

    const apiUrl =
      process.env.REI_BRANCH_API_URL ||
      "https://rei-api.rajaemas.dev/api/branches.php";
    const apiKey =
      process.env.REI_BRANCH_API_KEY ||
      "0645cb9950aee29c4658d67a94b56ebbd63379315c091407f1ad69e6c52cc0bc";

    console.log(`📡 Menghubungi API REI: ${apiUrl}`);

    const result = await syncBranches({
      db: pool,
      apiUrl,
      apiKey,
      logger: {
        info: (msg, meta) =>
          console.log(`ℹ [INFO] ${msg}`, meta ? JSON.stringify(meta) : ""),
        error: (msg, meta) =>
          console.error(`✖ [ERROR] ${msg}`, meta ? JSON.stringify(meta) : ""),
      },
    });

    console.log("--------------------------------------------------------");
    console.log("✅ Sinkronisasi Cabang Berhasil!");
    console.log(`• Total Cabang Diambil dari API: ${result.totalFetched}`);
    console.log(`• Gerai Baru Ditambahkan       : ${result.inserted}`);
    console.log(`• Gerai Diperbarui (Updated)   : ${result.updated}`);
    console.log(`• Waktu Proses                 : ${result.durationMs} ms`);
    console.log("--------------------------------------------------------");

    const { rows } = await pool.query(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE timezone = 'Asia/Jakarta')::int AS wib,
              count(*) FILTER (WHERE timezone = 'Asia/Makassar')::int AS wita,
              count(*) FILTER (WHERE timezone = 'Asia/Jayapura')::int AS wit
       FROM branches WHERE is_active`,
    );

    console.log("📊 Distribusi Gerai Aktif di CRM Saat Ini:");
    console.log(`• Total Gerai Aktif: ${rows[0].total}`);
    console.log(`• Zona Waktu WIB   : ${rows[0].wib}`);
    console.log(`• Zona Waktu WITA  : ${rows[0].wita}`);
    console.log(`• Zona Waktu WIT   : ${rows[0].wit}`);
    console.log("========================================================");
  } catch (err) {
    console.error("✖ [Gagal Sinkronisasi Cabang]:", err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main();
