/**
 * What a link is for, when it is a way to contact the site: a phone number, an
 * email address, a WhatsApp number. Share buttons use the same schemes without
 * anyone to write to ("mailto:?body=…", "wa.me/?text=…"): those are not.
 */
export const contactOf = (href: string) =>
  /^tel:/.test(href)
    ? 'phone'
    : /^mailto:[^?]/.test(href)
      ? 'email'
      : /^(https:\/\/wa\.me\/\w|(https:\/\/(api|web)\.whatsapp\.com|whatsapp:\/)\/send\/?\?(.*&)?phone=)/.test(href)
        ? 'whatsapp'
        : undefined;
