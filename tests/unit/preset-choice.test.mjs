// Pathmuncher#presetChoice.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Pathmuncher } from "../../src/app/Pathmuncher.js";

describe("Pathmuncher#presetChoice", () => {
  // An effect with three ChoiceSets, and the import state that presetChoice changes.
  const effect = () => ({
    name: "Effect: Solar Weapon",
    type: "effect",
    system: {
      rules: [
        {
          key: "ChoiceSet",
          flag: "solarWeaponDamageType",
          actorFlag: true,
          rollOption: "solar-weapon-damage",
          choices: [{ value: "bludgeoning" }, { value: "piercing" }, { value: "slashing" }],
        },
        { key: "ChoiceSet", flag: "traitOne", choices: [{ value: "reach" }, { value: "trip" }] },
        { key: "ChoiceSet", flag: "ancestry", choices: { filter: ["item:type:ancestry"] } },
      ],
    },
  });
  const state = () => ({ presetChoices: new WeakSet(), result: { character: {} } });
  const preset = (pm, document, flag, value) => Pathmuncher.prototype.presetChoice.call(pm, document, flag, value);

  it("sets the selection, the item flag and the actor flag", () => {
    const pm = state();
    const document = effect();
    assert.equal(preset(pm, document, "solarWeaponDamageType", "slashing"), true);
    const [damage, trait] = document.system.rules;
    assert.equal(damage.selection, "slashing");
    assert.equal(document.flags.pf2e.rulesSelections.solarWeaponDamageType, "slashing");
    assert.equal(pm.result.character.flags.pf2e.solarWeaponDamageType, "slashing");
    assert.equal(pm.presetChoices.has(damage), true);
    assert.equal(pm.presetChoices.has(trait), false);
  });

  it("sets the actor flag only for a ChoiceSet with actorFlag", () => {
    const pm = state();
    const document = effect();
    assert.equal(preset(pm, document, "traitOne", "trip"), true);
    assert.equal(document.flags.pf2e.rulesSelections.traitOne, "trip");
    assert.deepEqual(pm.result.character, {});
  });

  it("changes nothing if the ChoiceSet does not offer the value", () => {
    const pm = state();
    const document = effect();
    assert.equal(preset(pm, document, "solarWeaponDamageType", "fire"), false);
    assert.equal(preset(pm, document, "solarWeaponDamageType", undefined), false);
    assert.equal(preset(pm, document, "ancestry", "human"), false);
    assert.equal(preset(pm, document, "noSuchFlag", "slashing"), false);
    assert.equal(document.system.rules.some((r) => "selection" in r), false);
    assert.equal(document.flags, undefined);
    assert.deepEqual(pm.result.character, {});
  });
});
