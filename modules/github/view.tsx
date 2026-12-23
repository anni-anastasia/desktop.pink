import { external, useFetch, type ModuleProps } from '@kit';
import './style.css';

interface Settings { user: string; show: number; forks: boolean; sort: 'updated' | 'stars' }
interface User { login: string; name: string | null; bio: string | null; avatar_url: string; followers: number }
interface Repo {
  id: number; name: string; html_url: string; description: string | null; language: string | null;
  stargazers_count: number; fork: boolean; updated_at: string;
}

// Answers of an API are foreign text: other kinds of links are dropped.
const https = (url: string) => (/^https:\/\//.test(url) ? url : undefined);

export default function GitHub({ settings, strings, site }: ModuleProps<Settings>) {
  const api = `https://api.github.com/users/${settings.user}`;
  const user = useFetch<User>(api, { minutes: 15 });
  // For "stars" too: the API cannot sort by stars, so the newest 100 are sorted here.
  const repos = useFetch<Repo[]>(`${api}/repos?per_page=100&sort=updated`, { minutes: 15 });

  const url = `https://github.com/${settings.user}`;
  const profile = <a href={url} {...external(url)}>{strings.profile}</a>;

  const failed = [user, repos].find((r) => r.status === 'error');
  if (failed?.status === 'error') {
    const known = ({ 403: strings.limit, 429: strings.limit, 404: strings.missing } as Record<number, string>)[failed.code ?? 0];
    const retry = () => { for (const r of [user, repos]) if (r.status === 'error') r.reload(); };
    return (
      <div role="alert">
        <p>{known ?? strings.failed}</p>
        {!known && <p><button className="btn" onClick={retry}>{strings.retry}</button></p>}
        <p>{profile}</p>
      </div>
    );
  }
  if (user.status !== 'ok' || repos.status !== 'ok') return <p className="empty" role="status">{strings.loading}</p>;

  const { login, name, bio, avatar_url, followers } = user.data;
  const list = repos.data.filter((r) => settings.forks || !r.fork);
  if (settings.sort === 'stars') list.sort((a, b) => b.stargazers_count - a.stargazers_count);
  const number = (n: number) => n.toLocaleString(site.lang);
  return (
    <>
      <header className="github-user">
        <img src={https(avatar_url)} alt="" width={64} height={64} />
        <div>
          <h2>{name ?? login}</h2>
          {bio && <p>{bio}</p>}
          <div className="github-meta"><span>{strings.followers}: {number(followers)}</span>{profile}</div>
        </div>
      </header>
      {!list.length && <p className="empty">{strings.empty}</p>}
      <ul className="list">
        {list.slice(0, settings.show).map((r) => (
          <li key={r.id}>
            <a className="file" href={https(r.html_url)} {...external(r.html_url)}>
              <span className="file-main">
                <span className="name">{r.name}</span>
                {r.description && <span className="desc">{r.description}</span>}
                <span className="github-meta">
                  {r.language && <span>{r.language}</span>}
                  <span role="img" aria-label={`${strings.stars}: ${number(r.stargazers_count)}`}>★ {number(r.stargazers_count)}</span>
                  <span>{strings.updated}: {new Date(r.updated_at).toLocaleDateString(site.lang)}</span>
                </span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}
