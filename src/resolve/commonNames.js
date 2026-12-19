/*
 * Common forms of Romanian given names (name variants, round 2): the usual spellings, older and church forms, Latin
 * forms of Catholic and Greek-Catholic registers, and pet forms, as they are found in 18th–20th-century records.
 * A starting point to check, not a rule: a group is never applied whole. Where two forms of one group both occur in
 * the records or the tree, the pair between those two forms is offered (nameVariantSuggest), and nothing is paired
 * until the researcher presses Pair (I6). Pairs are never chained.
 */
export const COMMON_GIVEN_NAMES = [
  // men
  { name: "Ioan", forms: ["Ion", "Iohannes", "Ioannes", "Ivan", "Iancu", "Ionel", "Ioanne", "Joan", "Johannes"] },
  { name: "Gheorghe", forms: ["Gheorghie", "George", "Georgius", "Iorgu", "Ghiță", "Gheorghiță", "Georgiu"] },
  { name: "Vasile", forms: ["Vasilie", "Basilius", "Vasilache", "Vasilică", "Vasilii"] },
  { name: "Constantin", forms: ["Costandin", "Constandin", "Costache", "Constantinus", "Costin", "Costică", "Dinu"] },
  { name: "Dumitru", forms: ["Dimitrie", "Demetrius", "Mitru", "Dumitrache", "Mitică", "Dimitrii"] },
  { name: "Nicolae", forms: ["Neculai", "Niculae", "Nicolaus", "Nicolai", "Niculai", "Nicu", "Neculae"] },
  { name: "Mihai", forms: ["Mihail", "Mihaiu", "Michael", "Mihalache", "Mihăilă", "Mihaly"] },
  { name: "Petru", forms: ["Petre", "Petrus", "Petrache", "Petrică", "Pătru"] },
  { name: "Pavel", forms: ["Paul", "Paulus", "Pavăl", "Pavelică"] },
  { name: "Grigore", forms: ["Grigorie", "Gregorius", "Grigoraș", "Ligor"] },
  { name: "Alexandru", forms: ["Alexander", "Alecsandru", "Alecu", "Alexandrus", "Sandu"] },
  { name: "Toma", forms: ["Thoma", "Thomas", "Tomas", "Tomiță"] },
  { name: "Ilie", forms: ["Ilia", "Elias", "Ilieș", "Iliuță"] },
  { name: "Andrei", forms: ["Andreiu", "Andreas", "Andronache", "Andrieș"] },
  { name: "Matei", forms: ["Mateiu", "Matheus", "Matthaeus", "Matieș"] },
  { name: "Iosif", forms: ["Iosef", "Josephus", "Iosip", "Joseph"] },
  { name: "Iacob", forms: ["Iacov", "Jacobus", "Iacobus", "Iacoban"] },
  { name: "Simion", forms: ["Simeon", "Simon", "Simeonus", "Simionel"] },
  { name: "Gavril", forms: ["Gavrilă", "Gabriel", "Gavrilaș", "Gabrielus"] },
  { name: "Anton", forms: ["Antonie", "Antonius", "Antonache"] },
  { name: "Teodor", forms: ["Tudor", "Toader", "Theodorus", "Tudorache", "Todiraș", "Theodor"] },
  { name: "Radu", forms: ["Radul", "Radusius"] },
  { name: "Ștefan", forms: ["Stefan", "Stephanus", "Ștefănică", "Stefanus"] },
  { name: "Lazăr", forms: ["Lazar", "Lazarus", "Lăzărică"] },
  { name: "Manole", forms: ["Emanuel", "Manuil", "Emanoil", "Manolache"] },
  { name: "Zaharia", forms: ["Zaharie", "Zacharias", "Zahiu"] },
  { name: "Ignat", forms: ["Ignatie", "Ignatius"] },
  // women
  { name: "Maria", forms: ["Mariea", "Marie", "Mărioara", "Marița", "Mariuța", "Mariam"] },
  { name: "Ana", forms: ["Anna", "Anica", "Anuța", "Ane"] },
  { name: "Elena", forms: ["Ileana", "Ilinca", "Helena", "Lenuța", "Elenca", "Ilenuța"] },
  { name: "Ecaterina", forms: ["Catrina", "Caterina", "Catharina", "Catinca", "Ecatarina", "Catița"] },
  { name: "Ioana", forms: ["Ionela", "Johanna", "Ioanna", "Ionica"] },
  { name: "Paraschiva", forms: ["Parascheva", "Paraschiv", "Chiva", "Paraschița"] },
  { name: "Anastasia", forms: ["Nastasia", "Nastasie", "Tasia", "Anastasie"] },
  { name: "Elisabeta", forms: ["Elisaveta", "Elisabetha", "Elisabetta", "Veta", "Elizabeta"] },
  { name: "Ruxandra", forms: ["Roxandra", "Ruxanda", "Roxana", "Ruxăndrița"] },
  { name: "Smaranda", forms: ["Smărăndița", "Smaragda", "Smarandița"] },
  { name: "Sofia", forms: ["Sofiica", "Sophia", "Sofica"] },
  { name: "Floarea", forms: ["Florea", "Floare", "Florica", "Florentina"] },
  { name: "Zamfira", forms: ["Zamfirica", "Zamfirița"] },
  { name: "Sevastița", forms: ["Safta", "Savastița", "Sevastia", "Sevasta"] },
  { name: "Tudora", forms: ["Teodora", "Todora", "Theodora"] },
];

/** The common forms as groups of folded names: [{ name, forms: [written], keys: [folded] }] (one entry per group). */
export function commonGroups(fold) {
  return COMMON_GIVEN_NAMES.map((g) => {
    const forms = [...new Set([g.name, ...g.forms])];
    return { name: g.name, forms, keys: [...new Set(forms.map(fold))] };
  });
}
