import { expect, test } from "@playwright/test";

test("WebGPU disabled launches the CPU fallback and explains the badge", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/?screens=2&backend=gpu&ea");
  await expect(page.getByText("Compute backend CPU fallback, grid 256 by 256 samples.")).toBeAttached();
  await expect(
    page.getByRole("paragraph").filter({ hasText: "WebGPU is unavailable. The simulation is running on the CPU." }),
  ).toBeAttached();
  await expect(page.getByRole("button", { name: "Dismiss" })).toBeAttached();
  await page.getByRole("button", { name: "Dismiss" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Dismiss" })).toHaveCount(0);
  // Focus moves to the first control instead of dropping to the page body.
  await expect(page.getByRole("checkbox", { name: "Swap Fourier phase" })).toBeFocused();
  expect(errors).toEqual([]);
});

test("Automatic skips device creation for a reported software adapter", async ({ page }) => {
  await page.addInitScript(() => {
    let deviceRequested = false;
    document.addEventListener("DOMContentLoaded", () => {
      document.documentElement.dataset["deviceRequested"] = String(deviceRequested);
    });
    Object.defineProperty(navigator, "gpu", {
      value: {
        requestAdapter: async () => ({
          info: { isFallbackAdapter: true },
          requestDevice: () => {
            deviceRequested = true;
            document.documentElement.dataset["deviceRequested"] = String(deviceRequested);
            throw new Error("Automatic attempted to open a software device.");
          },
        }),
      },
    });
  });
  await page.goto("/?screens=2&backend=auto&ea");
  await expect(page.getByText("Compute backend CPU fallback, grid 256 by 256 samples.")).toBeAttached();
  await expect(page.locator("html")).toHaveAttribute("data-device-requested", "false");
});

test("the radius slider reaches a range beyond the spectrum crop without leaving a hidden keyboard handle", async ({
  page,
}) => {
  await page.goto("/?screens=3&backend=cpu&ea");
  await page.getByRole("button", { name: /^Filter\b/ }).press("Enter");
  await page.getByRole("option", { name: "Low pass" }).press("Enter");

  const handle = page.getByRole("application", { name: "Outer mask radius handle" });
  const radius = page.getByRole("slider", { name: "Outer radius (bins)" });
  await expect(handle).toHaveCount(1);
  await radius.press("End");
  await expect(radius).toHaveAttribute("aria-valuenow", "62");
  await expect(handle).toHaveCount(0);
  await radius.press("Home");
  await expect(radius).toHaveAttribute("aria-valuenow", "1");
  await expect(handle).toHaveCount(1);
});

/** Lists panels that leave the layout bounds or overlap the notice, badge or Reset All button. */
function findLayoutProblems(settings: Record<string, unknown>): string[] {
  type Bounds = { minX: number; minY: number; maxX: number; maxY: number };
  type SceneNode = {
    children: SceneNode[];
    visible: boolean;
    globalBounds: Bounds & { isEmpty(): boolean };
    constructor: { name: string };
  };
  type View = SceneNode & { layoutBounds: Bounds; globalToLocalBounds(bounds: Bounds): Bounds };
  type Screen = { view: View; model: Record<string, { value: unknown }> };
  const { phet } = globalThis as unknown as {
    phet: { joist: { sim: { selectedScreenProperty: { value: Screen } } } };
  };
  const { view, model } = phet.joist.sim.selectedScreenProperty.value;
  for (const [name, value] of Object.entries(settings)) {
    const property = model[name];
    if (!property) {
      throw new Error(`The screen has no ${name}.`);
    }
    property.value = value;
  }
  const boxes: { name: string; bounds: Bounds }[] = [];
  const visit = (node: SceneNode) => {
    if (!node.visible) {
      return;
    }
    const { name } = node.constructor;
    if (/^(FourierOpticsPanel|ResetAllButton|FieldImageNode|LensSchematicNode)$/.test(name)) {
      boxes.push({ name: `${name} ${boxes.length}`, bounds: view.globalToLocalBounds(node.globalBounds) });
      return;
    }
    node.children.forEach(visit);
  };
  view.children.forEach(visit);
  const problems = boxes.length < 3 ? ["The screen shows too few panels."] : [];
  const { minX, minY, maxX, maxY } = view.layoutBounds;
  boxes.forEach(({ name, bounds }, index) => {
    if (bounds.minX < minX || bounds.minY < minY || bounds.maxX > maxX || bounds.maxY > maxY) {
      problems.push(`${name} leaves the layout bounds`);
    }
    for (const other of boxes.slice(index + 1)) {
      const b = other.bounds;
      if (bounds.minX < b.maxX && b.minX < bounds.maxX && bounds.minY < b.maxY && b.minY < bounds.maxY) {
        problems.push(`${name} overlaps ${other.name}`);
      }
    }
  });
  return problems;
}

const layouts: Record<number, Record<string, unknown>[]> = {
  1: [{}, { barsProperty: true }],
  2: [{}, { apertureProperty: "grating" }, { apertureProperty: "cross" }, { swapProperty: true }],
  3: [
    ...[
      "open",
      "lowPass",
      "highPass",
      "bandPass",
      "verticalSlit",
      "horizontalSlit",
      "dcBlock",
      "phaseDot",
      "painted",
    ].map((filterProperty) => ({ filterProperty })),
    { presetProperty: "phaseContrast" },
  ],
  4: [{}, { illuminationProperty: "incoherent" }],
};

for (const locale of ["en", "es", "fr"]) {
  test(`every panel fits on every screen, with and without the fallback notice (${locale})`, async ({ page }) => {
    for (const [screen, states] of Object.entries(layouts)) {
      await page.goto(`/?screens=${screen}&backend=gpu&ea&locale=${locale}`);
      const dismiss = page.getByRole("button", { name: /^(Dismiss|Cerrar|Fermer|Descartar)$/ });
      await expect(dismiss).toBeAttached();
      for (const state of states) {
        expect(
          await page.evaluate(findLayoutProblems, state),
          `screen ${screen}, notice, ${JSON.stringify(state)}`,
        ).toEqual([]);
      }
      await dismiss.press("Enter");
      await expect(dismiss).toHaveCount(0);
      for (const state of states) {
        expect(await page.evaluate(findLayoutProblems, state), `screen ${screen}, ${JSON.stringify(state)}`).toEqual(
          [],
        );
      }
    }
  });
}
