import { ScopeItemText } from "../driftAnalyzer";

// Verify the ScopeItemText type is correctly shaped
describe("ScopeItemText type", () => {
  it("should accept DELIVERABLE, OUT_OF_SCOPE, and ASSUMPTION kinds", () => {
    const items: ScopeItemText[] = [
      { id: "1", kind: "DELIVERABLE", description: "Build homepage" },
      { id: "2", kind: "OUT_OF_SCOPE", description: "Mobile app development" },
      { id: "3", kind: "ASSUMPTION", description: "Client provides content" },
    ];
    expect(items).toHaveLength(3);
    expect(items[0].kind).toBe("DELIVERABLE");
    expect(items[1].kind).toBe("OUT_OF_SCOPE");
    expect(items[2].kind).toBe("ASSUMPTION");
  });
});
