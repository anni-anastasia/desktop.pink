import { useFetch, type ModuleProps } from '@kit';
import './style.css';

interface Settings { latitude: number; longitude: number }
interface Weather {
  current: { temperature_2m: number; wind_speed_10m: number };
  current_units: { temperature_2m: string; wind_speed_10m: string };
}

export default function View({ settings, strings }: ModuleProps<Settings>) {
  const { latitude, longitude } = settings;
  const weather = useFetch<Weather>(
    `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,wind_speed_10m`,
    { minutes: 15 },
  );
  if (weather.status === 'loading') return <p className="empty">{strings.loading}</p>;
  if (weather.status === 'error') {
    return (
      <>
        <p>{strings.failed} <span className="empty">({weather.message})</span></p>
        <button className="btn" onClick={weather.reload}>{strings.retry}</button>
      </>
    );
  }
  const { current, current_units: units } = weather.data;
  return (
    <dl className="__CLASS__-values">
      <dt>{strings.temperature}</dt>
      <dd>{current.temperature_2m} {units.temperature_2m}</dd>
      <dt>{strings.wind}</dt>
      <dd>{current.wind_speed_10m} {units.wind_speed_10m}</dd>
    </dl>
  );
}
