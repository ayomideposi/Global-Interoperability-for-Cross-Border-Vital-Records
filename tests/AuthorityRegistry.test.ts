// AuthorityRegistry.test.ts

import { describe, it, expect, beforeEach } from "vitest";

const ERR_UNAUTHORIZED = 200;
const ERR_ALREADY_REGISTERED = 201;
const ERR_NOT_REGISTERED = 202;
const ERR_INVALID_NAME = 203;
const ERR_INVALID_COUNTRY = 204;
const ERR_INVALID_LEVEL = 205;
const ERR_INVALID_URL = 206;
const ERR_MAX_AUTHORITIES = 207;
const ERR_INSUFFICIENT_SIGS = 208;
const ERR_INVALID_SIGNER = 209;

interface Authority {
  name: string;
  country: string;
  level: string;
  website: string;
  "registered-at": bigint;
  status: string;
  issuer: string;
}

interface PendingRegistration {
  "authority-id": bigint;
  signatures: string[];
}

interface MockState {
  nextAuthorityId: bigint;
  maxAuthorities: bigint;
  registrationFee: bigint;
  requiredSignatures: bigint;
  authorities: Map<bigint, Authority>;
  authorityByIssuer: Map<string, bigint>;
  authorityByName: Map<string, bigint>;
  pendingRegistrations: Map<bigint, PendingRegistration>;
  stxTransfers: Array<{ amount: bigint; from: string; to: string }>;
  blockHeight: bigint;
  activeAuthorities: Set<string>;
}

class AuthorityRegistryMock {
  state: MockState = {
    nextAuthorityId: BigInt(0),
    maxAuthorities: BigInt(500),
    registrationFee: BigInt(10_000_000),
    requiredSignatures: BigInt(3),
    authorities: new Map(),
    authorityByIssuer: new Map(),
    authorityByName: new Map(),
    pendingRegistrations: new Map(),
    stxTransfers: [],
    blockHeight: BigInt(100),
    activeAuthorities: new Set(),
  };
  caller = "SPAUTH1";

  private isActiveAuthority(principal: string): boolean {
    return this.state.activeAuthorities.has(principal);
  }

  registerAuthority(
    name: string,
    country: string,
    level: string,
    website: string
  ): { ok: boolean; value: any } {
    const id = this.state.nextAuthorityId;
    if (this.state.authorityByIssuer.has(this.caller))
      return { ok: false, value: ERR_ALREADY_REGISTERED };
    if (this.state.authorityByName.has(name))
      return { ok: false, value: ERR_ALREADY_REGISTERED };
    if (id >= this.state.maxAuthorities)
      return { ok: false, value: ERR_MAX_AUTHORITIES };
    if (name.length === 0 || name.length > 100)
      return { ok: false, value: ERR_INVALID_NAME };
    if (country.length !== 3 || !/^[A-Z]+$/.test(country))
      return { ok: false, value: ERR_INVALID_COUNTRY };
    if (!["national", "state", "municipal", "regional"].includes(level))
      return { ok: false, value: ERR_INVALID_LEVEL };
    if (website.length === 0 || website.length > 200)
      return { ok: false, value: ERR_INVALID_URL };

    this.state.stxTransfers.push({
      amount: this.state.registrationFee,
      from: this.caller,
      to: this.caller,
    });
    this.state.authorities.set(id, {
      name,
      country,
      level,
      website,
      "registered-at": this.state.blockHeight,
      status: "pending",
      issuer: this.caller,
    });
    this.state.authorityByIssuer.set(this.caller, id);
    this.state.authorityByName.set(name, id);
    this.state.pendingRegistrations.set(id, {
      "authority-id": id,
      signatures: [this.caller],
    });
    this.state.nextAuthorityId += BigInt(1);
    return { ok: true, value: id };
  }

  approveAuthorityRegistration(
    authorityId: bigint,
    signer: string
  ): { ok: boolean; value: any } {
    const pending = this.state.pendingRegistrations.get(authorityId);
    const authority = this.state.authorities.get(authorityId);
    if (!pending || !authority) return { ok: false, value: ERR_NOT_REGISTERED };
    if (!this.isActiveAuthority(signer))
      return { ok: false, value: ERR_INVALID_SIGNER };
    if (pending.signatures.includes(signer))
      return { ok: false, value: ERR_ALREADY_REGISTERED };

    const newSigs = [...pending.signatures, signer];
    if (newSigs.length > 10) return { ok: false, value: ERR_INSUFFICIENT_SIGS };

    this.state.pendingRegistrations.set(authorityId, {
      "authority-id": authorityId,
      signatures: newSigs,
    });

    if (newSigs.length >= Number(this.state.requiredSignatures)) {
      authority.status = "active";
      this.state.activeAuthorities.add(authority.issuer);
      this.state.pendingRegistrations.delete(authorityId);
      return { ok: true, value: true };
    }
    return { ok: true, value: false };
  }

  suspendAuthority(authorityId: bigint): { ok: boolean; value: any } {
    const authority = this.state.authorities.get(authorityId);
    if (!authority) return { ok: false, value: ERR_NOT_REGISTERED };
    if (!this.isActiveAuthority(this.caller))
      return { ok: false, value: ERR_UNAUTHORIZED };
    if (authority.status !== "active")
      return { ok: false, value: ERR_NOT_REGISTERED };
    authority.status = "suspended";
    this.state.activeAuthorities.delete(authority.issuer);
    return { ok: true, value: true };
  }

  getAuthority(id: bigint): Authority | null {
    return this.state.authorities.get(id) ?? null;
  }

  setRegistrationFee(fee: bigint): { ok: boolean; value: any } {
    if (!this.isActiveAuthority(this.caller))
      return { ok: false, value: ERR_UNAUTHORIZED };
    this.state.registrationFee = fee;
    return { ok: true, value: true };
  }

  reset() {
    this.state = {
      nextAuthorityId: BigInt(0),
      maxAuthorities: BigInt(500),
      registrationFee: BigInt(10_000_000),
      requiredSignatures: BigInt(3),
      authorities: new Map(),
      authorityByIssuer: new Map(),
      authorityByName: new Map(),
      pendingRegistrations: new Map(),
      stxTransfers: [],
      blockHeight: BigInt(100),
      activeAuthorities: new Set(),
    };
    this.caller = "SPAUTH1";
  }
}

describe("AuthorityRegistry.clar", () => {
  let mock: AuthorityRegistryMock;

  beforeEach(() => {
    mock = new AuthorityRegistryMock();
    mock.reset();
  });

  it("registers authority successfully", () => {
    const result = mock.registerAuthority(
      "Civil Registry Paris",
      "FRA",
      "municipal",
      "https://paris.fr"
    );
    expect(result.ok).toBe(true);
    expect(result.value).toBe(BigInt(0));
    const auth = mock.getAuthority(BigInt(0));
    expect(auth?.name).toBe("Civil Registry Paris");
    expect(auth?.status).toBe("pending");
    expect(mock.state.stxTransfers).toHaveLength(1);
  });

  it("rejects duplicate registration by issuer", () => {
    mock.registerAuthority("Paris", "FRA", "municipal", "https://paris.fr");
    const result = mock.registerAuthority(
      "Paris 2",
      "FRA",
      "municipal",
      "https://paris.fr"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ALREADY_REGISTERED);
  });

  it("rejects duplicate name", () => {
    mock.registerAuthority("Paris", "FRA", "municipal", "https://paris.fr");
    mock.caller = "SPAUTH2";
    const result = mock.registerAuthority(
      "Paris",
      "USA",
      "state",
      "https://ny.gov"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ALREADY_REGISTERED);
  });

  it("enforces max authorities limit", () => {
    mock.state.nextAuthorityId = BigInt(500);
    const result = mock.registerAuthority(
      "Last",
      "USA",
      "national",
      "https://gov.us"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_MAX_AUTHORITIES);
  });

  it("suspends active authority", () => {
    mock.registerAuthority("Paris", "FRA", "municipal", "https://paris.fr");
    mock.state.activeAuthorities.add("SPAUTH1");
    mock.state.authorities.get(BigInt(0))!.status = "active";
    const result = mock.suspendAuthority(BigInt(0));
    expect(result.ok).toBe(true);
    const auth = mock.getAuthority(BigInt(0));
    expect(auth?.status).toBe("suspended");
  });

  it("sets registration fee", () => {
    mock.state.activeAuthorities.add("SPAUTH1");
    const result = mock.setRegistrationFee(BigInt(20_000_000));
    expect(result.ok).toBe(true);
    expect(mock.state.registrationFee).toBe(BigInt(20_000_000));
  });

  it("rejects invalid country code", () => {
    const result = mock.registerAuthority(
      "Paris",
      "FR",
      "municipal",
      "https://paris.fr"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_COUNTRY);
  });

  it("rejects invalid level", () => {
    const result = mock.registerAuthority(
      "Paris",
      "FRA",
      "invalid",
      "https://paris.fr"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_LEVEL);
  });

  it("tracks pending state correctly", () => {
    mock.registerAuthority("Paris", "FRA", "municipal", "https://paris.fr");
    const pending = mock.state.pendingRegistrations.get(BigInt(0));
    expect(pending?.signatures).toHaveLength(1);
    expect(pending?.signatures[0]).toBe("SPAUTH1");
  });
});
