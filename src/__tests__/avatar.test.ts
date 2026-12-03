// v195.1: initials are letters only. A name whose second word starts
// with punctuation -- "Sponsor (Clinic)" -- used to render "S(" in the
// avatar circle; the stray character was the word's first character,
// taken literally.
import { describe, it, expect } from "vitest";
import { initials } from "../lib/avatar";

describe("initials (v195.1 letters only)", () => {
  it("takes the first letters of the first two words", () => {
    expect(initials("Pat Sponsor")).toBe("PS");
    expect(initials("karissa.keaton@example.com")).toBe("KK");
  });

  it("skips punctuation at the start of a word", () => {
    expect(initials("Sponsor (Clinic)")).toBe("SC");
    expect(initials("Sam [Vendor]")).toBe("SV");
  });

  it("keeps the one-word and fallback behavior", () => {
    expect(initials("Madonna")).toBe("MA");
    expect(initials("")).toBe("?");
    expect(initials("mileskarissa@gmail.com")).toBe("MI");
  });
});
