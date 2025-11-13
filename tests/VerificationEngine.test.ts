// VerificationEngine.test.ts

import { describe, it, expect, beforeEach } from "vitest";

const ERR_CERTIFICATE_NOT_FOUND = 300;
const ERR_CERTIFICATE_INACTIVE = 301;
const ERR_AUTHORITY_INACTIVE = 302;
const ERR_HASH_MISMATCH = 303;
const ERR_INVALID_SPOUSES = 304;
const ERR_INVALID_METADATA_LANG = 306;

interface VerificationRecord {
  "certificate-id": bigint;
  verifier: string;
  "verified-at": bigint;
  status: string;
  "metadata-lang": string;
  "fee-paid": bigint;
}

interface MockState {
  verificationFee: bigint;
  certificateContract: string;
  authorityContract: string;
  verificationRecords: Map<bigint, VerificationRecord>;
  verificationByHash: Map<string, bigint[]>;
  stxTransfers: Array<{ amount: bigint; from: string; to: string }>;
  blockHeight: bigint;
  nextRecordId: bigint;
  mockCertificate: any;
  mockAuthority: any;
}

class VerificationEngineMock {
  state: MockState = {
    verificationFee: BigInt(2_000_000),
    certificateContract: "cert-contract",
    authorityContract: "auth-contract",
    verificationRecords: new Map(),
    verificationByHash: new Map(),
    stxTransfers: [],
    blockHeight: BigInt(150),
    nextRecordId: BigInt(0),
    mockCertificate: null,
    mockAuthority: null,
  };
  caller = "SPVERIFIER";

  private hashToHex(hash: Uint8Array): string {
    return Buffer.from(hash).toString("hex");
  }

  setMockCertificate(cert: any) {
    this.state.mockCertificate = cert;
  }

  setMockAuthority(auth: any) {
    this.state.mockAuthority = auth;
  }

  verifyById(
    certificateId: bigint,
    preferredLang: string
  ): { ok: boolean; value: any } {
    if (
      !this.state.mockCertificate ||
      this.state.mockCertificate["certificate-id"] !== certificateId
    ) {
      return { ok: false, value: ERR_CERTIFICATE_NOT_FOUND };
    }
    const cert = this.state.mockCertificate;
    if (cert.status !== "active")
      return { ok: false, value: ERR_CERTIFICATE_INACTIVE };
    if (
      !this.state.mockAuthority ||
      this.state.mockAuthority.status !== "active"
    ) {
      return { ok: false, value: ERR_AUTHORITY_INACTIVE };
    }
    const validLangs = [
      "en",
      "es",
      "fr",
      "de",
      "zh",
      "ja",
      "ar",
      "pt",
      "hi",
      "ru",
    ];
    if (!validLangs.includes(preferredLang))
      return { ok: false, value: ERR_INVALID_METADATA_LANG };

    this.state.stxTransfers.push({
      amount: this.state.verificationFee,
      from: this.caller,
      to: this.state.authorityContract,
    });

    const recordId = this.state.nextRecordId;
    const hashKey = this.hashToHex(cert["certificate-hash"]);
    const existing = this.state.verificationByHash.get(hashKey) || [];
    if (existing.length >= 50) return { ok: false, value: 999 };

    this.state.verificationRecords.set(recordId, {
      "certificate-id": certificateId,
      verifier: this.caller,
      "verified-at": this.state.blockHeight,
      status: "verified",
      "metadata-lang": preferredLang,
      "fee-paid": this.state.verificationFee,
    });
    this.state.verificationByHash.set(hashKey, [...existing, recordId]);
    this.state.nextRecordId += BigInt(1);

    return {
      ok: true,
      value: {
        certificate: cert,
        authority: this.state.mockAuthority,
        "verified-at": this.state.blockHeight,
        "record-id": recordId,
      },
    };
  }

  verifyByHash(
    certHash: Uint8Array,
    spouse1: string,
    spouse2: string,
    preferredLang: string
  ): { ok: boolean; value: any } {
    if (!this.state.mockCertificate)
      return { ok: false, value: ERR_CERTIFICATE_NOT_FOUND };
    const cert = this.state.mockCertificate;
    if (this.hashToHex(cert["certificate-hash"]) !== this.hashToHex(certHash)) {
      return { ok: false, value: ERR_HASH_MISMATCH };
    }
    const [s1, s2] =
      spouse1 < spouse2 ? [spouse1, spouse2] : [spouse2, spouse1];
    if (cert.spouse1 !== s1 || cert.spouse2 !== s2)
      return { ok: false, value: ERR_INVALID_SPOUSES };
    return this.verifyById(cert["certificate-id"], preferredLang);
  }

  verifyBySpouses(
    spouse1: string,
    spouse2: string,
    preferredLang: string
  ): { ok: boolean; value: any } {
    if (!this.state.mockCertificate)
      return { ok: false, value: ERR_CERTIFICATE_NOT_FOUND };
    const [s1, s2] =
      spouse1 < spouse2 ? [spouse1, spouse2] : [spouse2, spouse1];
    if (
      this.state.mockCertificate.spouse1 !== s1 ||
      this.state.mockCertificate.spouse2 !== s2
    ) {
      return { ok: false, value: ERR_CERTIFICATE_NOT_FOUND };
    }
    return this.verifyById(
      this.state.mockCertificate["certificate-id"],
      preferredLang
    );
  }

  setVerificationFee(fee: bigint): { ok: boolean; value: any } {
    if (this.caller !== this.state.authorityContract)
      return { ok: false, value: 100 };
    this.state.verificationFee = fee;
    return { ok: true, value: true };
  }

  reset() {
    this.state = {
      verificationFee: BigInt(2_000_000),
      certificateContract: "cert-contract",
      authorityContract: "auth-contract",
      verificationRecords: new Map(),
      verificationByHash: new Map(),
      stxTransfers: [],
      blockHeight: BigInt(150),
      nextRecordId: BigInt(0),
      mockCertificate: null,
      mockAuthority: null,
    };
    this.caller = "SPVERIFIER";
  }
}

describe("VerificationEngine.clar", () => {
  let mock: VerificationEngineMock;

  const mockCert = {
    "certificate-id": BigInt(0),
    spouse1: "SP1",
    spouse2: "SP2",
    "wedding-date": BigInt(90),
    location: "Paris",
    authority: "SPAUTH",
    "certificate-hash": new Uint8Array([1, 2, 3, 4]),
    "issued-at": BigInt(100),
    status: "active",
    metadata: [],
  };

  const mockAuth = {
    name: "Paris Registry",
    country: "FRA",
    level: "municipal",
    website: "https://paris.fr",
    "registered-at": BigInt(50),
    status: "active",
    issuer: "SPAUTH",
  };

  beforeEach(() => {
    mock = new VerificationEngineMock();
    mock.reset();
    mock.setMockCertificate(mockCert);
    mock.setMockAuthority(mockAuth);
  });

  it("verifies certificate by ID successfully", () => {
    const result = mock.verifyById(BigInt(0), "en");
    expect(result.ok).toBe(true);
    expect(result.value.certificate).toEqual(mockCert);
    expect(result.value.authority).toEqual(mockAuth);
    expect(mock.state.stxTransfers).toHaveLength(1);
  });

  it("rejects inactive certificate", () => {
    mock.setMockCertificate({ ...mockCert, status: "revoked" });
    const result = mock.verifyById(BigInt(0), "en");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_CERTIFICATE_INACTIVE);
  });

  it("rejects inactive authority", () => {
    mock.setMockAuthority({ ...mockAuth, status: "suspended" });
    const result = mock.verifyById(BigInt(0), "en");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_AUTHORITY_INACTIVE);
  });

  it("rejects invalid language code", () => {
    const result = mock.verifyById(BigInt(0), "xx");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_METADATA_LANG);
  });

  it("verifies by hash with correct spouses", () => {
    const result = mock.verifyByHash(
      mockCert["certificate-hash"],
      "SP1",
      "SP2",
      "en"
    );
    expect(result.ok).toBe(true);
    expect(mock.state.verificationRecords.size).toBe(1);
  });

  it("rejects hash with wrong spouses", () => {
    const result = mock.verifyByHash(
      mockCert["certificate-hash"],
      "SP3",
      "SP4",
      "en"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_SPOUSES);
  });

  it("verifies by spouses correctly", () => {
    const result = mock.verifyBySpouses("SP2", "SP1", "fr");
    expect(result.ok).toBe(true);
    const record = mock.state.verificationRecords.get(BigInt(0));
    expect(record?.["metadata-lang"]).toBe("fr");
  });

  it("tracks multiple verifications per hash", () => {
    mock.verifyById(BigInt(0), "en");
    mock.caller = "SPVERIFIER2";
    mock.verifyById(BigInt(0), "es");
    const hashKey = mock.hashToHex(mockCert["certificate-hash"]);
    expect(mock.state.verificationByHash.get(hashKey)).toHaveLength(2);
  });

  it("caps verifications at 50 per hash", () => {
    for (let i = 0; i < 50; i++) {
      mock.caller = `SPV${i}`;
      mock.verifyById(BigInt(0), "en");
    }
    const result = mock.verifyById(BigInt(0), "en");
    expect(result.ok).toBe(false);
  });

  it("returns full verification context", () => {
    const result = mock.verifyById(BigInt(0), "de");
    expect(result.value["record-id"]).toBeDefined();
    expect(result.value["verified-at"]).toBe(mock.state.blockHeight);
  });

  it("handles spouse order flexibility", () => {
    const r1 = mock.verifyBySpouses("SP1", "SP2", "en");
    mock.caller = "SPV2";
    const r2 = mock.verifyBySpouses("SP2", "SP1", "en");
    expect(r1.ok && r2.ok).toBe(true);
  });

  it("isolates verification records", () => {
    mock.verifyById(BigInt(0), "en");
    expect(mock.state.verificationRecords.get(BigInt(0))?.verifier).toBe(
      "SPVERIFIER"
    );
  });

  it("supports all valid languages", () => {
    const langs = ["en", "es", "fr", "de", "zh", "ja", "ar", "pt", "hi", "ru"];
    for (const lang of langs) {
      mock.caller = `SPV-${lang}`;
      const result = mock.verifyById(BigInt(0), lang);
      expect(result.ok).toBe(true);
    }
  });
});
