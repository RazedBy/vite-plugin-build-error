// broken.js — fichier volontairement plein d'erreurs

// 1) ReferenceError (variable non définie)
console.log(
  "start:",
  notDefinedVar,
);

// 2) TypeError (appel d'une méthode sur undefined)
const user =
  {};
console.log(
  user.profile.name.toUpperCase(),
);

// 3) JSON.parse invalide (SyntaxError)
const badJson =
  "{ foo: 123 }";
const parsed =
  JSON.parse(
    badJson,
  );
console.log(
  parsed,
);

// 4) Import volontairement faux (si utilisé dans un projet bundlé)
import something from "./this-file-does-not-exist.js";
console.log(
  something,
);

// 5) Fonction async avec await sur une promesse rejetée (Unhandled rejection)
async function fetchStuff() {
  const data =
    await Promise.reject(
      new Error(
        "Network failed (fake)",
      ),
    );
  return data;
}
fetchStuff();

// 6) Erreur logique / variable mal orthographiée
function sum(
  a,
  b,
) {
  return (
    a +
    bb
  ); // bb n'existe pas
}
console.log(
  sum(
    1,
    2,
  ),
);

// 7) Erreur de syntaxe (décommente pour casser immédiatement au parse)
// const x = ;
