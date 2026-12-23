// Live data without a key: the browser of the visitor asks GitHub when the window is opened.
const USER = /^(?=.{1,39}$)[a-z\d]+(-[a-z\d]+)*$/i;

export default {
  icon: 'github',
  window: { width: 520, height: 460, x: 240, y: 70 },
  strings: {
    en: {
      label: 'GitHub', loading: 'Asking GitHub …', profile: 'Profile on GitHub', followers: 'Followers',
      stars: 'Stars', updated: 'Updated', empty: 'No public repositories.', retry: 'Try again',
      limit: 'GitHub allows 60 requests per hour and address. Please try again later.',
      missing: 'GitHub does not know this user.', failed: 'GitHub cannot be reached.',
    },
    de: {
      label: 'GitHub', loading: 'Frage GitHub …', profile: 'Profil auf GitHub', followers: 'Follower',
      stars: 'Sterne', updated: 'Aktualisiert', empty: 'Keine öffentlichen Repositories.', retry: 'Nochmal versuchen',
      limit: 'GitHub erlaubt 60 Anfragen pro Stunde und Adresse. Bitte später nochmal versuchen.',
      missing: 'GitHub kennt diesen Namen nicht.', failed: 'GitHub ist nicht erreichbar.',
    },
  },
  settings: {
    user: { type: 'text', required: true },
    show: { type: 'number', min: 1, max: 30, default: 8 },
    forks: { type: 'bool', default: false },
    sort: { type: 'choice', options: ['updated', 'stars'], default: 'updated' },
  },
  connect: ['https://api.github.com'],

  load({ settings: { user }, strings, markup, error }) {
    if (!user) return {}; // already reported, because it is required
    if (!USER.test(user)) {
      error({
        en: `user: "${user}" is not a GitHub user name (letters, digits and single hyphens, at most 39 characters)`,
        de: `user: "${user}" ist kein GitHub-Name (Buchstaben, Ziffern und einzelne Bindestriche, höchstens 39 Zeichen)`,
      });
    }
    return { fallback: `<p>${markup.link(`https://github.com/${user}`, `${strings.profile}: ${user}`)}</p>` };
  },
};
