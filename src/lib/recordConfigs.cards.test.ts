import { describe, expect, it } from "vitest";
import { recordConfigs } from "./recordConfigs";

describe("Credit Cards form config", () => {
  const fields = recordConfigs.credit_cards.fields;
  const byKey = (k: string) => fields.find((f) => f.key === k);

  it("has an optional membership renewal date, next to the annual fee", () => {
    const f = byKey("renewal_date");
    expect(f?.type).toBe("date");
    expect(f?.required).toBeFalsy();
    expect(f?.label).toBe("Membership renewal date");
    const keys = fields.map((x) => x.key);
    expect(keys.indexOf("renewal_date")).toBe(keys.indexOf("annual_fee") + 1);
    expect(f?.section).toBe(byKey("annual_fee")?.section);
  });

  it("offers None as the first Bank / issuer choice, then the usual banks", () => {
    const opts = byKey("issuer")?.options as string[];
    expect(opts[0]).toBe("None");
    expect(opts).toContain("DBS");
    expect(opts.filter((o) => o === "None")).toHaveLength(1);
  });

  it("does not change any other tab's bank list", () => {
    const loanBank = recordConfigs.loans.fields.find((f) => f.key === "bank")?.options as string[];
    expect(loanBank).not.toContain("None");
  });
});
