/** What these components say to visitors by themselves. In other languages, it is in English. */
const WORDS = {
  en: {
    optional: "(optional)",
    send: "Send",
    sent: "Thank you. We received your message.",
    choose: "Choose an option",
    trap: "Do not write here",
    image: "Image",
    previous: "Previous",
    next: "Next",
    close: "Close",
    /** `2 of 5` */
    of: "of",
    languages: "Language",
    backSoon: "We will be back in a moment",
    unavailable: "The site is not available. Try again in a few minutes.",
    /** What only the server can tell: the browser checks the rest before sending. */
    answers: {
      required: "Fill in this field.",
      too_long: "It is too long.",
      invalid_email: "Write an email address, such as ana@example.com.",
      invalid_phone: "Write a phone number with 7 to 15 digits.",
      invalid_option: "Choose one of the options.",
    } as Record<string, string>,
    wrongAnswer: "This answer is not valid.",
    formChanged: "The form has changed. Copy your message, reload the page and send it again.",
    /** Why it was not sent, by the code of the error. */
    problems: {
      rate_limited: "Too many messages have been sent. Try again later.",
      too_large: "The message is too long.",
      not_found: "This form is no longer available.",
      invalid_request: "We could not read the message. Reload the page and try again.",
    } as Record<string, string>,
    notSent: "It could not be sent. Try again in a few minutes.",
    offline: "You are offline. What you wrote is still here: try again.",
  },
  es: {
    optional: "(opcional)",
    send: "Enviar",
    sent: "Gracias. Recibimos tu mensaje.",
    choose: "Elige una opción",
    trap: "No escribas aquí",
    image: "Imagen",
    previous: "Anterior",
    next: "Siguiente",
    close: "Cerrar",
    of: "de",
    languages: "Idioma",
    backSoon: "Volvemos en un momento",
    unavailable: "El sitio no está disponible. Inténtalo de nuevo en unos minutos.",
    answers: {
      required: "Completa este campo.",
      too_long: "Es demasiado largo.",
      invalid_email: "Escribe un correo, como ana@example.com.",
      invalid_phone: "Escribe un teléfono de 7 a 15 dígitos.",
      invalid_option: "Elige una de las opciones.",
    },
    wrongAnswer: "Esta respuesta no es válida.",
    formChanged: "El formulario cambió. Copia tu mensaje, recarga la página y envíalo de nuevo.",
    problems: {
      rate_limited: "Se enviaron demasiados mensajes. Inténtalo más tarde.",
      too_large: "El mensaje es demasiado largo.",
      not_found: "Este formulario ya no está disponible.",
      invalid_request: "No pudimos leer el mensaje. Recarga la página e inténtalo de nuevo.",
    },
    notSent: "No se pudo enviar. Inténtalo de nuevo en unos minutos.",
    offline: "No tienes conexión. Lo que escribiste sigue aquí: inténtalo de nuevo.",
  },
} satisfies Record<string, object>;

export type Words = (typeof WORDS)["en"];

export const isSpoken = (language: string) => Object.hasOwn(WORDS, language.split("-")[0]!);

/** `es-mx` is `es`. */
export const wordsIn = (language: string): Words =>
  (WORDS as Record<string, Words>)[language.split("-")[0]!] ?? WORDS.en;
