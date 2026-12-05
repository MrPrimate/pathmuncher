// The import of a solarian's weapons, with pf2e replaced by the mocks in mock-pf2e.mjs.
// The effects are real sf2e data (tests/fixtures/system).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { Pathmuncher } from "../../src/app/Pathmuncher.js";
import { mockPf2eSystem } from "./mock-pf2e.mjs";

const systemDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../fixtures/system");
const systemItem = (name) => JSON.parse(fs.readFileSync(path.join(systemDir, `${name}.json`), "utf8"));

const weapon = (name, damageType) => ({
  name, qty: 1, prof: "martial", die: "d8", pot: 0, str: "", mat: null, display: name, runes: [],
  damageType, attack: 7, damageBonus: 4, extraDamage: [], increasedDice: false, isInventor: false, grade: "Commercial",
});

// A level 1 solarian with Twin Weapons. Pathbuilder exports the three Strikes as weapons.
const build = () => ({
  name: "Solarian", class: "Solarian", dualClass: null, level: 1, ancestry: "Human", heritage: "Skilled Human",
  background: "Outlaw", deity: "Not set", size: 2, sizeName: "Medium", keyability: "str", languages: [],
  rituals: [], resistances: [], inventorMods: [], mods: {}, abilities: {}, attributes: {}, proficiencies: {},
  feats: [["Twin Weapons", null, "Class Feat", 1, "Solarian Feat 1", "standardChoice", null]],
  specials: ["Solar Manifestations", "Solar Flare", "Solar Weapon"],
  lores: [], equipmentContainers: {}, equipment: [], armor: [],
  specificProficiencies: { trained: [], expert: [], master: [], legendary: [] },
  weapons: [weapon("Solar Weapon", "S"), weapon("Solar Flare", "B"), weapon("Solar Twin Weapon", "P")],
  money: { cp: 0, sp: 0, gp: 0, pp: 0 }, spellCasters: [], focusPoints: 0, focus: {}, formula: [],
  acTotal: {}, pets: [], familiars: [],
});

const item = (name, type) => ({
  _id: foundry.utils.randomID(), name, type, flags: {},
  system: { slug: game.pf2e.system.sluggify(name), rules: [], level: { value: 1 } },
});

// Runs the equipment stage on the build. features: the class features and feats already imported.
const importWeapons = async (features) => {
  const pm = new Pathmuncher({ id: "actor00000000000", items: [] }, { resolveUnansweredChoices: () => ({}) });
  pm.source = build();
  Pathmuncher.normaliseSource(pm.source);
  pm.parser.nameMap();
  pm.parser.fixUps();
  pm.result.class.push(item("Solarian", "class"));
  pm.result.feats.push(...features.map((name) => item(name, "feat")));
  assert.equal(await pm.equipment.processEquipment(), true);
  return pm;
};

const status = (pm) => Object.fromEntries(pm.parsed.weapons.map((w) => [w.pbName, w.status]));
const selections = (effect) => Object.fromEntries(effect.system.rules.filter((r) => r.key === "ChoiceSet").map((r) => [r.flag, r.selection]));
const asked = (pm, effectName) => pm.unansweredChoiceList.filter((c) => c.item.name === effectName).map((c) => c.choices.map((x) => x.value));

describe("import of a solarian's weapons", () => {
  let restore;
  before(() => {
    restore = mockPf2eSystem({
      packs: {
        "sf2e.feat-effects": [systemItem("sf2e-effect-solar-weapon"), systemItem("sf2e-effect-solar-weapon-twin-weapons")],
        "sf2e.equipment": [{ _id: "credstick0000000", name: "Credstick", type: "treasure", system: { slug: "credstick", quantity: 1 } }],
      },
    });
  });
  after(() => restore());

  it("adds the solar weapon effects and no weapon items", async () => {
    const pm = await importWeapons(["Solar Manifestations", "Twin Weapons"]);
    assert.deepEqual(status(pm), { "Solar Weapon": "created", "Solar Flare": "included", "Solar Twin Weapon": "created" });
    assert.deepEqual(pm.result.weapons.map((w) => [w.name, w.type]), [
      ["Effect: Solar Weapon", "effect"],
      ["Effect: Solar Weapon (Twin Weapons)", "effect"],
    ]);
    assert.deepEqual(pm.getImportReport().find((g) => g.type === "weapon")?.names ?? [], []);
  });

  it("flags each effect as a feature Strike", async () => {
    const pm = await importWeapons(["Solar Manifestations", "Twin Weapons"]);
    assert.deepEqual(pm.result.weapons.map((w) => w.flags.pathmuncher.featureStrike), [true, true]);
  });

  it("gives each effect a new id", async () => {
    const pm = await importWeapons(["Solar Manifestations", "Twin Weapons"]);
    const ids = pm.result.weapons.map((w) => w._id);
    assert.equal(new Set(ids).size, 2);
    assert.equal(ids.includes(systemItem("sf2e-effect-solar-weapon")._id), false);
  });

  it("sets the damage type from the build and does not ask for it", async () => {
    const pm = await importWeapons(["Solar Manifestations", "Twin Weapons"]);
    const [solar, twin] = pm.result.weapons;
    assert.equal(selections(solar).solarWeaponDamageType, "slashing");
    assert.equal(selections(twin).damageType, "piercing");
    assert.equal(solar.flags.sf2e.rulesSelections.solarWeaponDamageType, "slashing");
    assert.equal(pm.result.character.flags.sf2e.solarWeaponDamageType, "slashing");
    const damageTypes = ["bludgeoning", "piercing", "slashing"];
    assert.equal(pm.unansweredChoiceList.some((c) => c.choices.some((x) => damageTypes.includes(x.value))), false);
  });

  it("asks for the two traits and the weapon group of each effect", async () => {
    const pm = await importWeapons(["Solar Manifestations", "Twin Weapons"]);
    for (const name of ["Effect: Solar Weapon", "Effect: Solar Weapon (Twin Weapons)"]) {
      const [traitOne, traitTwo, group] = asked(pm, name);
      assert.equal(asked(pm, name).length, 3, name);
      assert.equal(traitOne.includes("reach"), true, name);
      assert.equal(traitTwo.includes("trip"), true, name);
      assert.equal(group.includes("hammer"), true, name);
    }
  });

  it("offers the traits that the system offers for the damage type", async () => {
    const pm = await importWeapons(["Solar Manifestations", "Twin Weapons"]);
    const [solarTraits] = asked(pm, "Effect: Solar Weapon");
    const [twinTraits] = asked(pm, "Effect: Solar Weapon (Twin Weapons)");
    assert.equal(solarTraits.includes("versatile-s"), false);
    assert.equal(solarTraits.includes("versatile-p"), true);
    assert.equal(twinTraits.includes("versatile-p"), false);
    assert.equal(twinTraits.includes("versatile-s"), true);
  });

  it("offers the twin trait only with the Twin Weapons feat", async () => {
    const withFeat = await importWeapons(["Solar Manifestations", "Twin Weapons"]);
    const withoutFeat = await importWeapons(["Solar Manifestations"]);
    assert.equal(asked(withFeat, "Effect: Solar Weapon")[0].includes("twin"), true);
    assert.equal(asked(withoutFeat, "Effect: Solar Weapon")[0].includes("twin"), false);
  });

  it("reports Solar Flare as unmatched when no feature gives it", async () => {
    const pm = await importWeapons([]);
    assert.equal(status(pm)["Solar Flare"], "unmatched");
  });
});

describe("import of a solarian's weapons without the system's effects", () => {
  it("reports the solar weapons as unmatched", async () => {
    const restore = mockPf2eSystem({
      packs: {
        "sf2e.feat-effects": [],
        "sf2e.equipment": [{ _id: "credstick0000000", name: "Credstick", type: "treasure", system: { slug: "credstick", quantity: 1 } }],
      },
    });
    try {
      const pm = await importWeapons(["Solar Manifestations"]);
      assert.deepEqual(status(pm), { "Solar Weapon": "unmatched", "Solar Flare": "included", "Solar Twin Weapon": "unmatched" });
      assert.deepEqual(pm.result.weapons, []);
    } finally {
      restore();
    }
  });
});
