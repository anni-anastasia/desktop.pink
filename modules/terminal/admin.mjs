// How the panel shows this module, see MODULES.md.
export default async ({ settings: { user }, listFiles }) => {
  const files = await listFiles('filesystem');
  const homeless = files.length > 0 && !files.some((f) => f.rel.startsWith(`home/${user}/`));
  return {
    description: { en: 'A small Linux terminal with files to discover. Visitors cannot change anything.', de: 'Ein kleines Linux-Terminal mit Dateien zum Entdecken. Besucher können nichts verändern.' },
    sections: [{
      title: { en: 'Computer', de: 'Computer' },
      fields: {
        user: {
          label: { en: 'User name', de: 'Benutzername' },
          help: homeless
            ? { en: `There are no files in filesystem/home/${user}, so visitors start in /. Rename the folder in home too.`, de: `In filesystem/home/${user} sind keine Dateien, Besucher starten daher in /. Benenne auch den Ordner in home um.` }
            : { en: `Visitors start in filesystem/home/${user}.`, de: `Besucher starten in filesystem/home/${user}.` },
        },
        host: { label: { en: 'Name of the computer', de: 'Name des Computers' }, help: { en: `The prompt starts with ${user}@name.`, de: `Die Eingabezeile beginnt mit ${user}@name.` } },
      },
    }],
    files: [{
      folder: 'filesystem',
      title: { en: 'Files in the terminal', de: 'Dateien im Terminal' },
      help: {
        en: 'This folder is "/". etc/motd is the greeting. dot_secret becomes the hidden file .secret, which only "ls -a" shows. Hidden is not safe: everything here is public.',
        de: 'Dieser Ordner ist „/“. etc/motd ist die Begrüßung. dot_geheim wird zur versteckten Datei .geheim, die nur „ls -a“ zeigt. Versteckt ist nicht sicher: Alles hier ist öffentlich.',
      },
    }],
  };
};
