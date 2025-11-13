import { describe, it, expect, beforeEach } from "vitest";
import {
  Cl,
  ClarityValue,
  uintCV,
  stringAsciiCV,
  stringUtf8CV,
  listCV,
  tupleCV,
  buffCV,
} from "@stacks/transactions";

const ERR_UNAUTHORIZED = 100;
const ERR_INVALID_SPOUSE = 101;
const ERR_INVALID_DATE = 102;
const ERR_INVALID_LOCATION = 103;
const ERR_INVALID_AUTHORITY = 104;
const ERR_CERTIFICATE_EXISTS = 105;
const ERR_CERTIFICATE_NOT_FOUND = 106;
const ERR_ISSUANCE_FEE_REQUIRED = 108;
const ERR_METADATA_TOO_LARGE = 109;
const ERR_INVALID_LANGUAGE_CODE = 110;
const ERR_STATUS_ACTIVE = 111;

interface Certificate {
  spouse1: string;
  spouse2: string;
  "wedding-date": bigint;
  location: string;
  authority: string;
  "certificate-hash": Uint8Array;
  "issued-at": bigint;
  status: string;
  metadata: Array<{ lang: string; title: string; description: string }>;
}

interface MockState {
  nextCertificateId: bigint;
  issuanceFee: bigint;
  authorityRegistry: string;
  certificates: Map<bigint, Certificate>;
  certificateByHash: Map<string, bigint>;
  certificateBySpouses: Map<string, bigint>;
  stxTransfers: Array<{ amount: bigint; from: string; to: string }>;
  blockHeight: bigint;
}

class CertificateIssuanceMock {
  state: MockState = {
    nextCertificateId: BigInt(0),
    issuanceFee: BigInt(5_000_000),
    authorityRegistry: "SPAUTH",
    certificates: new Map(),
    certificateByHash: new Map(),
    certificateBySpouses: new Map(),
    stxTransfers: [],
    blockHeight: BigInt(100),
  };
  caller = "SPAUTH";

  private hashKey(hash: Uint8Array): string {
    return Buffer.from(hash).toString("hex");
  }

  private spouseKey(s1: string, s2: string): string {
    return s1 < s2 ? `${s1}-${s2}` : `${s2}-${s1}`;
  }

  private generateHash(
    s1: string,
    s2: string,
    date: bigint,
    loc: string,
    auth: string
  ): Uint8Array {
    const data = `${s1}${s2}${date.toString()}${loc}${auth}`;
    return Cl.hashSha256(Cl.stringAscii(data));
  }

  issueMarriageCertificate(
    spouse1: string,
    spouse2: string,
    weddingDate: bigint,
    location: string,
    metadata: Array<{ lang: string; title: string; description: string }>
  ): { ok: boolean; value: any } {
    if (this.caller !== this.state.authorityRegistry)
      return { ok: false, value: ERR_UNAUTHORIZED };
    if (
      spouse1 === spouse2 ||
      spouse1 === this.caller ||
      spouse2 === this.caller
    )
      return { ok: false, value: ERR_INVALID_SPOUSE };
    if (weddingDate <= BigInt(0) || weddingDate > this.state.blockHeight)
      return { ok: false, value: ERR_INVALID_DATE };
    if (location.length === 0 || location.length > 120)
      return { ok: false, value: ERR_INVALID_LOCATION };
    if (metadata.length > 10)
      return { ok: false, value: ERR_METADATA_TOO_LARGE };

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
    for (const m of metadata) {
      if (!validLangs.includes(m.lang))
        return { ok: false, value: ERR_INVALID_LANGUAGE_CODE };
    }

    const [s1, s2] =
      spouse1 < spouse2 ? [spouse1, spouse2] : [spouse2, spouse1];
    const certHash = this.generateHash(
      s1,
      s2,
      weddingDate,
      location,
      this.caller
    );
    const hashKey = this.hashKey(certHash);
    if (this.state.certificateByHash.has(hashKey))
      return { ok: false, value: ERR_CERTIFICATE_EXISTS };

    const spouseKey = this.spouseKey(s1, s2);
    if (this.state.certificateBySpouses.has(spouseKey))
      return { ok: false, value: ERR_CERTIFICATE_EXISTS };

    this.state.stxTransfers.push({
      amount: this.state.issuanceFee,
      from: this.caller,
      to: this.state.authorityRegistry,
    });

    const id = this.state.nextCertificateId;
    this.state.certificates.set(id, {
      spouse1: s1,
      spouse2: s2,
      "wedding-date": weddingDate,
      location,
      authority: this.caller,
      "certificate-hash": certHash,
      "issued-at": this.state.blockHeight,
      status: "active",
      metadata,
    });
    this.state.certificateByHash.set(hashKey, id);
    this.state.certificateBySpouses.set(spouseKey, id);
    this.state.nextCertificateId += BigInt(1);

    return { ok: true, value: id };
  }

  getCertificate(id: bigint): Certificate | null {
    return this.state.certificates.get(id) ?? null;
  }

  revokeCertificate(id: bigint): { ok: boolean; value: any } {
    const cert = this.state.certificates.get(id);
    if (!cert) return { ok: false, value: ERR_CERTIFICATE_NOT_FOUND };
    if (cert.authority !== this.caller)
      return { ok: false, value: ERR_UNAUTHORIZED };
    if (cert.status !== "active")
      return { ok: false, value: ERR_STATUS_ACTIVE };
    cert.status = "revoked";
    return { ok: true, value: true };
  }

  setIssuanceFee(fee: bigint): { ok: boolean; value: any } {
    if (this.caller !== this.state.authorityRegistry)
      return { ok: false, value: ERR_UNAUTHORIZED };
    this.state.issuanceFee = fee;
    return { ok: true, value: true };
  }

  reset() {
    this.state = {
      nextCertificateId: BigInt(0),
      issuanceFee: BigInt(5_000_000),
      authorityRegistry: "SPAUTH",
      certificates: new Map(),
      certificateByHash: new Map(),
      certificateBySpouses: new Map(),
      stxTransfers: [],
      blockHeight: BigInt(100),
    };
    this.caller = "SPAUTH";
  }
}

describe("CertificateIssuance.clar", () => {
  let mock: CertificateIssuanceMock;

  beforeEach(() => {
    mock = new CertificateIssuanceMock();
    mock.reset();
  });

  it("rejects issuance by non-authority", () => {
    mock.caller = "SPFAKE";
    const result = mock.issueMarriageCertificate(
      "SP1",
      "SP2",
      BigInt(90),
      "Paris",
      []
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_UNAUTHORIZED);
  });

  it("rejects invalid wedding date in future", () => {
    const result = mock.issueMarriageCertificate(
      "SP1",
      "SP2",
      BigInt(200),
      "Paris",
      []
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_DATE);
  });

  it("rejects empty location", () => {
    const result = mock.issueMarriageCertificate(
      "SP1",
      "SP2",
      BigInt(90),
      "",
      []
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_LOCATION);
  });

  it("rejects metadata over 10 entries", () => {
    const metadata = Array(11).fill({
      lang: "en",
      title: "T",
      description: "D",
    });
    const result = mock.issueMarriageCertificate(
      "SP1",
      "SP2",
      BigInt(90),
      "Paris",
      metadata
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_METADATA_TOO_LARGE);
  });

  it("rejects invalid language code", () => {
    const result = mock.issueMarriageCertificate(
      "SP1",
      "SP2",
      BigInt(90),
      "Paris",
      [{ lang: "xx", title: "Invalid", description: "Bad lang" }]
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_LANGUAGE_CODE);
  });

  it("rejects revoking non-existent certificate", () => {
    const result = mock.revokeCertificate(BigInt(999));
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_CERTIFICATE_NOT_FOUND);
  });

  it("sets issuance fee successfully", () => {
    const result = mock.setIssuanceFee(BigInt(10_000_000));
    expect(result.ok).toBe(true);
    expect(mock.state.issuanceFee).toBe(BigInt(10_000_000));
  });
});
