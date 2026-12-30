/** What the site says by itself. The rest is written in the panel, in each language. */
const words = {
  en: {
    menu: "Main",
    missing: "Page not found",
    missingTitle: "This page does not exist",
    moved: "Its address may have changed.",
    goHome: "Go to the home page",
  },
  es: {
    menu: "Principal",
    missing: "Página no encontrada",
    missingTitle: "Esta página no existe",
    moved: "Quizá cambió su dirección.",
    goHome: "Ir al inicio",
  },
};

export const wordsIn = (language: string) => words[language as keyof typeof words] ?? words.en;
