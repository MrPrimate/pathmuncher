// Mocks of the pf2e system (sf2e uses the same code) and of Foundry compendium packs.
// The import calls these parts to resolve ChoiceSets.
// Each mock copies the behaviour of the source file named in its comment.
// The mocks support only ChoiceSets with a list of choices.
// They do not prove what the system does with the imported items. tests/foundry does that.

/** Mock of pf2e Predicate (src/module/system/predication.ts). Supports strings, compounds and "eq". */
class MockPf2ePredicate {
  constructor(statements = []) {
    this.statements = statements;
  }

  test(rollOptions = []) {
    const domain = rollOptions instanceof Set ? rollOptions : new Set(rollOptions);
    const isTrue = (s) => {
      if (typeof s === "string") return domain.has(s);
      if ("and" in s) return s.and.every(isTrue);
      if ("nand" in s) return !s.nand.every(isTrue);
      if ("or" in s) return s.or.some(isTrue);
      if ("nor" in s) return !s.nor.some(isTrue);
      if ("not" in s) return !isTrue(s.not);
      if ("eq" in s) return typeof s.eq[1] === "string" ? s.eq[0] === s.eq[1] : domain.has(`${s.eq[0]}:${s.eq[1]}`);
      throw new Error(`mock-pf2e: unsupported predicate statement: ${JSON.stringify(s)}`);
    };
    return this.statements.every(isTrue);
  }
}

const slug = (item) => item.system?.slug ?? game.pf2e.system.sluggify(item.name);

/** Mock of pf2e ItemPF2e. */
class MockPf2eItem {
  constructor(source, actor) {
    Object.assign(this, structuredClone(source));
    this.actor = actor;
  }

  getRollOptions() {
    return [];
  }
}

/**
 * Mock of pf2e ActorPF2e, made from item sources.
 * Roll options: "class:<slug>", "feat:<slug>", and "<rollOption>:<selection>" for each answered
 * ChoiceSet (pf2e ChoiceSetRuleElement constructor).
 */
export class MockPf2eActor {
  constructor(source) {
    this.source = structuredClone(source);
    this.items = (source.items ?? []).map((item) => new MockPf2eItem(item, this));
  }

  getEmbeddedDocument(_type, id) {
    return this.items.find((item) => item._id === id);
  }

  getRollOptions() {
    return this.items.flatMap((item) => {
      const own = ["class", "feat"].includes(item.type) ? [`${item.type}:${slug(item)}`] : [];
      const selections = (item.system?.rules ?? [])
        .filter((r) => r.key === "ChoiceSet" && !r.ignored && typeof r.selection === "string" && r.rollOption)
        .map((r) => `${r.rollOption}:${r.selection}`);
      return own.concat(selections);
    });
  }

  toObject() {
    return structuredClone(this.source);
  }
}

/** Mock of pf2e ChoiceSetRuleElement (src/module/rules/rule-element/choice-set/rule-element.ts). */
class MockPf2eChoiceSetRuleElement {
  constructor(rule, { parent }) {
    if (!Array.isArray(rule.choices)) throw new Error("mock-pf2e: the ChoiceSet choices must be a list");
    Object.assign(this, structuredClone(rule));
    this.item = parent;
    this.predicate = rule.predicate ?? [];
  }

  resolveInjectedProperties(value) {
    return new game.pf2e.Predicate(value);
  }

  async inflateChoices(rollOptions) {
    return this.choices
      .filter((c) => new game.pf2e.Predicate(c.predicate ?? []).test(rollOptions))
      .map((c) => ({ value: c.value, label: c.label, img: c.img }));
  }

  // pf2e shows a prompt here. Tests must answer through options.resolveUnansweredChoices.
  async preCreate() {
    throw new Error(`mock-pf2e: the import asked pf2e to prompt for "${this.flag}"`);
  }
}

/** Mock of Foundry CompendiumCollection, made from item sources. */
export function mockFoundryCompendium(collection, sources) {
  return {
    collection,
    getIndex: async () => sources.map(({ _id, name, type, system }) => ({ _id, name, type, system: { slug: system?.slug } })),
    getDocuments: async () => [],
    getDocument: async (id) => {
      const source = sources.find((s) => s._id === id);
      return source ? { toObject: () => structuredClone(source) } : null;
    },
  };
}

/**
 * Installs the pf2e mocks and mock Foundry compendiums in the test globals.
 * packs: item sources by pack name, for example { "sf2e.feat-effects": [...] }.
 * Returns a function that restores the globals.
 */
export function mockPf2eSystem({ systemId = "sf2e", packs = {} } = {}) {
  const before = {
    system: game.system, packs: game.packs, pf2e: game.pf2e, settings: game.settings,
    module: game.modules.get("pathmuncher"), Actor: globalThis.Actor, CONFIG: globalThis.CONFIG,
  };
  game.system = { id: systemId };
  game.packs = new Map(Object.entries(packs).map(([collection, sources]) => [collection, mockFoundryCompendium(collection, sources)]));
  game.pf2e = { ...before.pf2e, Predicate: MockPf2ePredicate, RuleElements: { all: { ChoiceSet: MockPf2eChoiceSetRuleElement } } };
  game.settings = { get: (_module, key) => (key === "log-level" ? "OFF" : undefined) };
  game.modules.set("pathmuncher", { version: "0.0.0" });
  globalThis.Actor = { implementation: MockPf2eActor };
  globalThis.CONFIG = { PF2E: { skills: {} } };
  return () => {
    game.system = before.system;
    game.packs = before.packs;
    game.pf2e = before.pf2e;
    game.settings = before.settings;
    globalThis.Actor = before.Actor;
    globalThis.CONFIG = before.CONFIG;
    if (before.module) game.modules.set("pathmuncher", before.module);
    else game.modules.delete("pathmuncher");
  };
}
