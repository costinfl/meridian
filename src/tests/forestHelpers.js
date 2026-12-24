import { randomOf } from "../tree/grow.js";
export const P = (id, father = null, mother = null, spouses = [], more = {}) => ({ id, name: id, sex: "U", birth: {}, death: {}, fatherId: father, motherId: mother, spouseIds: spouses, events: [], periods: [], groups: [], ...more });
/** A made-up country: families of a few surnames who marry each other over the generations. Always the same for a size.
 *  outside: how many of those who marry in from elsewhere have a father entered, 0..1, so a tree of their own. */
export function country(size, names = 14, outside = 0) {
  const rnd = randomOf(`country${size}`), people = [], S = ["Hariton", "Văleanu", "Ionescu", "Stănescu", "Dobre", "Popa", "Rusu", "Munteanu", "Olaru", "Cristea", "Neagu", "Toma", "Barbu", "Lupu"];
  const G = { M: ["Ion", "Gheorghe", "Dumitru", "Stoian", "Nicolae", "Vasile", "Radu"], F: ["Maria", "Ana", "Elena", "Ioana", "Stana", "Ecaterina", "Sofia"] };
  const make = (sex, surname, year, f, m) => { const p = P(`q${people.length}`, f, m, [], { sex, birth: { year }, own: surname, name: `${G[sex][Math.floor(rnd() * 7)]} ${surname}` }); people.push(p); return p; };
  const bride = (h) => { const name = S[Math.floor(rnd() * S.length)], from = rnd() < outside ? make("M", name, h.birth.year - 27) : null; return make("F", name, h.birth.year + 3, from?.id); };
  let men = [], women = [];
  for (let i = 0; i < names; i++) { men.push(make("M", S[i % S.length], 1740 + Math.floor(rnd() * 20))); women.push(make("F", S[(i + 5) % S.length], 1745 + Math.floor(rnd() * 20))); }
  for (let gen = 1; people.length < size; gen++) {
    const nextM = [], nextW = [];
    for (const h of men) {
      const w = women.length && rnd() < 0.72 ? women.splice(Math.floor(rnd() * women.length), 1)[0] : bride(h);
      h.spouseIds.push(w.id); w.spouseIds.push(h.id); w.name = `${w.name.split(" ")[0]} ${h.own} (b. ${w.own})`;
      for (let k = 0, n = 1 + Math.floor(rnd() * 4); k < n && people.length < size; k++) { const sex = rnd() < 0.5 ? "M" : "F"; (sex === "M" ? nextM : nextW).push(make(sex, h.own, h.birth.year + 24 + k * 2, h.id, w.id)); }
    }
    men = nextM; women = nextW;
    if (!men.length) men = [make("M", S[gen % S.length], 1740 + gen * 27)];
  }
  return people;
}
