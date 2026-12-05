/* eslint-disable no-await-in-loop */
import CONSTANTS from "../constants.js";
import logger from "../logger.js";
import utils from "../utils.js";
import { Seasoning } from "./Seasoning.js";

/**
 * Writing a processed import to the actor: which of its items the import replaces (and which were
 * added by hand), creating the new items with the rules pathmuncher has already worked out, and
 * restoring those rules afterwards.
 */
export class ActorWriter {

  /**
   * Whether the system needs the items created before this one already on the actor to create it.
   * On creating an item the system works out its ChoiceSets' options and tests its ChoiceSets' and
   * GrantItems' predicates against the actor as it is, not the items created alongside it. So a
   * ChoiceSet whose options come from the actor (a path into its data or flags, its items, its
   * attacks, or a compendium filter on its roll options) or a rule with a predicate needs the items
   * before it: Psi Development's psi cantrips are an actor flag The Tangible Dream sets.
   */
  static dependsOnActor(item) {
    // the roll options a predicate statement names, however deeply it nests them ({ "lte": ["item:level", 5] })
    const options = (statement) => {
      if (typeof statement === "string") return [statement];
      if (Array.isArray(statement)) return statement.flatMap(options);
      return utils.isObject(statement) ? Object.values(statement).flatMap(options) : [];
    };
    return (item.system?.rules ?? []).some((rule) => {
      if (!["ChoiceSet", "GrantItem"].includes(rule.key)) return false;
      if (Array.isArray(rule.predicate) && rule.predicate.length > 0) return true;
      if (rule.key !== "ChoiceSet") return false;
      const choices = rule.choices;
      if (typeof choices === "string") return true;
      if (Array.isArray(choices)) return choices.some((c) => Array.isArray(c?.predicate) && c.predicate.length > 0);
      if (utils.isObject(choices)) {
        if (choices.ownedItems || choices.attacks || choices.unarmedAttacks) return true;
        return Array.isArray(choices.filter) && options(choices.filter).some((o) => !(/^(item|parent):/).test(o));
      }
      return false;
    });
  }

  /**
   * The feats split into batches to create one after another, in order: a feat that depends on the
   * actor (dependsOnActor) starts a new batch, so everything before it is on the actor when it is
   * created. Creating each feat on its own did the same at the cost of a round trip, and the system
   * preparing the whole actor again, for every feat.
   */
  static featBatches(feats) {
    const batches = [];
    for (const feat of feats) {
      if (batches.length === 0 || ActorWriter.dependsOnActor(feat)) batches.push([]);
      batches.at(-1).push(feat);
    }
    return batches;
  }

  static #hasSelection(rule) {
    return rule.selection !== undefined && rule.selection !== null;
  }

  /**
   * The rules to create an item with, before its full rules are restored (#createAndUpdateItemsWithRuleRestore),
   * and for each the index of the rule it came from. Rules the system would apply, or grant from,
   * before the rest of the import is on the actor are left out. A ChoiceSet the import answered loses
   * its options' predicates, which could hide the answer and make the system ask again (two copies of
   * Specialty Crafting). One it did not answer keeps them, so the system asks with the options the
   * actor can take.
   */
  static creationRules(rules) {
    const kept = rules
      .map((rule, index) => ({ rule, index }))
      .filter(({ rule: r }) => {
        const excludedKeys = ["ActiveEffectLike", "AdjustModifier", "Resistance", "Strike"].includes(r.key);
        const grantItemWithFlags = ["GrantItem"].includes(r.key)
          && (foundry.utils.hasProperty(r, "flag") || foundry.utils.getProperty(r, "pathmuncherImport"));
        const objectSelection = ["ChoiceSet"].includes(r.key) && utils.isObject(r.selection);
        return !excludedKeys && !grantItemWithFlags && !objectSelection;
      });
    return {
      rules: kept.map(({ rule: r }) => {
        if (r.key === "ChoiceSet") {
          if ((utils.isString(r.choices) || utils.isObject(r.choices)) && r.choiceQueryResults) {
            r.choices = r.choiceQueryResults;
          }
          if (Array.isArray(r.choices) && ActorWriter.#hasSelection(r)) {
            r.choices = r.choices.map((c) => {
              delete c.predicate;
              return c;
            });
          }
        }
        if (r.pathmuncherImport) r.pathmuncherImport = undefined;
        return r;
      }),
      indexes: kept.map(({ index }) => index),
    };
  }

  /**
   * Copies the answers the system asked for while creating an item into the rules that are about to
   * replace its rules, so restoring them does not lose the answers. createdRules: the item's rules
   * as created; indexes: for each, the index of its rule in rules (creationRules). Only ChoiceSets
   * the import left unanswered take an answer.
   */
  static keepPromptedSelections(rules, createdRules, indexes) {
    if (!Array.isArray(createdRules) || createdRules.length !== indexes.length) return rules;
    createdRules.forEach((created, i) => {
      const rule = rules[indexes[i]];
      if (created?.key !== "ChoiceSet" || rule?.key !== "ChoiceSet") return;
      if (ActorWriter.#hasSelection(rule) || !ActorWriter.#hasSelection(created)) return;
      rule.selection = created.selection;
      // the system sets a default flag, and a roll option naming the item chosen, along with the answer
      for (const key of ["flag", "rollOption"]) {
        if (created[key] !== undefined) rule[key] = created[key];
      }
    });
    return rules;
  }

  /** @param {Pathmuncher} pm  the import this works for, whose state it reads and adds to */
  constructor(pm) {
    this.pm = pm;
  }

  // the import's state, which this reads and adds to

  get actor() {
    return this.pm.actor;
  }

  get autoAddedFeatureItems() {
    return this.pm.autoAddedFeatureItems;
  }

  get boosts() {
    return this.pm.boosts;
  }

  get options() {
    return this.pm.options;
  }

  get processed() {
    return this.pm.processed;
  }

  get result() {
    return this.pm.result;
  }

  static COIN_SLUGS = ["platinum-pieces", "gold-pieces", "silver-pieces", "copper-pieces", "upb", "credstick"];

  /**
   * The import option that replaces this kind of item, or null for items an import never touches
   * (conditions, effects other than feature Strikes, and any other type pathmuncher does not create).
   */
  static IMPORT_OPTION_BY_ITEM_TYPE = {
    treasure: "addTreasure",
    class: "addClass",
    deity: "addDeity",
    background: "addBackground",
    heritage: "addHeritage",
    ancestry: "addAncestry",
    feat: "addFeats",
    action: "addFeats",
    equipment: "addEquipment",
    backpack: "addEquipment",
    consumable: "addEquipment",
    ammo: "addEquipment",
    book: "addEquipment",
    weapon: "addWeapons",
    armor: "addArmor",
    shield: "addArmor",
    lore: "addLores",
    spell: "addSpells",
    spellcastingEntry: "addSpells",
  };

  static importOptionForItem(item) {
    if (item.type === "treasure" && ActorWriter.COIN_SLUGS.includes(item.system?.slug)) return "addMoney";
    // Replace an effect only if it is a feature Strike. Feats can also grant effects.
    if (item.type === "effect") {
      return foundry.utils.getProperty(item, `flags.${CONSTANTS.FLAG_NAME}.featureStrike`) === true ? "addWeapons" : null;
    }
    return ActorWriter.IMPORT_OPTION_BY_ITEM_TYPE[item.type] ?? null;
  }

  /** Items this import will replace: those whose import option is ticked. */
  #replaceableItems() {
    return this.actor.items.filter((i) => {
      const option = ActorWriter.importOptionForItem(i);
      return option !== null && this.options[option];
    });
  }

  /**
   * Items the import would replace that pathmuncher did not create: added by hand after an import
   * (homebrew, loot) or present before the first import. Items granted by one of these count with it.
   * Actors imported before pathmuncher flagged its items have no flagged items; for those, everything
   * in an imported category is treated as imported, as it always was.
   */
  findHandAddedItems() {
    const isImported = (item) => foundry.utils.getProperty(item, `flags.${CONSTANTS.FLAG_NAME}.imported`) === true;
    const legacyImport = !this.actor.items.some(isImported)
      && foundry.utils.hasProperty(this.actor, `flags.${CONSTANTS.FLAG_NAME}.addFeats`);
    if (legacyImport) return [];

    const ownedByImport = (item, seen = new Set()) => {
      if (isImported(item)) return true;
      const grantedBy = this.actor.items.get(item.flags[game.system.id]?.grantedBy?.id);
      if (!grantedBy || seen.has(grantedBy.id)) return false;
      seen.add(grantedBy.id);
      return ownedByImport(grantedBy, seen);
    };
    return this.#replaceableItems().filter((i) => !ownedByImport(i));
  }

  static #spellKey(spell) {
    return spell.system?.slug || Seasoning.slug(spell.name);
  }

  /**
   * The spells the actor has marked as signature spells, which the import is about to replace:
   * spellcasting entry name → spell slug → the rank it is known at. Pathbuilder's export doesn't say
   * which spells are signature spells, so the marks made on the sheet are all there is to keep.
   */
  #signatureSpells(keepItemIds) {
    const keep = new Set(keepItemIds);
    const marks = new Map();
    const marked = this.actor.itemTypes.spell.filter((spell) => spell.system.location?.signature && !keep.has(spell.id));
    for (const spell of marked) {
      const entry = this.actor.items.get(spell.system.location.value);
      if (entry && !marks.has(entry.name)) marks.set(entry.name, new Map());
      marks.get(entry?.name)?.set(ActorWriter.#spellKey(spell), spell.system.location.heightenedLevel ?? spell.system.level?.value);
    }
    return marks;
  }

  /**
   * Marks the imported spells the actor had as signature spells (#signatureSpells) again: in the
   * entry of the same name, the copy known at the same rank or else the lowest. Returns the names of
   * the entries that have signature spells (the build has the Signature Spells feature) but none to
   * mark, for the import notes.
   */
  #keepSignatureSpells(marks) {
    const unmarked = [];
    const signatureEntries = (this.pm.source.specials ?? []).includes("Signature Spells")
      ? this.pm.source.spellCasters.filter((c) => c.spellcastingType === "spontaneous"
        && [this.pm.source.class, this.pm.source.dualClass].includes(c.name)).map((c) => c.name)
      : [];
    for (const entry of this.result.casters) {
      const entryMarks = marks.get(entry.name) ?? new Map();
      if (entryMarks.size === 0 && signatureEntries.includes(entry.name)) unmarked.push(entry.name);
      const spells = this.result.spells.filter((s) => s.system.location?.value === entry._id);
      for (const [key, rank] of entryMarks) {
        const copies = spells.filter((s) => ActorWriter.#spellKey(s) === key)
          .sort((a, b) => (a.system.location.heightenedLevel ?? 0) - (b.system.location.heightenedLevel ?? 0));
        const spell = copies.find((s) => s.system.location.heightenedLevel === rank) ?? copies[0];
        if (spell) spell.system.location.signature = true;
      }
    }
    return unmarked;
  }

  async #removeDocumentsToBeUpdated(keepItemIds) {
    const keep = new Set(keepItemIds);
    const deleteIds = this.#replaceableItems()
      .filter((i) => !keep.has(i.id))
      .map((i) => i.id);
    logger.debug("Removing items before import", { deleteIds, keepItemIds });
    await this.actor.deleteEmbeddedDocuments("Item", deleteIds);
  }

  async #createAndUpdateItemsWithRuleRestore(items) {
    const ruleUpdates = [];
    // item id → the index in its full rules of each rule it is created with
    const ruleIndexes = new Map();

    const newItems = foundry.utils.deepClone(items);

    for (const item of newItems) {
      // marks the item as pathmuncher's, so a re-import can tell it from items added by hand
      foundry.utils.setProperty(item, `flags.${CONSTANTS.FLAG_NAME}.imported`, true);
      if (item.system.rules?.length > 0) {
        ruleUpdates.push({
          _id: item._id,
          system: {
            rules: foundry.utils.deepClone(item.system.rules).map((r) => {
              delete r.choiceQueryResults;
              return r;
            }),
          },
        });
        const { rules, indexes } = ActorWriter.creationRules(item.system.rules);
        item.system.rules = rules;
        ruleIndexes.set(item._id, indexes);
      }
    }

    logger.debug(`Creating items ${newItems.map((i) => i.name).join(", ")}`, newItems);
    const created = await this.actor.createEmbeddedDocuments("Item", newItems, { keepId: true });
    // the choices the import left unanswered were asked as the items were created: keep the answers
    for (const update of ruleUpdates) {
      const createdRules = created.find((doc) => doc.id === update._id)?._source.system.rules;
      ActorWriter.keepPromptedSelections(update.system.rules, createdRules, ruleIndexes.get(update._id));
    }
    logger.debug("Rule updates", ruleUpdates);
    await this.actor.updateEmbeddedDocuments("Item", ruleUpdates);
  }

  async #updateItems(type) {
    logger.debug(`Updating ${type}`, this.result[type]);
    await this.actor.updateEmbeddedDocuments("Item", this.result[type]);
  }

  async #createActorEmbeddedDocuments() {
    this.pm.statusUpdate(1, 12, "Character", "Eating");
    if (this.options.addDeity) await this.#createAndUpdateItemsWithRuleRestore(this.result.deity);
    if (this.options.addAncestry) await this.#createAndUpdateItemsWithRuleRestore(this.result.ancestry);
    if (this.options.addHeritage) await this.#createAndUpdateItemsWithRuleRestore(this.result.heritage);
    if (this.options.addBackground) await this.#createAndUpdateItemsWithRuleRestore(this.result.background);
    if (this.options.addClass) await this.#createAndUpdateItemsWithRuleRestore(this.result.class);
    if (this.options.addLores) await this.#createAndUpdateItemsWithRuleRestore(this.result.lores);

    if (this.options.addFeats) {
      const batches = ActorWriter.featBatches(this.result.feats);
      for (const [i, batch] of batches.entries()) {
        this.pm.statusUpdate(i, batches.length, "Feats", "Eating");
        await this.#createAndUpdateItemsWithRuleRestore(batch);
      }
    }
    if (this.options.addSpells) {
      this.pm.statusUpdate(3, 12, "Spells", "Eating");
      await this.#createAndUpdateItemsWithRuleRestore(this.result.casters);
      await this.#createAndUpdateItemsWithRuleRestore(this.result.spells);
    }
    this.pm.statusUpdate(4, 12, "Equipment", "Eating");
    if (this.options.addEquipment) {
      await this.#createAndUpdateItemsWithRuleRestore(this.result.equipment);
      await this.#updateItems("equipment");
    }
    if (this.options.addWeapons) await this.#createAndUpdateItemsWithRuleRestore(this.result.weapons);
    if (this.options.addArmor) {
      await this.#createAndUpdateItemsWithRuleRestore(this.result.armor);
      await this.#updateItems("armor");
    }
    if (this.options.addTreasure) await this.#createAndUpdateItemsWithRuleRestore(this.result.treasure);
    if (this.options.addMoney) await this.#createAndUpdateItemsWithRuleRestore(this.result.money);
  }

  async #restoreEmbeddedRuleLogic() {
    const importedItems = this.actor.items.map((i) => i._id);
    // Loop back over items and add rule and item progression data back in.
    logger.debug("Restoring logic", () => ({ currentActor: foundry.utils.duplicate(this.actor) }));
    const itemUpdates = [];
    for (const [key, value] of Object.entries(this.autoAddedFeatureItems)) {
      if (importedItems.includes(key)) {
        itemUpdates.push({
          _id: `${key}`,
          system: {
            items: foundry.utils.deepClone(value),
          },
        });
      }
    }
    this.pm.statusUpdate(1, 12, "Feats", "Clearing");
    logger.debug("Restoring granted item logic", itemUpdates);
    await this.actor.updateEmbeddedDocuments("Item", itemUpdates);

    const focus = foundry.utils.getProperty(this.result.character, "system.resources.focus");
    if (focus) await this.actor.update({ "system.resources.focus": focus });
  }

  /**
   * Replaces the actor's imported items with the processed result.
   * keepItemIds: items in replaced categories to keep anyway; defaults to every item added by hand
   * (findHandAddedItems), so nothing pathmuncher did not create is removed unless asked.
   */
  async updateActor({ keepItemIds = this.findHandAddedItems().map((i) => i.id) } = {}) {
    // removing the actor's items is only safe once a complete result has been built
    if (!this.processed) {
      throw new Error("Pathmuncher: updateActor called before processCharacter completed");
    }
    if (this.options.addSpells) this.pm.unmarkedSignatureEntries = this.#keepSignatureSpells(this.#signatureSpells(keepItemIds));
    await this.#removeDocumentsToBeUpdated(keepItemIds);

    if (!this.options.addName) {
      delete this.result.character.name;
      delete this.result.character.prototypeToken.name;
    }
    if (!this.options.addFormulas) {
      delete this.result.character.system.crafting?.formulas;
    }

    if (!this.boosts.custom) {
      foundry.utils.setProperty(this.result.character, `system.abilities`, null);
    }

    logger.debug("Generated result", this.result);
    await this.actor.update(this.result.character);
    await this.#createActorEmbeddedDocuments();
    await this.#restoreEmbeddedRuleLogic();
  }


}
