/** What the site says by itself. The rest is written in the panel, in each language. */
const words = {
  en: {
    menu: "Main",
    footer: "Footer",
    month: "a month",
    now: "Now",
    every: { minute: "Every minute", quarter: "Every 15 min", hour: "Every hour", day: "Every day" },
    noPosts: "There are no posts yet.",
    missing: "Page not found",
    missingTitle: "This page never ran",
    moved: "Its address may have changed.",
    goHome: "Go to the home page",
  },
  es: {
    menu: "Principal",
    footer: "Pie de página",
    month: "al mes",
    now: "Ahora",
    every: { minute: "Cada minuto", quarter: "Cada 15 min", hour: "Cada hora", day: "Cada día" },
    noPosts: "Todavía no hay publicaciones.",
    missing: "Página no encontrada",
    missingTitle: "Esta página nunca se ejecutó",
    moved: "Quizá cambió su dirección.",
    goHome: "Ir al inicio",
  },
};

export const wordsIn = (language: string) => words[language as keyof typeof words] ?? words.en;
