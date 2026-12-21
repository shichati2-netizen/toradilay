const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const properties = new Map();
const props = {
  getProperty: key => properties.get(key) ?? null,
  setProperty: (key, value) => properties.set(key, value),
  setProperties: values => Object.entries(values).forEach(([key, value]) => properties.set(key, value)),
  deleteProperty: key => properties.delete(key),
};
const forms = new Map();
const triggers = [];
function createForm(id) {
  const items = [];
  const form = {
    getId: () => id,
    getEditUrl: () => id + "/edit",
    getPublishedUrl: () => id + "/viewform",
    published: false,
    accepting: true,
    supportsAdvancedResponderPermissions: () => true,
    isPublished: () => form.published,
    isAcceptingResponses: () => form.accepting,
    getItems: () => [...items],
    getItemById: itemId => items.find(item => item.getId() === itemId),
    addTextItem() {
      const itemId = items.length + 1;
      const item = {
        getId: () => itemId, asTextItem: () => item,
        getTitle: () => item.title,
        setTitle: title => { item.title = title; return item; },
        setHelpText: () => item, setRequired: () => item, setValidation: () => item,
      };
      items.push(item);
      return item;
    },
  };
  for (const method of ["setDescription", "setAllowResponseEdits", "setCollectEmail", "setPublishingSummary", "setConfirmationMessage"]) {
    form[method] = () => form;
  }
  forms.set(id, form);
  return form;
}
const builder = { setHelpText: () => builder, requireTextMatchesPattern: () => builder, build: () => ({}) };
const context = vm.createContext({
  PropertiesService: { getScriptProperties: () => props },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  FormApp: {
    ItemType: { TEXT: "TEXT" },
    create: () => createForm("form-" + (forms.size + 1)),
    openById: id => forms.get(id),
    createTextValidation: () => builder,
  },
  ScriptApp: {
    getProjectTriggers: () => triggers,
    newTrigger: handler => ({
      forForm: form => ({ onFormSubmit: () => ({ create: () => triggers.push({
        getHandlerFunction: () => handler,
        getTriggerSourceId: () => form.getId(),
      }) }) }),
    }),
  },
  Logger: { log() {} },
});
vm.runInContext(fs.readFileSync(require.resolve("../apps-script/Kitvei_Daat_Usage_Quotas.gs"), "utf8"), context);

assert.equal(context.installKitveiDaatQuotaForm(), "form-1/edit");
forms.get("form-1").published = true;
assert.equal(context.prepareKitveiDaatReplacementQuotaForm(), "form-2/edit");
assert.equal(context.prepareKitveiDaatReplacementQuotaForm(), "form-2/edit");
assert.equal(triggers.length, 2);
assert.equal(context.kdQuotaFormForMail_(props).form.getId(), "form-1");
assert.throws(() => context.activateKitveiDaatReplacementQuotaForm(), /פרסם/);
forms.get("form-2").published = true;
forms.get("form-2").accepting = false;
assert.throws(() => context.activateKitveiDaatReplacementQuotaForm(), /פרסם/);
forms.get("form-2").accepting = true;
assert.equal(context.activateKitveiDaatReplacementQuotaForm(), "form-2/viewform");
assert.equal(context.kdQuotaFormForMail_(props).form.getId(), "form-2");
assert.equal(JSON.parse(properties.get("KD_QUOTA_PREVIOUS_FORM:form-1")).id, "form-1");
assert.equal(properties.has("KD_QUOTA_REPLACEMENT_FORM"), false);

let updates = 0;
context.kdCurrentMonth_ = () => "5787-04";
context.kdQuotaConfig_ = () => ({ enabled: true });
context.kdQuotaMaster_ = () => ({});
context.kdQuotaOverrides_ = () => new Map();
context.kdQuotaSearch_ = () => [{ id: "123456789" }];
context.kdStudentQuotaLimit_ = () => 10000;
context.kdUpdateStudentQuota_ = () => { updates++; };
const token = "a".repeat(64);
const tokenKey = "KD_QUOTA_FORM_EDIT_" + token;
properties.set(tokenKey, "5787-04:123456789:10000");
const event = {
  source: forms.get("form-1"),
  response: { getItemResponses: () => [token, "12"].map((value, i) => ({
    getItem: () => ({ getId: () => i + 1 }),
    getResponse: () => value,
  })) },
};
context.applyKitveiDaatQuotaFormResponse(event);
assert.equal(updates, 1);
assert.equal(properties.has(tokenKey), false);
assert.throws(() => context.applyKitveiDaatQuotaFormResponse(event), /כבר שימש/);
console.log("Replacement form draft, publication gate, activation, and old single-use link checks passed.");
