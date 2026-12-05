// The table of Strikes that Pathbuilder exports as weapons.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { FEATURE_STRIKES, featureStrike, weaponDamageType } from "../../src/data/equipment.js";

describe("featureStrike", () => {
  it("knows a solarian's weapons in Starfinder only", () => {
    assert.equal(featureStrike("Solar Weapon", "sf2e").effect, "Effect: Solar Weapon");
    assert.equal(featureStrike("Solar Twin Weapon", "sf2e").effect, "Effect: Solar Weapon (Twin Weapons)");
    assert.deepEqual(featureStrike("Solar Flare", "sf2e").features, ["Solar Manifestations", "Solar Flare"]);
    assert.equal(featureStrike("Solar Weapon", "pf2e"), undefined);
    assert.equal(featureStrike("Laser Pistol", "sf2e"), undefined);
  });

  it("has an effect with a damage flag, or a list of features", () => {
    for (const strike of FEATURE_STRIKES) {
      assert.equal(Boolean(strike.effect) !== Boolean(strike.features), true, strike.pbName);
      if (strike.effect) assert.equal(typeof strike.damageFlag, "string", strike.pbName);
    }
  });
});

describe("weaponDamageType", () => {
  it("names the damage types of Pathbuilder's weapons", () => {
    assert.equal(weaponDamageType("S"), "slashing");
    assert.equal(weaponDamageType("b"), "bludgeoning");
    assert.equal(weaponDamageType("P"), "piercing");
  });

  it("is undefined for anything else", () => {
    assert.equal(weaponDamageType("F"), undefined);
    assert.equal(weaponDamageType(null), undefined);
    assert.equal(weaponDamageType(undefined), undefined);
  });
});
