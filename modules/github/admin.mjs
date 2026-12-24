// How the panel shows this module, see MODULES.md.
export default {
  description: {
    en: 'Your public repositories, live from GitHub. GitHub sees the IP address of visitors who open this window.',
    de: 'Deine öffentlichen Repositories, live von GitHub. GitHub sieht die IP-Adresse von Besuchern, die dieses Fenster öffnen.',
  },
  sections: [{
    title: 'GitHub',
    fields: {
      user: { label: { en: 'User name', de: 'Benutzername' }, help: { en: 'As in the address github.com/name.', de: 'Wie in der Adresse github.com/name.' } },
      show: { widget: 'slider', label: { en: 'Number of repositories', de: 'Anzahl der Repositories' } },
      sort: {
        label: { en: 'Order', de: 'Reihenfolge' },
        options: [{ value: 'updated', label: { en: 'Last updated first', de: 'Zuletzt aktualisierte zuerst' } }, { value: 'stars', label: { en: 'Most stars first', de: 'Meiste Sterne zuerst' } }],
      },
      forks: { label: { en: 'Show forks too', de: 'Auch Forks zeigen' } },
    },
  }],
};
