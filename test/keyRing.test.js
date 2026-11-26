import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, it } from "node:test";
import { createPiiCipher } from "../src/security/crypto.js";

describe("PII Multi-Key Ring & Rotation Engine", () => {
  const key1 = randomBytes(32);
  const key2 = randomBytes(32);

  it("supports single Buffer for backward compatibility", () => {
    const cipher = createPiiCipher(key1);
    assert.equal(cipher.activeKeyId, "k1");
    assert.deepEqual(cipher.keyIds, ["k1"]);

    const encrypted = cipher.encrypt("081234567890", "customers.phone");
    assert.match(encrypted, /^v1\.k1\./);
    assert.equal(cipher.decrypt(encrypted, "customers.phone"), "081234567890");
    assert.equal(cipher.needsReencryption(encrypted), false);
  });

  it("initializes key ring with active key and historical keys", () => {
    const cipher = createPiiCipher({
      activeKeyId: "k2",
      keys: {
        k1: key1,
        k2: key2,
      },
    });

    assert.equal(cipher.activeKeyId, "k2");
    assert.ok(cipher.hasKey("k1"));
    assert.ok(cipher.hasKey("k2"));
    assert.ok(!cipher.hasKey("k3"));
  });

  it("encrypts using active key and decrypts across any key in the ring", () => {
    const legacyCipher = createPiiCipher(key1, { keyId: "k1" });
    const legacyCiphertext = legacyCipher.encrypt(
      "3171012345670001",
      "customers.nik",
    );
    assert.match(legacyCiphertext, /^v1\.k1\./);

    // Modern cipher with k2 active, but k1 still in ring
    const ringCipher = createPiiCipher({
      activeKeyId: "k2",
      keys: {
        k1: key1,
        k2: key2,
      },
    });

    // Encrypts with k2
    const modernCiphertext = ringCipher.encrypt(
      "Jl. Sudirman No. 45",
      "customers.address",
    );
    assert.match(modernCiphertext, /^v1\.k2\./);

    // Decrypts both seamlessly
    assert.equal(
      ringCipher.decrypt(legacyCiphertext, "customers.nik"),
      "3171012345670001",
    );
    assert.equal(
      ringCipher.decrypt(modernCiphertext, "customers.address"),
      "Jl. Sudirman No. 45",
    );
  });

  it("detects when re-encryption is required and performs seamless rotation", () => {
    const legacyCipher = createPiiCipher(key1, { keyId: "k1" });
    const legacyEnvelope = legacyCipher.encrypt(
      "081299887766",
      "customers.phone",
    );

    const ringCipher = createPiiCipher({
      activeKeyId: "k2",
      keys: {
        k1: key1,
        k2: key2,
      },
    });

    assert.equal(ringCipher.needsReencryption(legacyEnvelope), true);

    // Re-encrypt to active key k2
    const rotatedEnvelope = ringCipher.reencrypt(
      legacyEnvelope,
      "customers.phone",
    );
    assert.match(rotatedEnvelope, /^v1\.k2\./);
    assert.equal(ringCipher.needsReencryption(rotatedEnvelope), false);

    // Decrypting rotated envelope returns original plaintext
    assert.equal(
      ringCipher.decrypt(rotatedEnvelope, "customers.phone"),
      "081299887766",
    );

    // Calling reencrypt on an envelope already on active key returns it unchanged
    assert.equal(
      ringCipher.reencrypt(rotatedEnvelope, "customers.phone"),
      rotatedEnvelope,
    );
  });

  it("rejects decryption when envelope key is missing from key ring", () => {
    const foreignKey = randomBytes(32);
    const foreignCipher = createPiiCipher(foreignKey, { keyId: "k9" });
    const foreignEnvelope = foreignCipher.encrypt("secret", "test");

    const ringCipher = createPiiCipher({
      activeKeyId: "k2",
      keys: {
        k1: key1,
        k2: key2,
      },
    });

    assert.throws(
      () => ringCipher.decrypt(foreignEnvelope, "test"),
      /key "k9" is missing from key ring/,
    );
  });

  it("validates key lengths in ring strictly", () => {
    assert.throws(
      () =>
        createPiiCipher({
          activeKeyId: "k1",
          keys: {
            k1: Buffer.from("too-short"),
          },
        }),
      /must be 32 bytes/,
    );

    assert.throws(
      () =>
        createPiiCipher({
          activeKeyId: "k99", // Missing active key
          keys: {
            k1: key1,
          },
        }),
      /Active key "k99" not found/,
    );
  });
});
