import { describe, it, expect } from "vitest";
import { constantsIn, isConstantsTable, keepWhole, mentionsNumber, namedConstantsIn, specPreference, specTerms } from "./specSelect";

const TABLE = "Specification > Constants > Consensus layer: | Name | Value |\n| - | - |\n| `COMPOUNDING_WITHDRAWAL_PREFIX` | `Bytes1('0x02')` |\n| `MIN_ACTIVATION_BALANCE` | `Gwei(2**5 * 10**9)`  (32 ETH) |\n| `MAX_EFFECTIVE_BALANCE_ELECTRA` | `Gwei(2**11 * 10**9)` (2048 ETH) |";
const TITLE = "Ethereum EIPs/ERCs: EIP-7251: Increase the MAX_EFFECTIVE_BALANCE";

describe("specTerms", () => {
  it("takes the standard's number and, for a page named by number, its title's constant", () => {
    const t = specTerms("How many validators before EIP-7251?", TITLE)!;
    expect(t.numbers).toEqual(["EIP-7251"]);
    expect(t.constants).toEqual(["MAX_EFFECTIVE_BALANCE"]);
  });
  it("takes constants the question names, in capitals", () => {
    const t = specTerms("What does MIN_ACTIVATION_BALANCE mean?", TITLE)!;
    expect(t.numbers).toEqual([]);
    expect(t.constants).toEqual(["MIN_ACTIVATION_BALANCE"]);
  });
  it("is null when the question names neither a standard nor a constant (nothing is preferred)", () => {
    expect(specTerms("How does staking work on Ethereum?", TITLE)).toBeNull();
  });
  it("ignores another standard's number: the page is not the one named", () => {
    expect(specTerms("What is EIP-1559?", TITLE)).toBeNull();
  });
});

describe("constants", () => {
  it("finds UPPER_SNAKE constants, not plain capitals", () => {
    expect(constantsIn("`MAX_EFFECTIVE_BALANCE` is 32 ETH, ETH and BLS and `MIN_ACTIVATION_BALANCE`")).toEqual(["MAX_EFFECTIVE_BALANCE", "MIN_ACTIVATION_BALANCE"]);
  });
  it("relates a named constant to its longer variant at a _ boundary only", () => {
    const t = specTerms("What is MAX_EFFECTIVE_BALANCE?", TITLE)!;
    expect(namedConstantsIn(TABLE, t)).toEqual(["MAX_EFFECTIVE_BALANCE_ELECTRA"]);
    expect(namedConstantsIn("`MAX_EFFECTIVE_BALANCEX` | 1", t)).toEqual([]);
  });
  it("matches a constant written as words", () => {
    const t = specTerms("What is the min activation balance in EIP-7251?", TITLE)!;
    expect(namedConstantsIn(TABLE, t)).toContain("MIN_ACTIVATION_BALANCE");
  });
});

describe("preference", () => {
  const t = specTerms("I want to stake 10,000 ETH. How many validators did I need before EIP-7251?", TITLE)!;
  it("ranks a matching constants table 2, a passage naming the number or a constant 1, others 0", () => {
    expect(isConstantsTable(TABLE)).toBe(true);
    expect(specPreference(TABLE, t)).toBe(2);
    expect(specPreference("The `MAX_EFFECTIVE_BALANCE` limits a validator.", t)).toBe(1);
    expect(specPreference("As described in EIP 7251, validators consolidate.", t)).toBe(1);
    expect(specPreference("Consolidation requests are queued by the contract.", t)).toBe(0);
  });
  it("prefers the Abstract of a page named by number, and not of a page named only by a constant", () => {
    expect(specPreference("Clients must stop serving history.", specTerms("What does EIP-4444 change?", "EIP-4444: Bound Historical Data")!, "Abstract")).toBe(1);
    expect(specPreference("Clients must stop serving history.", specTerms("What is HISTORY_PRUNE_EPOCHS?", "EIP-4444: Bound Historical Data")!, "Abstract")).toBe(0);
  });
  it("keeps whole only a constants table with a named constant", () => {
    expect(keepWhole(TABLE, t)).toBe(true);
    expect(keepWhole(TABLE, null)).toBe(false);
    expect(keepWhole("| Name | Value |\n| - | - |\n| `FOO_BAR` | 1 |", t)).toBe(false);
    expect(keepWhole("The `MAX_EFFECTIVE_BALANCE` is 32 ETH.", t)).toBe(false);
  });
  it("reads the number in its written forms", () => {
    expect(mentionsNumber("see EIP 7251", t)).toBe(true);
    expect(mentionsNumber("see EIP-72510", t)).toBe(false);
  });
});
