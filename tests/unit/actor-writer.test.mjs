// Which feats the import can create together, and which need the feats before them on the actor first.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ActorWriter } from "../../src/app/ActorWriter.js";

const feat = (name, rules = []) => ({ name, type: "feat", system: { rules } });

describe("ActorWriter.dependsOnActor", () => {
  it("is false for a feat without ChoiceSets or GrantItems, or with fixed ones", () => {
    assert.equal(ActorWriter.dependsOnActor(feat("Toughness", [{ key: "FlatModifier", predicate: ["self:effect:x"] }])), false);
    assert.equal(ActorWriter.dependsOnActor(feat("Gate", [{ key: "ChoiceSet", choices: [{ value: "expand" }, { value: "fork" }] }])), false);
    assert.equal(ActorWriter.dependsOnActor(feat("Granter", [{ key: "GrantItem", uuid: "Compendium.pf2e.feats-srd.Item.x" }])), false);
  });

  it("is false for a compendium filter on the item alone", () => {
    const filter = ["item:level:1", { or: ["item:trait:wizard", "item:trait:spellshape"] }, { lte: ["item:level", "parent:granter:level"] }];
    assert.equal(ActorWriter.dependsOnActor(feat("Arcane Thesis", [{ key: "ChoiceSet", choices: { filter } }])), false);
  });

  it("is true when the options come from the actor", () => {
    // Psi Development: the psi cantrips are a flag The Tangible Dream sets on the actor
    assert.equal(ActorWriter.dependsOnActor(feat("Psi Development", [{ key: "ChoiceSet", choices: "flags.system.psychic.dedication.psiCantrips" }])), true);
    assert.equal(ActorWriter.dependsOnActor(feat("Weapon pick", [{ key: "ChoiceSet", choices: { ownedItems: true, types: ["weapon"] } }])), true);
    assert.equal(ActorWriter.dependsOnActor(feat("Strike pick", [{ key: "ChoiceSet", choices: { attacks: true } }])), true);
    assert.equal(ActorWriter.dependsOnActor(feat("Filtered", [{ key: "ChoiceSet", choices: { filter: ["item:trait:impulse", "feature:air-gate"] } }])), true);
  });

  it("is true when a ChoiceSet, a choice or a GrantItem has a predicate", () => {
    assert.equal(ActorWriter.dependsOnActor(feat("Threshold", [{ key: "GrantItem", uuid: "x", predicate: ["kinetic-gate:first-threshold:expand"] }])), true);
    assert.equal(ActorWriter.dependsOnActor(feat("Choice", [{ key: "ChoiceSet", choices: [{ value: "a", predicate: ["feat:b"] }] }])), true);
  });
});

describe("ActorWriter.featBatches", () => {
  it("keeps the feats in order, starting a new batch at each feat that depends on the actor", () => {
    const dream = feat("The Tangible Dream");
    const psi = feat("Psi Development", [{ key: "ChoiceSet", choices: "flags.system.psychic.dedication.psiCantrips" }]);
    const batches = ActorWriter.featBatches([feat("A"), dream, psi, feat("B"), feat("C")]);
    assert.deepEqual(batches.map((b) => b.map((f) => f.name)), [["A", "The Tangible Dream"], ["Psi Development", "B", "C"]]);
  });

  it("makes one batch when nothing depends on the actor, and none for no feats", () => {
    assert.equal(ActorWriter.featBatches([feat("A"), feat("B")]).length, 1);
    assert.deepEqual(ActorWriter.featBatches([]), []);
  });
});

const choiceSet = (flag, selection) => ({
  key: "ChoiceSet", flag, ...(selection === undefined ? {} : { selection }),
  choices: [{ value: "a", predicate: ["feat:x"] }, { value: "b" }],
});

describe("ActorWriter.creationRules", () => {
  it("leaves out the rules applied after creation, and says where each kept rule came from", () => {
    const rules = [{ key: "Strike" }, choiceSet("one", "a"), { key: "GrantItem", flag: "g" }, { key: "Note" }, choiceSet("two")];
    const { rules: kept, indexes } = ActorWriter.creationRules(structuredClone(rules));
    assert.deepEqual(kept.map((r) => r.key), ["ChoiceSet", "Note", "ChoiceSet"]);
    assert.deepEqual(indexes, [1, 3, 4]);
  });

  it("drops the options' predicates of an answered ChoiceSet, and keeps those of an unanswered one", () => {
    const { rules } = ActorWriter.creationRules([choiceSet("one", "a"), choiceSet("two"), choiceSet("three", null)]);
    assert.equal(rules[0].choices[0].predicate, undefined, "answered");
    assert.deepEqual(rules[1].choices[0].predicate, ["feat:x"], "unanswered");
    assert.deepEqual(rules[2].choices[0].predicate, ["feat:x"], "null selection");
  });
});

describe("ActorWriter.keepPromptedSelections", () => {
  it("copies the answers given at the system's prompts into the rules to restore", () => {
    // the Strike is left out on creation; the system asked for "two" and set its roll option
    const rules = [{ key: "Strike" }, choiceSet("one", "a"), choiceSet("two")];
    const created = [choiceSet("one", "a"), { ...choiceSet("two", "b"), rollOption: "two-option" }];
    ActorWriter.keepPromptedSelections(rules, created, [1, 2]);
    assert.equal(rules[2].selection, "b");
    assert.equal(rules[2].rollOption, "two-option");
    assert.deepEqual(rules[2].choices[0].predicate, ["feat:x"], "keeps the full rule's options");
  });

  it("does not change an answer the import gave, or a choice left unanswered", () => {
    const rules = [choiceSet("one", "a"), choiceSet("two")];
    ActorWriter.keepPromptedSelections(rules, [choiceSet("one", "b"), choiceSet("two")], [0, 1]);
    assert.equal(rules[0].selection, "a");
    assert.equal(rules[1].selection, undefined);
  });

  it("takes the flag the system gave a ChoiceSet without one", () => {
    const rules = [{ key: "ChoiceSet", choices: [{ value: "b" }] }];
    ActorWriter.keepPromptedSelections(rules, [{ key: "ChoiceSet", flag: "skilledHuman", selection: "b", choices: [] }], [0]);
    assert.equal(rules[0].flag, "skilledHuman");
  });

  it("changes nothing when the created rules do not line up", () => {
    const rules = [choiceSet("one")];
    ActorWriter.keepPromptedSelections(rules, [choiceSet("one", "b"), { key: "Note" }], [0]);
    ActorWriter.keepPromptedSelections(rules, undefined, [0]);
    assert.equal(rules[0].selection, undefined);
  });
});
