import { describe, expect, it } from "vitest";
import { positionLibraryMenu } from "@/components/trainer/FloatingLibraryMenu";

describe("library action menu placement", () => {
    it("keeps the top action menu inside a narrow viewport", () => {
        const position = positionLibraryMenu({ top: 60, right: 315, bottom: 104 }, { width: 320, height: 480 }, 104);
        expect(position.left).toBeGreaterThanOrEqual(8);
        expect(position.left + 178).toBeLessThanOrEqual(312);
        expect(position.top).toBeGreaterThanOrEqual(8);
        expect(position.top + 104).toBeLessThanOrEqual(472);
    });

    it("opens above its trigger when a menu would overflow at the viewport bottom", () => {
        const position = positionLibraryMenu({ top: 420, right: 390, bottom: 464 }, { width: 390, height: 480 }, 104);
        expect(position.top).toBeLessThan(420);
        expect(position.left + 178).toBeLessThanOrEqual(382);
    });
});
