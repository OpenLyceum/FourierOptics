/**
 * StringManager.ts
 *
 * Centralizes all localized string access for the simulation.
 *
 * Strings are loaded from JSON files per locale and wrapped in reactive
 * Property objects by SceneryStack. When the user switches language in the
 * Preferences dialog, all StringProperties update automatically.
 *
 * ── How to add a locale ───────────────────────────────────────────────────────
 * 1. Create src/i18n/strings_XX.json with the same keys as strings_en.json
 * 2. Import it below and add `XX: stringsXX` to the locale map
 * 3. Add "XX" to `availableLocales` in src/init.ts
 *
 * ── How to add a string ───────────────────────────────────────────────────────
 * 1. Add the key + English value to strings_en.json
 * 2. Add the same key + translated value to ALL other locale files
 *    (TypeScript will show an error here if any locale is missing a key)
 * 3. Expose the new StringProperty via a new getter method below
 */

import type { ReadOnlyProperty } from "scenerystack/axon";
import { LocalizedString } from "scenerystack/chipper";
import stringsEn from "./strings_en.json";
import stringsEs from "./strings_es.json";
import stringsFr from "./strings_fr.json";

// ── Compile-time key-parity check ─────────────────────────────────────────────
// English is the canonical shape; every other locale must match it exactly.
// TypeScript errors here if any locale file is missing (or adds) a key relative to
// English. Add one `satisfies` line per new locale so the check stays exhaustive.
// biome-ignore lint/complexity/noVoid: intentional compile-time type assertion
void (stringsFr satisfies typeof stringsEn);
// biome-ignore lint/complexity/noVoid: intentional compile-time type assertion
void (stringsEn satisfies typeof stringsFr);
// biome-ignore lint/complexity/noVoid: intentional compile-time type assertion
void (stringsEs satisfies typeof stringsEn);
// biome-ignore lint/complexity/noVoid: intentional compile-time type assertion
void (stringsEn satisfies typeof stringsEs);

// ── Build the reactive string property tree ───────────────────────────────────
const stringProperties = LocalizedString.getNestedStringProperties({
  en: stringsEn,
  fr: stringsFr,
  es: stringsEs,
});

/**
 * StringManager is a singleton that provides typed access to all localized
 * strings. Use `StringManager.getInstance()` everywhere — never construct it
 * directly.
 */
export class StringManager {
  private static instance: StringManager | null = null;

  private constructor() {
    // Private — obtain via getInstance()
  }

  public static getInstance(): StringManager {
    if (StringManager.instance === null) {
      StringManager.instance = new StringManager();
    }
    return StringManager.instance;
  }

  /**
   * The simulation title shown in the navigation bar and browser tab.
   * Updates automatically when the locale changes.
   */
  public getTitleStringProperty(): ReadOnlyProperty<string> {
    return stringProperties.titleStringProperty;
  }

  /**
   * Screen name StringProperties used when constructing Screen instances.
   * Each property updates automatically when the locale changes.
   */
  public getScreenNames(): {
    readonly spatialFrequenciesStringProperty: ReadOnlyProperty<string>;
    readonly fourierTransformStringProperty: ReadOnlyProperty<string>;
    readonly spatialFilteringStringProperty: ReadOnlyProperty<string>;
    readonly fourFOpticalSystemStringProperty: ReadOnlyProperty<string>;
  } {
    return {
      spatialFrequenciesStringProperty: stringProperties.screens.spatialFrequenciesStringProperty,
      fourierTransformStringProperty: stringProperties.screens.fourierTransformStringProperty,
      spatialFilteringStringProperty: stringProperties.screens.spatialFilteringStringProperty,
      fourFOpticalSystemStringProperty: stringProperties.screens.fourFOpticalSystemStringProperty,
    };
  }

  public getDimensionsStrings() {
    return stringProperties.dimensions;
  }

  public getAperturesStrings() {
    return stringProperties.apertures;
  }

  public getTransformStrings() {
    return stringProperties.transform;
  }

  public getSpatialStrings() {
    return stringProperties.spatial;
  }

  public getCommonStrings() {
    return stringProperties.common;
  }

  public getImagingObjectStrings() {
    return stringProperties.imagingObjects;
  }

  public getFilterStrings() {
    return stringProperties.filters;
  }

  public getFilterPresetStrings() {
    return stringProperties.filterPresets;
  }

  public getFilteringStrings() {
    return stringProperties.filtering;
  }

  public getFourFStrings() {
    return stringProperties.fourF;
  }

  public getFilterCaptionStrings() {
    return stringProperties.filterCaptions;
  }

  /** Accessibility strings for the Spatial Frequencies screen. */
  public getSpatialFrequenciesA11yStrings() {
    return stringProperties.a11y.spatialFrequencies;
  }

  /** Accessibility strings for the Fourier Transform screen. */
  public getFourierTransformA11yStrings() {
    return stringProperties.a11y.fourierTransform;
  }

  /** Accessibility strings for the Spatial Filtering screen. */
  public getSpatialFilteringA11yStrings() {
    return stringProperties.a11y.spatialFiltering;
  }

  /** Accessibility strings for the 4f Optical System screen. */
  public getFourFOpticalSystemA11yStrings() {
    return stringProperties.a11y.fourFOpticalSystem;
  }

  /** Accessibility strings for every screen, one group per screen key. */
  public getA11yStrings() {
    return stringProperties.a11y;
  }

  /**
   * Simulation-specific preference labels shown in Preferences → Simulation.
   */
  public getPreferences() {
    return stringProperties.preferences;
  }
}
