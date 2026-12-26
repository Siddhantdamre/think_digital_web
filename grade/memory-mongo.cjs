// Stands in for a MongoDB server so the app runs with nothing installed. Mongoose itself is real: schema
// casting, validation and hydration all happen as usual. Only the last step, matching the cast filter
// against stored documents, is done here by mingo, a MongoDB query engine in JavaScript.
module.exports = function install(mongoose) {
  const { Query: Match } = require('mingo');
  const store = new Map();
  const docs = name => store.get(name) || store.set(name, []).get(name);
  mongoose.connect = async () => mongoose;
  mongoose.Model.init = async function () { return this; };

  mongoose.Query.prototype.exec = async function () {
    this._castConditions();
    if (this.error()) throw this.error();
    let found = docs(this.model.modelName).filter(d => new Match(this.getFilter()).test(d));
    const { sort = {}, limit } = this.getOptions();
    for (const [key, dir] of Object.entries(sort).reverse()) found = [...found].sort((a, b) => (a[key] > b[key] ? 1 : a[key] < b[key] ? -1 : 0) * dir);
    if (limit) found = found.slice(0, limit);
    if (this.op === 'findOne') return found.length ? this.model.hydrate(structuredCloneDoc(found[0])) : null;
    if (this.op === 'find') return found.map(d => this.model.hydrate(structuredCloneDoc(d)));
    throw new Error(`memory-mongo does not support ${this.op}`);
  };
  mongoose.Model.prototype.save = async function () {
    await this.validate();
    const all = docs(this.constructor.modelName), doc = this.toObject();
    for (const [path, type] of Object.entries(this.constructor.schema.paths))
      if (type.options.unique && all.some(d => d[path] === doc[path] && String(d._id) !== String(doc._id)))
        throw Object.assign(new Error('E11000 duplicate key error'), { code: 11000 });
    const at = all.findIndex(d => String(d._id) === String(doc._id));
    if (at < 0) all.push(doc); else all[at] = doc;
    return this;
  };
  const structuredCloneDoc = d => ({ ...d });
  return { insert: (model, doc) => docs(model).push({ _id: new mongoose.Types.ObjectId(), ...doc }) };
};
