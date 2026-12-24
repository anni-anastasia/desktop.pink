import type { Lang } from './types';

// By the code of the server. An unknown code shows the English message of the server.
type Text = string | ((details: any, message: string) => string);
const texts: Record<Lang, Record<string, Text>> = {
  en: {
    network: 'The server cannot be reached. Check the connection and try again.',
    aborted: 'Cancelled.',
    unexpected: (_, m) => `Something went wrong: ${m}`,
    internal: 'The server has a problem. Its log says more.',
    login: 'Please log in again.',
    wrong_password: 'The password is wrong.',
    wrong_code: 'The code is wrong or has expired.',
    code_required: 'A code is needed too.',
    too_many: (d) => `Too many attempts. Try again in ${wait(d?.retryAfter, 'second', 'seconds', 'minute', 'minutes')}.`,
    weak_password: 'The new password needs at least 12 characters and must not be the old one.',
    bad_origin: 'The request was rejected because its address does not match the server. Behind a proxy, the Host header must be passed on.',
    conflict: 'The file was changed somewhere else in the meantime.',
    invalid: 'Some values are not correct.',
    yaml: (d) => `The file cannot be read${d?.line ? `, look at line ${d.line}` : ''}.`,
    markdown: 'This text cannot be shown, probably too much is nested. The website cannot be built with it.',
    bad_path: 'This name is not allowed.',
    not_found: 'Not found.',
    exists: 'There is already something with this name.',
    too_large: 'The file is too large.',
    http_413: 'The file is too large.',
    file_type: 'This type of file is not allowed here.',
    already_enabled: 'The second factor is already active. Reload the page.',
    not_enabled: 'The second factor is not active any more. Reload the page.',
    setup_expired: 'This took too long. Please start the setup again.',
    protected: 'This cannot be moved or deleted here.',
    not_allowed: 'This is not possible here.',
    encoding: 'This file is not a UTF-8 text.',
    not_writable: 'The server may not change this folder. Check the owner of configs/ and ADMIN_USER.',
    no_space: 'The disk of the server is full.',
    timeout: 'The server waited too long for the data. Try again.',
  },
  de: {
    network: 'Der Server ist nicht erreichbar. Prüfe die Verbindung und versuche es nochmal.',
    aborted: 'Abgebrochen.',
    unexpected: (_, m) => `Etwas ist schiefgegangen: ${m}`,
    internal: 'Der Server hat ein Problem. Mehr steht in seinem Log.',
    login: 'Bitte melde dich neu an.',
    wrong_password: 'Das Passwort ist falsch.',
    wrong_code: 'Der Code ist falsch oder abgelaufen.',
    code_required: 'Es wird auch ein Code gebraucht.',
    too_many: (d) => `Zu viele Versuche. Versuche es in ${wait(d?.retryAfter, 'Sekunde', 'Sekunden', 'Minute', 'Minuten')} nochmal.`,
    weak_password: 'Das neue Passwort braucht mindestens 12 Zeichen und darf nicht das alte sein.',
    bad_origin: 'Die Anfrage wurde abgelehnt, weil ihre Adresse nicht zum Server passt. Ein Proxy muss den Host-Header weitergeben.',
    conflict: 'Die Datei wurde inzwischen an anderer Stelle geändert.',
    invalid: 'Einige Werte sind nicht richtig.',
    yaml: (d) => `Die Datei kann nicht gelesen werden${d?.line ? `, sieh dir Zeile ${d.line} an` : ''}.`,
    markdown: 'Dieser Text lässt sich nicht anzeigen, wahrscheinlich ist zu viel verschachtelt. Die Website lässt sich so nicht bauen.',
    bad_path: 'Dieser Name ist nicht erlaubt.',
    not_found: 'Nicht gefunden.',
    exists: 'Es gibt schon etwas mit diesem Namen.',
    too_large: 'Die Datei ist zu groß.',
    http_413: 'Die Datei ist zu groß.',
    file_type: 'Diese Art von Datei ist hier nicht erlaubt.',
    already_enabled: 'Der zweite Faktor ist schon aktiv. Lade die Seite neu.',
    not_enabled: 'Der zweite Faktor ist nicht mehr aktiv. Lade die Seite neu.',
    setup_expired: 'Das hat zu lange gedauert. Bitte beginne die Einrichtung nochmal.',
    protected: 'Das kann hier nicht verschoben oder gelöscht werden.',
    not_allowed: 'Das ist hier nicht möglich.',
    encoding: 'Diese Datei ist kein UTF-8-Text.',
    not_writable: 'Der Server darf diesen Ordner nicht ändern. Prüfe den Besitzer von configs/ und ADMIN_USER.',
    no_space: 'Die Festplatte des Servers ist voll.',
    timeout: 'Der Server hat zu lange auf die Daten gewartet. Versuche es nochmal.',
  },
};

function wait(seconds: unknown, s1: string, s: string, m1: string, m: string) {
  const n = Math.max(1, Math.ceil(Number(seconds) || 60));
  const [count, one, many] = n > 90 ? [Math.ceil(n / 60), m1, m] : [n, s1, s];
  return `${count} ${count === 1 ? one : many}`;
}

export function errorText(lang: Lang, code: string, message: string, details?: unknown) {
  const text = Object.hasOwn(texts[lang], code) ? texts[lang][code] : message;
  return typeof text === 'function' ? text(details, message) : text;
}
