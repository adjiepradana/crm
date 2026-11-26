#!/usr/bin/env node
/**
 * CLI Tool: PII Key Rotation Script
 * Re-encrypts all database PII ciphertext envelopes (customers, partner tokens)
 * from legacy keys to the current active key in the key ring.
 *
 * Usage:
 *   node scripts/rotate-pii-keys.js [--dry-run] [--batch-size=100]
 *   or: npm run rotate:keys -- [--dry-run]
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
import { PII_CONTEXT } from "../src/modules/customers/customer.service.js";
import { createPiiCipher } from "../src/security/crypto.js";

const isDryRun = process.argv.includes("--dry-run");
const batchSizeArg = process.argv.find((arg) =>
  arg.startsWith("--batch-size="),
);
const BATCH_SIZE = batchSizeArg
  ? parseInt(batchSizeArg.split("=")[1], 10)
  : 100;
const INTEGRATION_TOKEN_CONTEXT = "integrations.token";

async function main() {
  const config = loadConfig();
  const pii = createPiiCipher(config.security.piiKey);

  console.log(`[PII Key Rotation] Initializing rotation engine...`);
  console.log(`  Active Key ID : ${pii.activeKeyId}`);
  console.log(`  Key Ring IDs  : ${pii.keyIds.join(", ")}`);
  console.log(
    `  Mode          : ${isDryRun ? "DRY-RUN (No database writes)" : "LIVE EXECUTION"}`,
  );
  console.log(`  Batch Size    : ${BATCH_SIZE}\n`);

  const client = new pg.Client({ connectionString: config.db.url });
  await client.connect();

  try {
    // -------------------------------------------------------------
    // 1. Rotate Customers PII
    // -------------------------------------------------------------
    const activePrefix = `v1.${pii.activeKeyId}.%`;
    const { rows: outdatedCustomers } = await client.query(
      `SELECT customer_id, phone_encrypted, nik_encrypted, address_encrypted
       FROM customers
       WHERE phone_encrypted NOT LIKE $1
          OR (nik_encrypted IS NOT NULL AND nik_encrypted NOT LIKE $1)
          OR (address_encrypted IS NOT NULL AND address_encrypted NOT LIKE $1)`,
      [activePrefix],
    );

    console.log(
      `Found ${outdatedCustomers.length} customer record(s) requiring PII key rotation.`,
    );

    let rotatedCustomers = 0;
    for (const c of outdatedCustomers) {
      const newPhone = pii.needsReencryption(c.phone_encrypted)
        ? pii.reencrypt(c.phone_encrypted, PII_CONTEXT.phone)
        : c.phone_encrypted;

      const newNik =
        c.nik_encrypted && pii.needsReencryption(c.nik_encrypted)
          ? pii.reencrypt(c.nik_encrypted, PII_CONTEXT.nik)
          : c.nik_encrypted;

      const newAddress =
        c.address_encrypted && pii.needsReencryption(c.address_encrypted)
          ? pii.reencrypt(c.address_encrypted, PII_CONTEXT.address)
          : c.address_encrypted;

      if (!isDryRun) {
        await client.query(
          `UPDATE customers
           SET phone_encrypted = $2,
               nik_encrypted = $3,
               address_encrypted = $4,
               updated_at = now()
           WHERE customer_id = $1`,
          [c.customer_id, newPhone, newNik, newAddress],
        );
      }
      rotatedCustomers++;
    }

    // -------------------------------------------------------------
    // 2. Rotate Integration Tokens
    // -------------------------------------------------------------
    const { rows: outdatedIntegrations } = await client.query(
      `SELECT source_id, auth_token_encrypted
       FROM integration_sources
       WHERE auth_token_encrypted IS NOT NULL
         AND auth_token_encrypted NOT LIKE $1`,
      [activePrefix],
    );

    console.log(
      `Found ${outdatedIntegrations.length} integration source token(s) requiring PII key rotation.`,
    );

    let rotatedIntegrations = 0;
    for (const src of outdatedIntegrations) {
      const newToken = pii.reencrypt(
        src.auth_token_encrypted,
        INTEGRATION_TOKEN_CONTEXT,
      );
      if (!isDryRun) {
        await client.query(
          `UPDATE integration_sources
           SET auth_token_encrypted = $2
           WHERE source_id = $1`,
          [src.source_id, newToken],
        );
      }
      rotatedIntegrations++;
    }

    console.log(`\n✔ [PII Key Rotation Complete]`);
    console.log(`  - Customer records rotated   : ${rotatedCustomers}`);
    console.log(`  - Integration tokens rotated : ${rotatedIntegrations}`);
    console.log(`  - Active Key ID              : ${pii.activeKeyId}`);
    if (isDryRun) {
      console.log(
        `  Note: Run without --dry-run to commit changes to database.`,
      );
    }
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(`\n✖ [PII Key Rotation Failed]:`, err.message);
  process.exit(1);
});
