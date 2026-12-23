// Runs while the website is built. The browser of the visitor loads the data, see view.tsx.
export default {
  icon: '☁',
  window: { title: '__FILE__.EXE', width: 380, height: 260 },
  strings: {
    en: { label: '__LABEL__', loading: 'Loading …', failed: 'The service does not answer.', retry: 'Try again', temperature: 'Temperature', wind: 'Wind' },
    de: { label: '__LABEL__', loading: 'Lädt …', failed: 'Der Dienst antwortet nicht.', retry: 'Nochmal', temperature: 'Temperatur', wind: 'Wind' },
  },
  settings: {
    latitude: { type: 'number', min: -90, max: 90, default: 52.52 },
    longitude: { type: 'number', min: -180, max: 180, default: 13.41 },
  },
  // Hosts the browser may contact. They see the IP address of the visitor.
  connect: ['https://api.open-meteo.com'],
};
