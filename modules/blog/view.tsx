import { Glyph, Html, onPlainClick, type ModuleProps } from '@kit';

interface Meta { slug: string; title: string; date: string; tags: string[]; description: string }
interface Data { feed: string; posts: Meta[] }
interface Post { date: string; tags: string[]; html: string }

function PostDate({ date, lang }: { date: string; lang: string }) {
  const text = new Date(`${date}T12:00:00Z`).toLocaleDateString(lang, { day: '2-digit', month: '2-digit', year: 'numeric' });
  return <time dateTime={date}>{text}</time>;
}

export default function Blog({ app, site, data: { feed, posts }, strings, route, open }: ModuleProps<object, Data, Post>) {
  if (route) {
    const { date, tags, html } = route.data;
    return (
      <article>
        <h1>{route.title}</h1>
        <p className="meta"><PostDate date={date} lang={site.lang} /> {tags.map((t) => `#${t}`).join(' ')}</p>
        <Html html={html} />
      </article>
    );
  }
  return (
    <>
      <div className="statusline">
        <span>{posts.length} {posts.length === 1 ? strings.file : strings.files}</span>
        <a href={feed}>RSS</a>
      </div>
      {!posts.length && <p className="empty">{strings.empty}</p>}
      <ul className="list">
        {posts.map((p) => (
          <li key={p.slug}>
            <a className="file" href={`${site.base}/${app.id}/${p.slug}`} onClick={onPlainClick(() => open(`${app.id}/${p.slug}`))}>
              <Glyph icon={{ text: '▤' }} />
              <span className="file-main">
                <span className="name">{p.title}</span>
                <span className="desc">{p.description}</span>
              </span>
              <PostDate date={p.date} lang={site.lang} />
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}
