// Given names and titles in the Archives indexes (Archives indexes polish, reviewer's choice 2026-12-18). An index row
// names one person and gives no sex; the given names usually tell it. Pure, folded tokens (lower case, no diacritics,
// as nameTokens gives them). Only names known here count: there is no rule from the ending (many surnames end in -a:
// Popa, Stoica, Toma), so a row whose names are not on the lists stays without a sex.

/** Ranks, titles and kinship words written before a name in the registers and indexes: not names. */
export const TITLES = new Set([
  "locotenent", "sublocotenent", "capitan", "maior", "colonel", "general", "sergent", "caporal", "soldat", "plutonier", "fruntas",
  "preot", "protopop", "diacon", "paroh", "dascal", "doctor", "dr", "inginer", "ing", "avocat", "profesor", "prof", "invatator", "invatatoare",
  "vaduva", "vaduv", "fiul", "fiica", "fiu", "fica", "domnul", "dl", "doamna", "dna", "domnisoara", "jupan", "jupaneasa", "cucoana", "cocoana",
  "sotia", "sotul", "minor", "minora", "nascuta", "nas", "nasa", "pruncul", "prunca", "copil", "copila",
]);

const MALE = `ion ioan iohan ioanes ionel ionica ianache gheorghe gheorghita george georgiu iorgu dumitru dimitrie dumitrache mitica vasile
 vasilie nicolae niculae nicolai neculai nicu constantin costache costica costin mihai mihail mihalache mihaila petre petru petrache petrica
 alexandru alecu alexe alecsandru alecsandu grigore grigorie stefan stefanache anastase anastasie atanase andrei matei
 pavel paul iosif ilie iliuta emanoil emanuel marinache radu stoian tudor tudorache teodor todor 
 florin gavril haralambie iacob nae pantelimon simeon spiridon
 traian victor vlad vlaicu aurel cornel cornelius eugen mircea mihnea horia horea virgil octavian ovidiu valeriu
 silviu sergiu adrian dan daniel moise solomon iulian iuliu iacov anton antonie onofrei efrem chiril vlasie zamfir
 janos jozsef istvan ferenc laszlo andras mihaly gyorgy sandor imre karoly bela lajos gabor peter pal antal miklos marton tamas
 johann josef joseph georg michael martin andreas franz friedrich heinrich jakob karl ludwig mathias matthias peter stefan thomas wilhelm`;

const FEMALE = `ana anica anuta maria mariana marioara mariuta elena lenuta ileana ioana ionela ecaterina catinca catrina caterina safta smaranda
  zinca zamfira stana stanca rada floarea florica floare paraschiva sevastita sultana tudora teodora dumitra dumitrana despina profira
  elisabeta eliza aurelia cornelia eugenia lucretia veronica victoria virginia zoe zoita irina sofia sofica olga alexandrina alexandra
  constanta constantina georgeta gheorghita vasilica niculina nicoleta petra margareta margarita marta rodica silvia valeria aneta
  ruxandra rucsandra zoica ilinca ilinca anastasia natalia tatiana eufrosina agripina chiriachita frusina dobrita neaga vasilca
  katalin erzsebet ilona julianna rozalia terezia zsuzsanna borbala anna maria eva klara agnes judit margit
  katharina elisabeth magdalena barbara theresia susanna christina rosina juliana johanna`;

const toSet = (s) => new Set(s.split(/\s+/).filter(Boolean));
const MALE_NAMES = toSet(MALE), FEMALE_NAMES = toSet(FEMALE);
const GIVEN = new Set([...MALE_NAMES, ...FEMALE_NAMES]);
// common surnames too (Stoica, Toma, Luca, Lazăr, Marin…) are left out: they would give a surname a sex
// in both lists (Gheorghița is both a man's and a woman's diminutive): known as a name, no sex
for (const n of MALE_NAMES) if (FEMALE_NAMES.has(n)) { MALE_NAMES.delete(n); FEMALE_NAMES.delete(n); }

/**
 * A book of given names: the lists above with your own names on top (PR #46 review, a). `own` is
 * [{ name, sex: "M" | "F" }] as entered in Settings & tools; a name you entered takes your sex, also when the
 * lists know it with the other one.
 */
export function givenNameBook(own = []) {
  const male = new Set(MALE_NAMES), female = new Set(FEMALE_NAMES), given = new Set(GIVEN);
  for (const { name, sex } of own ?? []) {
    for (const t of foldName(name)) {
      given.add(t); male.delete(t); female.delete(t);
      if (sex === "M") male.add(t); else if (sex === "F") female.add(t);
    }
  }
  return {
    isGivenName: (t) => given.has(t),
    sexOf(tokens) {
      let m = 0, f = 0;
      for (const t of tokens ?? []) { if (male.has(t)) m++; else if (female.has(t)) f++; }
      return m && !f ? "M" : f && !m ? "F" : null;
    },
    /** The sex the lists give one name, and whether it is yours. */
    known(name) {
      const [t] = foldName(name);
      return t ? { sex: male.has(t) ? "M" : female.has(t) ? "F" : given.has(t) ? "both" : null } : { sex: null };
    },
  };
}
const foldName = (name) => String(name ?? "").normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase().split(/[^a-z]+/).filter(Boolean);
const BUILT_IN = givenNameBook();

export const isGivenName = (t) => BUILT_IN.isGivenName(t);

/** "M" or "F" when the known given names among the tokens agree, else null (none known, or they disagree). */
export const sexOfGivenNames = (tokens) => BUILT_IN.sexOf(tokens);

/** The tokens without titles ("locotenent anastase ionescu" → "anastase ionescu"). */
export const withoutTitles = (tokens) => (tokens ?? []).filter((t) => !TITLES.has(t));
